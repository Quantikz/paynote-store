import { existsSync, readFileSync } from 'node:fs'
import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import { canSell, checkBackup, priceOrder, publicProduct, slugOk, tooMany } from '../../frontend/src/core.js'
import { adminRoutes } from './admin.js'
import { checkPassword, hashPassword, hashToken, limiter, newToken } from './auth.js'
import { tx } from './db.js'
import { randomInt } from 'node:crypto'
import { changes, importShop, lockShop, runOps, saveShop, some, write } from './sync.js'

const bad = (code, message) => Object.assign(new Error(message), { statusCode: code, friendly: true })
const str = (max, min = 1) => ({ type: 'string', minLength: min, maxLength: max })
const creds = { email: { ...str(200), pattern: '^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$' }, password: str(200) }
const body = (properties, required = Object.keys(properties)) => ({ schema: { body: { type: 'object', additionalProperties: false, properties, required } } })
const UUID = '^[0-9a-f-]{36}$'

export function buildApp({ pool, dist, mail = null, site = 'http://localhost:8080', trustProxy = false, logger = false, admins = [], adminUrl = '', billing = null }) {
  const app = Fastify({ routerOptions: { maxParamLength: 100, ignoreTrailingSlash: true }, trustProxy, logger, bodyLimit: 1024 * 1024 * 4 })
  const codeSend = limiter(5, 60 * 60e3), byEmail = limiter(10, 15 * 60e3), byIp = limiter(40, 15 * 60e3), signups = limiter(10, 60 * 60e3), resetEmail = limiter(3, 60 * 60e3), resetIp = limiter(15, 60 * 60e3), orderIp = limiter(12, 60 * 60e3), orderShop = limiter(300, 60 * 60e3)
  const headers = JSON.parse(readFileSync(new URL('../../frontend/vercel.json', import.meta.url))).headers[0].headers

  // With an address of its own, the admin page and its API answer only there, and that address serves nothing else.
  const adminHost = adminUrl && new URL(adminUrl).hostname
  if (adminHost) app.addHook('onRequest', async (req, rep) => {
    const here = req.hostname === adminHost, path = req.url.split('?')[0]
    if (!here && /^\/admin\/?$/i.test(path)) return rep.redirect(adminUrl, 302)
    if (path.startsWith('/api/') && path !== '/api/health' && path.startsWith('/api/admin/') !== here) return rep.code(404).send({ error: 'Not found' })
  })

  app.addHook('onSend', async (req, rep) => {
    for (const h of headers) rep.header(h.key, h.value)
    if (rep.photo) rep.header('Cache-Control', 'public, max-age=31536000, immutable')
    else if (req.url.startsWith('/api/')) rep.header('Cache-Control', 'no-store')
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
    const d = t && (await pool.query('update devices d set seen_at = now() from shops s where s.id = d.shop_id and d.token_hash = $1 and d.revoked_at is null returning d.id, d.shop_id, d.till, s.blocked_at is not null as paused', [hashToken(t)])).rows[0]
    if (!d) throw bad(401, 'This device was removed from the shop')
    return d
  }
  // 423 tells the till to keep its unsent work and try again later.
  const PAUSED = 'This shop is blocked. Contact Paynote.'
  const notPaused = (d) => { if (d.paused) throw bad(423, PAUSED); return d }

  // Emails go out after the reply, so the page behaves the same whether or not the account exists.
  const later = (m) => mail(m).catch((e) => console.error(e.message))

  // The code is typed on a till that already belongs to the shop. A stranger who gets the email by mistake cannot use it.
  const codeHash = (account, code) => hashToken(`${account}:${code}`)
  async function sendCode(account, email) {
    if (!mail || codeSend.blocked(account)) return false
    codeSend.hit(account)
    const code = String(randomInt(1e6)).padStart(6, '0')
    await pool.query("insert into email_codes (account_id, code_hash, expires_at) values ($1, $2, now() + interval '30 minutes') on conflict (account_id) do update set code_hash = $2, tries = 0, expires_at = excluded.expires_at", [account, codeHash(account, code)])
    later({ to: email, id: 'code-' + newToken(), subject: `${code} is your Paynote code`, body: ['Type this code in Paynote to confirm this is your email. The box is also in Settings, under Your account.', 'It works for 30 minutes. If you did not open a shop on Paynote, someone typed your address by mistake. Ignore this email and nothing more will happen.'] })
    return true
  }
  const accountOf = async (d) => (await pool.query('select a.id, a.email, a.confirmed_at is not null as confirmed from accounts a join shops s on s.account_id = a.id where s.id = $1', [d.shop_id])).rows[0]

  app.get('/api/health', async () => { await pool.query('select 1'); return { ok: true, app: 'paynote', email: !!mail, plan: billing && { price: billing.price, trial: billing.trial } } })

  // Puts the shop on this device online. With an email that already has an account, it adds another shop to it.
  app.post('/api/signup', { ...body({ ...creds, device: str(60), state: { type: 'object' } }), bodyLimit: 1024 * 1024 * 60 }, async (req) => {
    if (signups.blocked(req.ip)) throw bad(429, 'Too many new shops from this connection. Try again in an hour.')
    if (req.body.password.length < 10) throw bad(400, 'Use at least 10 characters for the password')
    let state
    try { state = checkBackup(req.body.state) } catch (e) { throw bad(400, e.message) }
    const email = req.body.email.trim().toLowerCase()
    const exists = (await pool.query('select 1 from accounts where email = $1', [email])).rowCount
    const mine = exists ? (await signIn(req)).id : null
    if (mine && (await pool.query('select 1 from shops where account_id = $1 and blocked_at is not null', [mine])).rowCount) throw bad(423, 'A shop on this account is blocked. Contact Paynote.')
    const hash = mine ? null : await hashPassword(req.body.password)
    signups.hit(req.ip)
    try {
      const out = await tx(pool, async (c) => {
        const account = mine ?? (await c.query('insert into accounts (email, password) values ($1,$2) returning id', [email, hash])).rows[0].id
        const top = Math.max(1, ...state.sales.map((x) => x.till), ...state.shifts.map((x) => x.till))
        const id = (await c.query('insert into shops (account_id, data) values ($1,$2) returning id', [account, state.shop])).rows[0].id
        const shop = await lockShop(c, id)
        await importShop(c, shop, state)
        await saveShop(c, shop)
        if (billing) await billing.open(c, id)
        const d = await addDevice(c, id, req.body.device)
        await c.query('update shops set next_till = $2 where id = $1', [id, Math.max(top, d.till) + 1])
        const confirmed = !mail || (await c.query('select confirmed_at is not null as ok from accounts where id = $1', [account])).rows[0].ok
        return { ...d, shop: { id, name: state.shop.name }, rev: shop.rev, email, account, confirmed }
      })
      const { account, ...reply } = out
      if (!mine) await sendCode(account, email)
      return reply
    } catch (e) {
      if (e.code === '23505') throw bad(409, 'That email was just used, or two products share a barcode. Check and try again.')
      if (/^22/.test(e.code ?? '')) throw bad(400, 'This shop has a damaged record in it')
      throw e
    }
  })

  const strong = (v) => { if (v.length < 10) throw bad(400, 'Use at least 10 characters for the password') }
  const changed = (email) => mail && later({ to: email, id: 'changed-' + newToken(), subject: 'Your Paynote password was changed', body: ['The password for your Paynote account was just changed.', 'If this was you, there is nothing to do.', 'If it was not, open Paynote, choose "Log in", then "Forgot password?" to take your account back.'] })
  app.post('/api/password/forgot', body({ email: creds.email }), async (req) => {
    if (!mail) throw bad(503, 'Password emails are not set up yet. Please contact Paynote.')
    const email = req.body.email.trim().toLowerCase()
    if (resetIp.blocked(req.ip)) throw bad(429, 'Too many tries. Wait an hour, then try again.')
    resetIp.hit(req.ip)
    if (resetEmail.blocked(email)) return { ok: true }
    resetEmail.hit(email)
    await sendReset(email)
    await pool.query("delete from password_resets where expires_at < now()")
    return { ok: true }
  })
  async function sendReset(email) {
    const token = newToken(), id = newToken()
    const made = await pool.query("insert into password_resets (token_hash, account_id, expires_at) select $2, id, now() + interval '30 minutes' from accounts where email = $1 and confirmed_at is not null", [email, hashToken(token)])
    // The secret sits after #, which browsers never send to a server, so it stays out of logs.
    if (made.rowCount) later({ to: email, id: 'reset-' + id, subject: 'Choose a new Paynote password', body: ['Someone asked to reset the password for your Paynote account.', 'The button works once and stops working after 30 minutes. If this was not you, ignore this email and your password stays the same.'], button: { label: 'Choose a new password', url: `${site}/#reset-${token}` } })
  }
  app.post('/api/password/reset', body({ token: { type: 'string', pattern: '^[\\w-]{43}$' }, next: str(200) }), async (req) => {
    strong(req.body.next)
    if (byIp.blocked(req.ip)) throw bad(429, 'Too many tries. Wait 15 minutes, then try again.')
    const hash = await hashPassword(req.body.next)
    const email = await tx(pool, async (c) => {
      const r = (await c.query('delete from password_resets where token_hash = $1 and expires_at > now() returning account_id', [hashToken(req.body.token)])).rows[0]
      if (!r) return null
      await c.query('delete from password_resets where account_id = $1', [r.account_id])
      await c.query('delete from admin_sessions where account_id = $1', [r.account_id])
      return (await c.query('update accounts set password = $2 where id = $1 returning email', [r.account_id, hash])).rows[0].email
    })
    if (!email) { byIp.hit(req.ip); throw bad(400, 'This link was already used or is older than 30 minutes. Ask for a new one.') }
    changed(email)
    return { email }
  })
  app.post('/api/password/change', body({ ...creds, next: str(200) }), async (req) => {
    strong(req.body.next)
    const a = await signIn(req)
    await pool.query('update accounts set password = $2 where id = $1', [a.id, await hashPassword(req.body.next)])
    await pool.query('delete from password_resets where account_id = $1', [a.id])
    await pool.query('delete from admin_sessions where account_id = $1', [a.id])
    changed(a.email)
    return { ok: true }
  })
  app.post('/api/email/send', async (req) => {
    const a = await accountOf(await device(req))
    if (!mail) throw bad(503, 'Emails are not set up yet. Please contact Paynote.')
    if (a.confirmed) throw bad(409, 'This email is already confirmed')
    if (!(await sendCode(a.id, a.email))) throw bad(429, 'Too many codes sent. Wait an hour, then try again.')
    return { ok: true }
  })
  app.post('/api/email/confirm', body({ code: { type: 'string', pattern: '^[0-9]{6}$' } }), async (req) => {
    const a = await accountOf(await device(req))
    const r = (await pool.query('update email_codes set tries = tries + 1 where account_id = $1 and tries < 5 and expires_at > now() returning code_hash', [a.id])).rows[0]
    if (!r) throw bad(400, 'That code has expired or was tried too many times. Send a new one.')
    if (r.code_hash !== codeHash(a.id, req.body.code)) throw bad(400, 'That is not the code we sent')
    await tx(pool, async (c) => {
      await c.query('delete from email_codes where account_id = $1', [a.id])
      await c.query('update accounts set confirmed_at = now() where id = $1 and email = $2', [a.id, a.email])
    })
    return { ok: true }
  })
  app.post('/api/email/change', body({ ...creds, next: creds.email }), async (req) => {
    const d = await device(req), a = await signIn(req), own = await accountOf(d), next = req.body.next.trim().toLowerCase()
    if (own.id !== a.id) throw bad(403, 'That account does not own this shop')
    if (next === a.email) throw bad(400, 'That is already your email')
    try {
      await tx(pool, async (c) => {
        await c.query('update accounts set email = $2, confirmed_at = null where id = $1', [a.id, next])
        await c.query('delete from email_codes where account_id = $1', [a.id]); await c.query('delete from password_resets where account_id = $1', [a.id])
      })
    } catch (e) { if (e.code === '23505') throw bad(409, 'Another account already uses that email'); throw e }
    if (own.confirmed && mail) later({ to: a.email, id: 'moved-' + newToken(), subject: 'Your Paynote email was changed', body: [`Your Paynote account now uses ${next}.`, 'If this was not you, contact Paynote straight away.'] })
    await sendCode(a.id, next)
    return { email: next }
  })
  // An owner who forgot their PIN proves who they are with the account password instead.
  app.post('/api/owner-pin', body({ ...creds, staff: str(80), hash: { type: 'string', pattern: '^[0-9a-f]{64}$' }, salt: { type: 'string', pattern: '^[0-9a-f]{32}$' } }), async (req) => {
    const d = await device(req), a = await signIn(req)
    if (!(await pool.query('select 1 from shops where id = $1 and account_id = $2', [d.shop_id, a.id])).rowCount) throw bad(403, 'That account does not own this shop')
    return tx(pool, async (c) => {
      const shop = await lockShop(c, d.shop_id), one = (await some(c, shop.id, 'staff', 'id = $2', [req.body.staff]))[0]
      if (one?.role !== 'Owner' || !one.active) throw bad(404, 'Only an owner’s PIN can be changed this way')
      await write(c, shop, 'staff', { ...one, hash: req.body.hash, salt: req.body.salt })
      await write(c, shop, 'log', { id: 'pin-' + newToken(), at: Date.now(), who: one.name, what: 'Changed their PIN with the account password' })
      await saveShop(c, shop)
      return { ok: true }
    })
  })

  // Adds this device to a shop. With several shops and none chosen, it returns the list.
  app.post('/api/login', body({ ...creds, device: str(60), shopId: { type: 'string', pattern: UUID } }, ['email', 'password', 'device']), async (req) => {
    const a = await signIn(req)
    const shops = (await pool.query('select id, name, blocked_at is not null as paused from shops where account_id = $1 order by created_at', [a.id])).rows
    if (!shops.length) throw bad(404, 'This account has no shop yet')
    const shop = req.body.shopId ? shops.find((x) => x.id === req.body.shopId) : shops.length === 1 ? shops[0] : null
    if (req.body.shopId && !shop) throw bad(404, 'That shop was not found')
    if (!shop) return { shops: shops.map(({ id, name }) => ({ id, name })) }
    if (shop.paused) throw bad(423, PAUSED)
    return tx(pool, async (c) => ({ ...(await addDevice(c, shop.id, req.body.device)), shop: { id: shop.id, name: shop.name }, rev: 0, email: a.email }))
  })

  app.post('/api/sync', { ...body({ since: { type: 'integer', minimum: 0 }, ops: { type: 'array', maxItems: 100, items: { type: 'object' } } }), bodyLimit: 1024 * 1024 * 25 }, async (req) => {
    const d = notPaused(await device(req)), a = await accountOf(d), plan = billing && await billing.state(d.shop_id)
    return tx(pool, async (c) => {
      const shop = await lockShop(c, d.shop_id)
      const results = await runOps(c, shop, d, req.body.ops)
      if (results.some((r) => !r.error)) await saveShop(c, shop)
      return { results, account: { email: a.email, confirmed: a.confirmed || !mail, plan }, ...(await changes(c, shop, req.body.since)) }
    })
  })

  // Keeps a basket's goods for this till while it takes payment. An empty list lets them go. A till that dies lets go after 5 minutes.
  app.post('/api/reserve', body({ lines: { type: 'array', maxItems: 500, items: { type: 'object', additionalProperties: false, required: ['pid', 'qty'], properties: { pid: str(80), qty: { type: 'number', exclusiveMinimum: 0, maximum: 1e6 } } } } }), async (req) => {
    const d = notPaused(await device(req)), want = new Map()
    for (const l of req.body.lines) want.set(l.pid, (want.get(l.pid) ?? 0) + l.qty)
    return tx(pool, async (c) => {
      const shop = await lockShop(c, d.shop_id), ids = [...want.keys()] // one till of a shop at a time
      await c.query('delete from reservations where device_id = $1 or (shop_id = $2 and expires_at < now())', [d.id, shop.id])
      if (!ids.length) return { ok: true }
      const taken = new Map((await c.query('select product_id, sum(qty)::float8 as n from reservations where shop_id = $1 and product_id = any($2) group by 1', [shop.id, ids])).rows.map((r) => [r.product_id, r.n]))
      for (const p of await some(c, shop.id, 'products', 'id = any($2)', [ids])) {
        const other = taken.get(p.id) ?? 0, free = Math.max(0, Math.round((canSell(p) - other) * 1000) / 1000)
        if (want.get(p.id) > free) throw bad(409, !other ? tooMany(p) : free ? `Only ${free}${p.unit === 'kg' ? ' kg' : ''} of ${p.name} is free. Another till is selling the rest now.` : `Another till is selling the last ${p.name} now`)
      }
      await c.query("insert into reservations (shop_id, device_id, product_id, qty, expires_at) select $1, $2, x.pid, x.qty, now() + interval '5 minutes' from unnest($3::text[], $4::numeric[]) as x(pid, qty)", [shop.id, d.id, ids, [...want.values()]])
      return { ok: true }
    })
  })

  app.get('/api/devices', async (req) => {
    const d = await device(req)
    const rows = (await pool.query('select id, name, till, seen_at from devices where shop_id = $1 and revoked_at is null order by till', [d.shop_id])).rows
    return { devices: rows.map((x) => ({ id: x.id, name: x.name, till: x.till, seenAt: +x.seen_at, me: x.id === d.id })) }
  })
  // Removing a device needs the account password, so a till left unlocked cannot throw the others out.
  // Logging out takes this device off the shop. Other devices and the shop itself are not touched.
  app.post('/api/logout', async (req) => {
    const d = await device(req)
    await pool.query('update devices set revoked_at = now() where id = $1', [d.id])
    return { ok: true }
  })

  app.post('/api/devices/remove', body({ ...creds, id: { type: 'string', pattern: UUID } }), async (req) => {
    const d = await device(req), a = await signIn(req)
    const r = await pool.query('update devices set revoked_at = now() from shops where devices.id = $1 and devices.shop_id = $2 and shops.id = devices.shop_id and shops.account_id = $3 and revoked_at is null', [req.body.id, d.shop_id, a.id])
    if (!r.rowCount) throw bad(404, 'That device was not found')
    return { ok: true }
  })

  // ---- customer link ----
  app.get('/api/link', async (req) => {
    const d = await device(req)
    const s = (await pool.query('select slug, link_on from shops where id = $1', [d.shop_id])).rows[0]
    return { slug: s.slug, on: s.link_on }
  })
  app.post('/api/link', body({ by: str(80), slug: str(40), on: { type: 'boolean' } }), async (req) => {
    const d = notPaused(await device(req))
    const owner = await pool.query("select 1 from staff where shop_id = $1 and id = $2 and role = 'Owner' and not deleted and data->>'active' = 'true'", [d.shop_id, req.body.by])
    if (!owner.rowCount) throw bad(403, 'Only the owner can change the customer link')
    if (!slugOk(req.body.slug)) throw bad(400, /^[a-z0-9-]{3,40}$/.test(req.body.slug) ? 'That name is kept for Paynote itself. Try adding your area, like musa-stores-bauchi.' : 'Use 3 to 40 small letters, numbers or dashes for the link')
    try { await pool.query('update shops set slug = $2, link_on = $3 where id = $1', [d.shop_id, req.body.slug, req.body.on]) } catch (e) { if (e.code === '23505') throw bad(409, 'Another shop already uses that link. Try adding your area, like musa-stores-bauchi.'); throw e }
    return { slug: req.body.slug, on: req.body.on }
  })
  const openShop = async (slug) => {
    const s = slugOk(slug) && (await pool.query('select id, data, paid_until from shops where slug = $1 and link_on and blocked_at is null', [slug])).rows[0]
    if (!s || (billing && billing.view(s)?.lock < Date.now())) throw bad(404, 'This shop link is not open')
    return s
  }
  app.get('/api/s/:slug', async (req) => {
    const s = await openShop(req.params.slug)
    const rows = (await pool.query("select id, data, img, img_rev from products where shop_id = $1 and not deleted order by name", [s.id])).rows
    const { name, address, phone, cats } = s.data
    return { shop: { name, address, phone, cats }, products: rows.map((r) => ({ ...publicProduct(r.data), img: r.img.startsWith('data:') ? `/api/s/${req.params.slug}/photo/${r.id}?v=${r.img_rev}` : r.img })) }
  })
  app.get('/api/s/:slug/photo/:id', async (req, rep) => {
    const s = await openShop(req.params.slug)
    const m = /^data:(image\/(?:webp|jpeg|png));base64,(.+)$/.exec((await pool.query('select img from products where shop_id = $1 and id = $2 and not deleted', [s.id, req.params.id])).rows[0]?.img ?? '')
    if (!m) throw bad(404, 'No photo')
    rep.photo = true
    return rep.type(m[1]).send(Buffer.from(m[2], 'base64'))
  })
  const shown = (o) => ({ id: o.id, code: o.code, status: o.status, total: o.total, lines: o.lines, name: o.name, at: o.at })
  app.post('/api/s/:slug/orders', body({
    id: { type: 'string', pattern: UUID }, name: str(60), phone: { ...str(24), pattern: '^[+0-9 ()-]{7,24}$' }, note: str(200, 0),
    lines: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', additionalProperties: false, required: ['pid', 'qty'], properties: { pid: str(80), qty: { type: 'number' } } } },
  }), async (req) => {
    const b = req.body, s = await openShop(req.params.slug)
    if (!b.name.trim()) throw bad(400, 'Please add your name')
    if (JSON.stringify(b).includes('\\u0000')) throw bad(400, 'Something in that request is missing or wrong')
    return tx(pool, async (c) => {
      const shop = await lockShop(c, s.id)
      const again = (await some(c, shop.id, 'orders', 'id = $2', [b.id]))[0]
      if (again) return shown(again) // the reply was lost and the phone sent it again
      if (orderIp.blocked(req.ip) || orderShop.blocked(shop.id)) throw bad(429, 'Too many orders just now. Please call the shop.')
      const products = await some(c, shop.id, 'products', 'id = any($2)', [b.lines.map((l) => l.pid)])
      let priced
      try { priced = priceOrder(products, b.lines) } catch (e) { throw bad(409, e.message) }
      const open = (await c.query("select code from orders where shop_id = $1 and not deleted and status in ('new','ready')", [shop.id])).rows.map((r) => r.code)
      let code
      do code = Array.from({ length: 4 }, () => 'ACDEFHJKLMNPRTUVWXY3479'[randomInt(23)]).join(''); while (open.includes(code))
      const order = { id: b.id, code, at: Date.now(), status: 'new', name: b.name.trim(), phone: b.phone.trim(), note: b.note.trim(), ...priced }
      await write(c, shop, 'orders', order)
      // Customers' names and numbers are not kept longer than needed: open orders lapse after 7 days, closed ones after 30.
      const old = await c.query("select id from orders where shop_id = $1 and not deleted and at_ms < case when status in ('new','ready') then $2::bigint else $3::bigint end", [shop.id, Date.now() - 7 * 864e5, Date.now() - 30 * 864e5])
      for (const r of old.rows) await c.query("update orders set deleted = true, rev = $3, data = '{}' where shop_id = $1 and id = $2", [shop.id, r.id, ++shop.rev])
      await saveShop(c, shop)
      orderIp.hit(req.ip); orderShop.hit(shop.id)
      return shown(order)
    })
  })
  // The long random id is known only to the customer's phone and the shop.
  app.get('/api/s/:slug/orders/:id', async (req) => {
    const s = await openShop(req.params.slug)
    const o = (await some(pool, s.id, 'orders', 'id = $2', [req.params.id]))[0]
    if (!o) throw bad(404, 'That order was not found')
    return shown(o)
  })

  // ---- subscription ----
  const wants = () => { if (!billing) throw bad(404, 'Subscriptions are not turned on') }
  const plan = async (d) => ({ plan: await billing.state(d.shop_id), history: await billing.history(d.shop_id) })
  app.get('/api/plan', async (req) => { wants(); return plan(await device(req)) })
  // A shop that is behind can still log in and pay. Only a shop blocked by an admin cannot.
  app.post('/api/plan/pay', body({ renew: { type: 'boolean' } }), async (req) => {
    wants()
    const d = notPaused(await device(req)), a = await accountOf(d), s = (await pool.query('select id, name from shops where id = $1', [d.shop_id])).rows[0]
    try { return { url: await billing.pay(s, a.email, req.body.renew) } } catch (e) { if (e.friendly) throw e; req.log.error(e); throw bad(502, 'Paystack is not answering. Try again in a few minutes.') }
  })
  app.post('/api/plan/check', async (req) => { wants(); const d = await device(req); await billing.recent(d.shop_id).catch((e) => req.log.error(e)); return plan(d) })
  app.post('/api/plan/stop', async (req) => { wants(); const d = await device(req); await billing.stop(d.shop_id); return plan(d) })
  // The page Paystack returns to. It may open in another browser than the till, so it knows only the payment's own reference.
  app.get('/api/paid/:reference', async (req) => {
    wants()
    if (!/^pn-[0-9a-f]{24}$/.test(req.params.reference)) throw bad(404, 'That payment was not found')
    if (byIp.blocked('paid' + req.ip)) throw bad(429, 'Too many tries. Wait 15 minutes, then try again.')
    byIp.hit('paid' + req.ip)
    const status = await billing.settle(req.params.reference).catch((e) => { req.log.error(e); return 'pending' })
    if (!status) throw bad(404, 'That payment was not found')
    return { status }
  })

  adminRoutes(app, { billing, pool, emails: admins, mail, later, signIn, sendReset, codeSend, bad, body, creds, UUID })

  if (dist && existsSync(dist)) app.register(fastifyStatic, { root: dist, setHeaders: (rep, p) => rep.header('Cache-Control', p.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache') })
  if (dist && existsSync(dist)) app.get('/:slug(^[A-Za-z0-9-]+$)', (req, rep) => rep.header('Cache-Control', 'no-cache').sendFile('index.html'))
  app.setNotFoundHandler((req, rep) => rep.code(404).send({ error: 'Not found' }))
  return app
}
