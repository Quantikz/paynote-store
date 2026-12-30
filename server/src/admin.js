// The page for whoever runs Paynote. It shows how shops are doing, never their money, customers or products.
import { randomInt } from 'node:crypto'
import { hashToken, newToken } from './auth.js'

export function adminRoutes(app, { billing, pool, emails, mail, later, signIn, sendReset, codeSend, bad, body, creds, UUID }) {
  const isAdmin = (a) => a.confirmed && emails.includes(a.email)

  app.post('/api/admin/login', body(creds), async (req) => {
    const { id } = await signIn(req)
    const a = (await pool.query('select id, email, confirmed_at is not null as confirmed from accounts where id = $1', [id])).rows[0]
    if (!isAdmin(a)) throw bad(403, 'This account cannot open the admin page')
    if (!mail) throw bad(503, 'Emails are not set up, so the sign-in code cannot be sent')
    if (codeSend.blocked('admin-' + id)) throw bad(429, 'Too many codes sent. Wait an hour, then try again.')
    codeSend.hit('admin-' + id)
    const token = newToken(), code = String(randomInt(1e6)).padStart(6, '0')
    await pool.query('delete from admin_sessions where expires_at < now()')
    await pool.query("insert into admin_sessions (token_hash, account_id, code_hash, expires_at) values ($1, $2, $3, now() + interval '10 minutes')", [hashToken(token), id, hashToken(`${token}:${code}`)])
    later({ to: a.email, id: 'admin-' + newToken(), subject: `${code} is your Paynote admin code`, body: ['Type this code to open the admin page. It works for 10 minutes.', 'If you did not just sign in, someone knows your password. Change it now in Paynote, under Settings.'] })
    return { token }
  })
  const bearer = (req) => /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1]
  app.post('/api/admin/code', body({ code: { type: 'string', pattern: '^[0-9]{6}$' } }), async (req) => {
    const t = bearer(req)
    const s = t && (await pool.query('update admin_sessions set tries = tries + 1 where token_hash = $1 and verified_at is null and tries < 5 and expires_at > now() returning code_hash', [hashToken(t)])).rows[0]
    if (!s) throw bad(401, 'That code has expired or was tried too many times. Log in again.')
    if (s.code_hash !== hashToken(`${t}:${req.body.code}`)) throw bad(400, 'That is not the code we sent')
    await pool.query("update admin_sessions set verified_at = now(), expires_at = now() + interval '12 hours' where token_hash = $1", [hashToken(t)])
    return { ok: true }
  })

  // Checked on every request, so taking an email off the list or changing it ends its access at once.
  async function admin(req) {
    const t = bearer(req)
    const a = t && (await pool.query('select a.email, a.confirmed_at is not null as confirmed from admin_sessions s join accounts a on a.id = s.account_id where s.token_hash = $1 and s.verified_at is not null and s.expires_at > now()', [hashToken(t)])).rows[0]
    if (!a || !isAdmin(a)) throw bad(401, 'Log in again to continue')
    return a.email
  }
  app.post('/api/admin/logout', async (req) => {
    const t = bearer(req)
    if (t) await pool.query('delete from admin_sessions where token_hash = $1', [hashToken(t)])
    return { ok: true }
  })

  app.get('/api/admin/shops', async (req) => {
    await admin(req)
    const month = Date.now() - 30 * 864e5
    const rows = (await pool.query(`select s.id, s.name, s.data->>'kind' as kind, a.email, a.confirmed_at is not null as confirmed, s.created_at, s.paid_until, s.renew, exists (select 1 from payments y where y.shop_id = s.id and y.status = 'paid') as has_paid, s.blocked_at, s.blocked_why, s.slug, s.link_on,
        d.seen, d.n::int as devices, (select count(*)::int from products p where p.shop_id = s.id and not p.deleted) as products,
        (select count(*)::int from sales x where x.shop_id = s.id and not x.deleted and x.at_ms > $1) as sales
      from shops s join accounts a on a.id = s.account_id
      left join lateral (select max(seen_at) as seen, count(*) filter (where revoked_at is null) as n from devices where shop_id = s.id) d on true
      order by s.created_at desc limit 1000`, [month])).rows
    const total = (await pool.query('select count(*)::int as n from shops')).rows[0].n
    const log = (await pool.query('select id, at, admin, shop, what from admin_log order by id desc limit 30')).rows
    const income = billing && (await pool.query("select coalesce(sum(amount), 0)::int as n from payments where status = 'paid' and paid_at >= date_trunc('month', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos'")).rows[0].n
    return {
      income, total, log: log.map((x) => ({ ...x, id: String(x.id), at: +x.at })),
      shops: rows.map((x) => ({ id: x.id, name: x.name, kind: x.kind, email: x.email, confirmed: x.confirmed, since: +x.created_at, seen: x.seen && +x.seen, devices: x.devices, products: x.products, sales: x.sales, link: x.link_on ? x.slug : null, paused: x.blocked_at && +x.blocked_at, why: x.blocked_why, plan: billing && billing.view(x) })),
    }
  })
  const shopOf = async (id) => {
    const s = (await pool.query('select s.id, s.name, a.email, a.confirmed_at is not null as confirmed from shops s join accounts a on a.id = s.account_id where s.id = $1', [id])).rows[0]
    if (!s) throw bad(404, 'That shop was not found')
    return s
  }
  const note = (who, s, what) => pool.query('insert into admin_log (admin, shop_id, shop, what) values ($1, $2, $3, $4)', [who, s.id, s.name, what])
  const one = { shop: { type: 'string', pattern: UUID } }

  app.post('/api/admin/reset', body(one), async (req) => {
    const who = await admin(req), s = await shopOf(req.body.shop)
    if (!s.confirmed) throw bad(409, 'This owner never confirmed their email, so a reset link could reach a stranger')
    if (!mail) throw bad(503, 'Emails are not set up')
    await sendReset(s.email)
    await note(who, s, 'Sent a password reset link')
    return { ok: true }
  })
  app.post('/api/admin/give', body({ ...one, days: { type: 'integer', minimum: 1, maximum: 366 } }), async (req) => {
    const who = await admin(req), s = await shopOf(req.body.shop)
    if (!billing) throw bad(404, 'Subscriptions are not turned on')
    await billing.give(s.id, req.body.days)
    await note(who, s, `Gave ${req.body.days} free days`)
    return { ok: true }
  })
  app.post('/api/admin/pause', body({ ...one, on: { type: 'boolean' }, why: { type: 'string', maxLength: 200 } }), async (req) => {
    const who = await admin(req), s = await shopOf(req.body.shop), why = req.body.why.trim()
    if (req.body.on && !why) throw bad(400, 'Write why you are blocking this shop')
    await pool.query('update shops set blocked_at = case when $2 then now() end, blocked_why = case when $2 then $3 end where id = $1', [s.id, req.body.on, why])
    await note(who, s, req.body.on ? `Blocked: ${why}` : 'Unblocked')
    return { ok: true }
  })
}
