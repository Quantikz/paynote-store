import { existsSync, readFileSync } from 'node:fs'
import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import { checkBackup } from '../../frontend/src/core.js'
import { checkPassword, hashPassword, hashToken, limiter, newToken } from './auth.js'
import { tx } from './db.js'
import { changes, importShop, lockShop, runOps, saveShop } from './sync.js'

const bad = (code, message) => Object.assign(new Error(message), { statusCode: code, friendly: true })
const str = (max, min = 1) => ({ type: 'string', minLength: min, maxLength: max })
const creds = { email: { ...str(200), pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' }, password: str(200) }
const body = (properties, required = Object.keys(properties)) => ({ schema: { body: { type: 'object', additionalProperties: false, properties, required } } })
const UUID = '^[0-9a-f-]{36}$'

export function buildApp({ pool, dist, trustProxy = false, logger = false }) {
  const app = Fastify({ trustProxy, logger, bodyLimit: 1024 * 1024 * 4 })
  const byEmail = limiter(10, 15 * 60e3), byIp = limiter(40, 15 * 60e3), signups = limiter(10, 60 * 60e3)
  const headers = JSON.parse(readFileSync(new URL('../../frontend/vercel.json', import.meta.url))).headers[0].headers

  app.addHook('onSend', async (req, rep) => {
    for (const h of headers) rep.header(h.key, h.value)
    if (req.url.startsWith('/api/')) rep.header('Cache-Control', 'no-store')
  })
  app.setErrorHandler((e, req, rep) => {
    if (e.friendly) return rep.code(e.statusCode).send({ error: e.message })
    if (e.validation) return rep.code(400).send({ error: /email/.test(e.message) ? 'That email address does not look right' : 'Something in that request is missing or wrong' })
    if (e.statusCode && e.statusCode < 500) return rep.code(e.statusCode).send({ error: e.statusCode === 413 ? 'That is too big to send' : 'That request was not accepted' })
    req.log.error(e)
    return rep.code(500).send({ error: 'The server had a problem. Try again shortly.' })
  })

  async function signIn(req) {
    const email = req.body.email.trim().toLowerCase(), key = email + '|' + req.ip
    if (byEmail.blocked(key) || byIp.blocked(req.ip)) throw bad(429, 'Too many tries. Wait 15 minutes, then try again.')
    const a = (await pool.query('select id, password from accounts where email = $1', [email])).rows[0]
    if (!(await checkPassword(req.body.password, a?.password))) { byEmail.hit(key); byIp.hit(req.ip); throw bad(401, 'Wrong email or password') }
    byEmail.clear(key)
    return { id: a.id, email }
  }
  async function addDevice(c, shopId, name) {
    const token = newToken()
    const till = (await c.query('update shops set next_till = next_till + 1 where id = $1 returning next_till - 1 as till', [shopId])).rows[0].till
    await c.query('insert into devices (shop_id, till, name, token_hash) values ($1,$2,$3,$4)', [shopId, till, name, hashToken(token)])
    return { token, till }
  }
  async function device(req) {
    const t = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1]
    const d = t && (await pool.query('update devices set seen_at = now() where token_hash = $1 and revoked_at is null returning id, shop_id, till', [hashToken(t)])).rows[0]
    if (!d) throw bad(401, 'This device was removed from the shop')
    return d
  }

  app.get('/api/health', async () => { await pool.query('select 1'); return { ok: true, app: 'paynote' } })

  // Puts the shop on this device online. With an email that already has an account, it adds another shop to it.
  app.post('/api/signup', { ...body({ ...creds, device: str(60), state: { type: 'object' } }), bodyLimit: 1024 * 1024 * 60 }, async (req) => {
    if (signups.blocked(req.ip)) throw bad(429, 'Too many new shops from this connection. Try again in an hour.')
    if (req.body.password.length < 10) throw bad(400, 'Use at least 10 characters for the password')
    let state
    try { state = checkBackup(req.body.state) } catch (e) { throw bad(400, e.message) }
    const email = req.body.email.trim().toLowerCase()
    const exists = (await pool.query('select 1 from accounts where email = $1', [email])).rowCount
    const mine = exists ? (await signIn(req)).id : null
    const hash = mine ? null : await hashPassword(req.body.password)
    signups.hit(req.ip)
    try {
      return await tx(pool, async (c) => {
        const account = mine ?? (await c.query('insert into accounts (email, password) values ($1,$2) returning id', [email, hash])).rows[0].id
        const top = Math.max(1, ...state.sales.map((x) => x.till), ...state.shifts.map((x) => x.till))
        const id = (await c.query('insert into shops (account_id, data) values ($1,$2) returning id', [account, state.shop])).rows[0].id
        const shop = await lockShop(c, id)
        await importShop(c, shop, state)
        await saveShop(c, shop)
        const d = await addDevice(c, id, req.body.device)
        await c.query('update shops set next_till = $2 where id = $1', [id, Math.max(top, d.till) + 1])
        return { ...d, shop: { id, name: state.shop.name }, rev: shop.rev, email }
      })
    } catch (e) {
      if (e.code === '23505') throw bad(409, 'That email was just used, or two products share a barcode. Check and try again.')
      if (/^22/.test(e.code ?? '')) throw bad(400, 'This shop has a damaged record in it')
      throw e
    }
  })

  // Adds this device to a shop. With several shops and none chosen, it returns the list.
  app.post('/api/login', body({ ...creds, device: str(60), shopId: { type: 'string', pattern: UUID } }, ['email', 'password', 'device']), async (req) => {
    const a = await signIn(req)
    const shops = (await pool.query('select id, name from shops where account_id = $1 order by created_at', [a.id])).rows
    if (!shops.length) throw bad(404, 'This account has no shop yet')
    const shop = req.body.shopId ? shops.find((x) => x.id === req.body.shopId) : shops.length === 1 ? shops[0] : null
    if (req.body.shopId && !shop) throw bad(404, 'That shop was not found')
    if (!shop) return { shops }
    return tx(pool, async (c) => ({ ...(await addDevice(c, shop.id, req.body.device)), shop, rev: 0, email: a.email }))
  })

  app.post('/api/sync', { ...body({ since: { type: 'integer', minimum: 0 }, ops: { type: 'array', maxItems: 100, items: { type: 'object' } } }), bodyLimit: 1024 * 1024 * 25 }, async (req) => {
    const d = await device(req)
    return tx(pool, async (c) => {
      const shop = await lockShop(c, d.shop_id)
      const results = await runOps(c, shop, d, req.body.ops)
      if (results.some((r) => !r.error)) await saveShop(c, shop)
      return { results, ...(await changes(c, shop, req.body.since)) }
    })
  })

  app.get('/api/devices', async (req) => {
    const d = await device(req)
    const rows = (await pool.query('select id, name, till, seen_at from devices where shop_id = $1 and revoked_at is null order by till', [d.shop_id])).rows
    return { devices: rows.map((x) => ({ id: x.id, name: x.name, till: x.till, seenAt: +x.seen_at, me: x.id === d.id })) }
  })
  // Removing a device needs the account password, so a till left unlocked cannot throw the others out.
  app.post('/api/devices/remove', body({ ...creds, id: { type: 'string', pattern: UUID } }), async (req) => {
    const d = await device(req), a = await signIn(req)
    const r = await pool.query('update devices set revoked_at = now() from shops where devices.id = $1 and devices.shop_id = $2 and shops.id = devices.shop_id and shops.account_id = $3 and revoked_at is null', [req.body.id, d.shop_id, a.id])
    if (!r.rowCount) throw bad(404, 'That device was not found')
    return { ok: true }
  })

  if (dist && existsSync(dist)) app.register(fastifyStatic, { root: dist, setHeaders: (rep, p) => rep.header('Cache-Control', p.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache') })
  app.setNotFoundHandler((req, rep) => rep.code(404).send({ error: 'Not found' }))
  return app
}
