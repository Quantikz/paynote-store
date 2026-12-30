// Subscriptions through Paystack (https://paystack.com/docs/api/transaction/).
// A payment counts only when Paystack itself confirms it for our own reference, so nothing a browser says is trusted.
import { randomBytes } from 'node:crypto'
import { limiter } from './auth.js'
import { tx } from './db.js'

export const GRACE = 3, TRIES = 3
const DAY = 864e5
const date = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' })
const naira = (n) => '₦' + n.toLocaleString('en-NG')

export function makeBilling({ pool, key, mail = null, site, price = 5000, trial = 14, api = 'https://api.paystack.co', now = () => Date.now() }) {
  if (!key) return null
  const starts = limiter(20, 60 * 60e3)
  async function paystack(path, data) {
    const r = await fetch(api + path, { method: data ? 'POST' : 'GET', signal: AbortSignal.timeout(20000), headers: { Authorization: 'Bearer ' + key, ...(data ? { 'Content-Type': 'application/json' } : {}) }, body: data && JSON.stringify(data) })
    const j = await r.json().catch(() => null)
    if (!r.ok || !j?.status) throw Object.assign(new Error(`Paystack said no (${r.status}): ${String(j?.message ?? '').slice(0, 200)}`), { code: r.status })
    return j.data
  }
  const tell = (m) => mail && mail(m).catch((e) => console.error(e.message))
  const at = () => new Date(now())

  // What a till needs to know. Selling stops at "lock", a few days after the payment is due.
  const view = (s) => (s.paid_until ? { price, until: +s.paid_until, lock: +s.paid_until + GRACE * DAY, renew: s.renew, card: s.card_name, trial: !s.has_paid } : null)
  const FIELDS = "s.id, s.name, s.paid_until, s.renew, s.card_name, exists (select 1 from payments p where p.shop_id = s.id and p.status = 'paid') as has_paid"
  const state = async (shopId) => view((await pool.query(`select ${FIELDS} from shops s where s.id = $1`, [shopId])).rows[0])

  // Shops that were here before subscriptions get the full free days from the day they start.
  const begin = () => pool.query('update shops set paid_until = $1::timestamptz + make_interval(days => $2) where paid_until is null', [at(), trial])
  // Another shop on the same account shares the first one's free days, so a new shop is not a way to stay free.
  const open = (c, shopId) => c.query('update shops s set paid_until = greatest($2::timestamptz, (case when (select count(*) from shops x where x.account_id = s.account_id) > 1 then a.created_at else $2::timestamptz end) + make_interval(days => $3)) from accounts a where a.id = s.account_id and s.id = $1', [shopId, at(), trial])

  async function pay(shop, email, renew) {
    if (starts.blocked(shop.id)) throw Object.assign(new Error('Too many tries. Wait an hour, then try again.'), { statusCode: 429, friendly: true })
    starts.hit(shop.id)
    const reference = 'pn-' + randomBytes(12).toString('hex')
    await pool.query('insert into payments (reference, shop_id, shop, kind, amount, created_at) values ($1, $2, $3, $4, $5, $6)', [reference, shop.id, shop.name, renew ? 'card' : 'month', price, at()])
    const r = await paystack('/transaction/initialize', {
      email, amount: price * 100, currency: 'NGN', reference, callback_url: `${site}/paid`,
      channels: renew ? ['card'] : ['card', 'bank_transfer', 'ussd', 'bank'],
      metadata: { shop: shop.id, custom_fields: [{ display_name: 'Shop', variable_name: 'shop', value: shop.name }, { display_name: 'For', variable_name: 'for', value: renew ? 'Paynote, every month' : 'Paynote, one month' }] },
    })
    return r.authorization_url
  }

  // Asks Paystack about one of our payments and, if it is really paid, adds the month once.
  async function settle(reference) {
    const p = (await pool.query('select * from payments where reference = $1', [reference])).rows[0]
    if (!p || p.status !== 'pending') return p?.status ?? null
    // A renewal nobody approved, or that never reached Paystack, stops waiting so the next try can go.
    const stale = p.kind === 'renewal' && now() - p.created_at > 20 * 36e5
    let d
    try { d = await paystack('/transaction/verify/' + encodeURIComponent(reference)) } catch (e) { if (e.code === 400 || e.code === 404) return stale ? refused(p) : 'pending'; throw e }
    if (d.reference !== reference) return 'pending'
    if (d.status === 'success' && d.currency === 'NGN' && d.amount >= p.amount * 100) return took(p, d)
    if (p.kind === 'renewal' && (stale || ['failed', 'reversed', 'abandoned'].includes(d.status))) return refused(p)
    return 'pending'
  }
  async function took(p, d) {
    return tx(pool, async (c) => {
      const mine = await c.query("update payments set status = 'paid', paid_at = $2 where reference = $1 and status <> 'paid'", [p.reference, at()])
      if (!mine.rowCount || !p.shop_id) return 'paid'
      const s = (await c.query("update shops set paid_until = greatest(paid_until, $2::timestamptz) + interval '1 month', renew_try = 0, renew_at = null where id = $1 returning paid_until", [p.shop_id, at()])).rows[0]
      await c.query('update payments set until = $2 where reference = $1', [p.reference, s?.paid_until])
      const a = d.authorization
      if (p.kind === 'card' && a?.reusable && a.authorization_code) await c.query('update shops set renew = true, card_code = $2, card_email = $3, card_name = $4 where id = $1', [p.shop_id, a.authorization_code, d.customer.email, `${String(a.brand || a.card_type || 'Card').trim().replace(/^./, (x) => x.toUpperCase())} ending ${a.last4}`])
      return 'paid'
    })
  }
  async function refused(p) {
    const done = await pool.query("update payments set status = 'failed' where reference = $1 and status = 'pending'", [p.reference])
    if (!done.rowCount) return 'failed'
    const s = (await pool.query('update shops set renew = renew and renew_try < $2 from accounts a where a.id = account_id and shops.id = $1 returning shops.id, shops.name, card_name, paid_until, renew_try, renew, a.email, a.confirmed_at', [p.shop_id, TRIES])).rows[0]
    if (s?.confirmed_at) tell({ to: s.email, id: 'refused-' + p.reference, subject: `Your card did not pay for ${s.name}`, body: [`We could not take ${naira(p.amount)} from ${s.card_name}.`, s.renew ? 'We will try again tomorrow. You can also pay now with a transfer or another card.' : 'We will not try this card again. Please pay with a transfer or another card.', `${s.name} can keep selling until ${date(+s.paid_until + GRACE * DAY)}.`], button: { label: 'Pay now', url: `${site}/#plan` } })
    return 'failed'
  }

  const recent = async (shopId, n = 5) => { for (const r of (await pool.query("select reference from payments where shop_id = $1 and status = 'pending' and created_at > $3::timestamptz - interval '3 days' order by created_at desc limit $2", [shopId, n, at()])).rows) await settle(r.reference) }
  const history = async (shopId) => (await pool.query("select paid_at, amount, until from payments where shop_id = $1 and status = 'paid' order by paid_at desc limit 12", [shopId])).rows.map((x) => ({ at: +x.paid_at, amount: x.amount, until: +x.until }))
  const stop = (shopId) => pool.query('update shops set renew = false, card_code = null, card_email = null, card_name = null, renew_at = null, renew_try = 0 where id = $1', [shopId])
  const give = async (shopId, days) => (await pool.query('update shops set paid_until = greatest(paid_until, $2::timestamptz) + make_interval(days => $3), renew_try = 0, renew_at = null where id = $1 returning paid_until', [shopId, at(), days])).rows[0]?.paid_until

  // Takes the month from a saved card on the day it is due, then once a day while the shop can still sell.
  async function renewals() {
    const due = (await pool.query(`update shops s set renew_try = renew_try + 1, renew_at = $1::timestamptz + interval '1 day' from accounts a
      where a.id = s.account_id and s.renew and s.card_code is not null and s.blocked_at is null and s.paid_until <= $1 and s.renew_try < $2 and (s.renew_at is null or s.renew_at <= $1)
        and not exists (select 1 from payments p where p.shop_id = s.id and p.status = 'pending' and p.kind = 'renewal')
      returning s.id, s.name, s.card_code, s.card_email, s.paid_until, s.renew_try`, [at(), TRIES])).rows
    for (const s of due) {
      const p = { reference: `pnr-${s.id}-${new Date(s.paid_until).toISOString().slice(0, 10)}-${s.renew_try}`, shop_id: s.id, kind: 'renewal', amount: price }
      const made = await pool.query("insert into payments (reference, shop_id, shop, kind, amount, created_at) values ($1, $2, $3, 'renewal', $4, $5) on conflict do nothing", [p.reference, s.id, s.name, price, at()])
      if (!made.rowCount) continue
      try {
        await paystack('/transaction/charge_authorization', { email: s.card_email, authorization_code: s.card_code, amount: price * 100, currency: 'NGN', reference: p.reference, metadata: { shop: s.id } })
        await settle(p.reference)
      } catch (e) {
        // A clear no ends this try. After a lost reply the payment stays pending, and the next round asks Paystack what happened.
        if (e.code >= 400 && e.code < 500) await refused(p); else console.error('Renewal for', s.id, e.message)
      }
    }
  }
  async function reminders() {
    const rows = (await pool.query(`update shops s set told_for = s.paid_until from accounts a where a.id = s.account_id and s.blocked_at is null and s.paid_until between $1::timestamptz and $1::timestamptz + interval '3 days' and s.told_for is distinct from s.paid_until
      returning ${FIELDS}, a.email, a.confirmed_at`, [at()])).rows
    for (const s of rows) if (s.confirmed_at) tell(s.renew
      ? { to: s.email, id: `soon-${s.id}-${+s.paid_until}`, subject: `${s.name} renews on ${date(s.paid_until)}`, body: [`We will take ${naira(price)} from ${s.card_name} on ${date(s.paid_until)}, for another month of Paynote.`, 'To stop it, open Paynote and turn off monthly renewal under Settings, Subscription.'] }
      : { to: s.email, id: `soon-${s.id}-${+s.paid_until}`, subject: s.has_paid ? `Paynote for ${s.name} is due on ${date(s.paid_until)}` : `Your free days end on ${date(s.paid_until)}`, body: [`Paynote costs ${naira(price)} a month for each shop. Pay by card, transfer or USSD.`, `${s.name} can keep selling until ${date(+s.paid_until + GRACE * DAY)}. Your records stay safe either way.`], button: { label: `Pay ${naira(price)}`, url: `${site}/#plan` } })
  }
  let busy = false
  async function tick() {
    if (busy) return
    busy = true
    try {
      await begin()
      // New payments are checked every round, older ones that were probably left halfway once an hour.
      const t = at(), open = (await pool.query("select reference from payments where status = 'pending' and (kind = 'renewal' or created_at > $1::timestamptz - interval '2 hours' or (created_at > $1::timestamptz - interval '3 days' and extract(minute from $1::timestamptz) < 2)) order by created_at limit 200", [t])).rows
      for (const r of open) await settle(r.reference).catch((e) => console.error(e.message))
      await renewals(); await reminders()
    } catch (e) { console.error('Subscriptions:', e.message) } finally { busy = false }
  }
  return { price, trial, test: key.startsWith('sk_test_'), view, state, FIELDS, begin, open, pay, settle, recent, history, stop, give, tick }
}
