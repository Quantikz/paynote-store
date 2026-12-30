import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import * as c from '../../frontend/src/core.js'
import { buildApp } from '../src/app.js'
import { makeBilling } from '../src/billing.js'
import { makePool, migrate } from '../src/db.js'
import { fakePaystack } from './paystack.js'

const url = process.env.TEST_DATABASE_URL
if (!url || !/test/.test(url)) throw new Error('Set TEST_DATABASE_URL to an empty database with "test" in its name')
const DAY = 864e5, PW = 'correct horse battery', pool = makePool(url), sent = [], mail = async (m) => { sent.push(m) }
let app, ps, bill, T = 0 // T moves the clock used by billing
const post = async (path, body, token) => { const r = await app.inject({ method: 'POST', url: path, payload: body, headers: token ? { authorization: 'Bearer ' + token } : {} }); return { ...r.json(), code: r.statusCode } }
const get = async (path, token) => { const r = await app.inject({ url: path, headers: token ? { authorization: 'Bearer ' + token } : {} }); return { ...r.json(), code: r.statusCode } }
const state = (n) => c.newState({ shopName: n, kind: 'Supermarket', owner: { name: 'Ada', hash: 'a'.repeat(64), salt: 'b'.repeat(32) }, sample: true })
const signup = async (email, name) => { const r = await post('/api/signup', { email, password: PW, device: 'x', state: state(name) }); assert.equal(r.code, 200, r.error); await pool.query('update accounts set confirmed_at = now() where email = $1', [email]); return r }
const now = () => Date.now() + T, near = (a, b) => assert.ok(Math.abs(a - b) < 2 * 36e5, `${new Date(a).toISOString()} is not ${new Date(b).toISOString()}`)
const plusMonth = async (t) => +(await pool.query("select $1::timestamptz + interval '1 month' as x", [new Date(t)])).rows[0].x
const ref = () => ps.log.filter((x) => x.at === '/transaction/initialize').at(-1).d.reference
before(async () => {
  await pool.query('drop schema public cascade; create schema public'); await migrate(pool)
  ps = await fakePaystack(); bill = makeBilling({ pool, mail, site: 'https://www.paynote.site', key: 'sk_test_abc', api: ps.url, now })
  app = buildApp({ pool, mail, billing: bill, site: 'https://www.paynote.site' })
})
after(async () => { await app.close(); await ps.close(); await pool.end() })

let A, end
test('without a key nothing about subscriptions exists', async () => {
  assert.equal(makeBilling({ pool, key: '' }), null)
  const free = buildApp({ pool }), r = await free.inject('/api/health'); assert.equal(r.json().plan, null); assert.equal((await free.inject('/api/plan')).statusCode, 404); await free.close()
})
test('a new shop gets 14 free days, and a second shop shares them', async () => {
  A = await signup('ada@example.com', 'Musa Stores')
  const r = await post('/api/sync', { since: 0, ops: [] }, A.token); end = r.account.plan.until
  assert.deepEqual({ ...r.account.plan, until: 0, lock: 0 }, { price: 5000, until: 0, lock: 0, renew: false, card: null, trial: true }); near(end, Date.now() + 14 * DAY); assert.equal(r.account.plan.lock - end, 3 * DAY)
  T = 10 * DAY; const B = await signup('ada@example.com', 'Musa Two'); near((await get('/api/plan', B.token)).plan.until, Date.now() + 14 * DAY); T = 0
  await pool.query('delete from shops where name = $1', ['Musa Two'])
})
test('a shop from before subscriptions gets its free days when they start', async () => {
  await pool.query('update shops set paid_until = null'); assert.equal((await get('/api/plan', A.token)).plan, null)
  await bill.tick(); near((await get('/api/plan', A.token)).plan.until, Date.now() + 14 * DAY); end = (await get('/api/plan', A.token)).plan.until
})
test('only money Paystack confirms counts, once, and it adds to the free days', async () => {
  const p = await post('/api/plan/pay', { renew: false }, A.token); assert.match(p.url, /checkout/)
  const sentTo = ps.log.at(-1).d; assert.equal(sentTo.amount, 500000); assert.equal(sentTo.currency, 'NGN'); assert.deepEqual(sentTo.channels, ['card', 'bank_transfer', 'ussd', 'bank'])
  assert.equal((await get('/api/paid/' + ref())).status, 'pending'); assert.equal((await post('/api/plan/check', {}, A.token)).plan.until, end)
  ps.done(ref(), 'bank_transfer', { amount: 100 }); assert.equal((await get('/api/paid/' + ref())).status, 'pending', 'too little')
  ps.done(ref(), 'bank_transfer', { amount: 500000, currency: 'USD' }); assert.equal((await get('/api/paid/' + ref())).status, 'pending', 'wrong currency')
  ps.done(ref(), 'bank_transfer', { currency: 'NGN' })
  assert.deepEqual(await Promise.all([1, 2, 3, 4].map(async () => (await get('/api/paid/' + ref())).status)), ['paid', 'paid', 'paid', 'paid'])
  const r = await post('/api/plan/check', {}, A.token); assert.equal(r.plan.until, await plusMonth(end)); assert.equal(r.plan.trial, false); assert.equal(r.plan.renew, false); assert.equal(r.history.length, 1); end = r.plan.until
  assert.equal((await get('/api/paid/pn-' + 'a'.repeat(24))).code, 404); assert.equal((await get('/api/paid/nonsense')).code, 404)
})
test('a payment is found even when the customer never comes back', async () => {
  await post('/api/plan/pay', { renew: true }, A.token); assert.deepEqual(ps.log.at(-1).d.channels, ['card']); ps.done(ref())
  await bill.tick(); const r = await get('/api/plan', A.token); assert.equal(r.plan.until, await plusMonth(end)); assert.equal(r.plan.renew, true); assert.equal(r.plan.card, 'Visa ending 4081'); end = r.plan.until
  assert.ok(!JSON.stringify(r).includes('AUTH_'), 'the card code never leaves the server')
})
test('a saved card pays each month by itself, after a warning', async () => {
  sent.length = 0; T = end - Date.now() - 2 * DAY; await bill.tick(); await bill.tick(); assert.equal(sent.length, 1); assert.match(sent[0].subject, /renews on/); assert.equal((await get('/api/plan', A.token)).plan.until, end)
  T = end - Date.now() + 6e4; await Promise.all([bill.tick(), bill.tick()]); await bill.tick()
  const n = (await get('/api/plan', A.token)).plan.until; near(n, await plusMonth(end)); assert.equal(ps.log.filter((x) => x.at.endsWith('charge_authorization')).length, 1); end = n
})
test('a lost reply never charges twice', async () => {
  T = end - Date.now() + 6e4; ps.lose = true; await bill.tick(); ps.lose = false; assert.equal((await get('/api/plan', A.token)).plan.until, end)
  await bill.tick(); const n = (await get('/api/plan', A.token)).plan.until; near(n, await plusMonth(end)); assert.equal(ps.log.filter((x) => x.at.endsWith('charge_authorization')).length, 2); end = n
})
test('a refused card is tried three times with an email each time, then left alone', async () => {
  sent.length = 0; ps.next = 'failed'; const tries = () => ps.log.filter((x) => x.at.endsWith('charge_authorization')).length - 2
  for (let d = 0; d < 6; d++) { T = end - Date.now() + d * DAY + 36e5; await bill.tick(); await bill.tick() }
  assert.equal(tries(), 3); const bad = sent.filter((m) => /did not pay/.test(m.subject)); assert.equal(bad.length, 3); assert.match(bad[0].body[1], /try again tomorrow/); assert.match(bad[2].body[1], /not try this card again/)
  assert.equal((await get('/api/plan', A.token)).plan.renew, false); ps.next = 'success'
})
test('a shop that is behind keeps its records, can log in, and opens again when it pays', async () => {
  await pool.query("update shops set paid_until = now() - interval '4 days', slug = 'musa', link_on = true"); T = 0
  assert.equal((await app.inject('/api/s/musa')).statusCode, 404)
  const L = await post('/api/login', { email: 'ada@example.com', password: PW, device: 'phone' }); assert.equal(L.code, 200)
  const r = await post('/api/sync', { since: 0, ops: [] }, L.token); assert.equal(r.code, 200); assert.ok(r.account.plan.lock < Date.now())
  await post('/api/plan/pay', { renew: false }, L.token); ps.done(ref(), 'ussd'); const p = await post('/api/plan/check', {}, L.token)
  near(p.plan.until, await plusMonth(Date.now())); assert.equal((await app.inject('/api/s/musa')).statusCode, 200)
})
test('turning renewal off forgets the card, and Paystack being down is said plainly', async () => {
  await post('/api/plan/pay', { renew: true }, A.token); ps.done(ref()); assert.equal((await post('/api/plan/check', {}, A.token)).plan.renew, true)
  assert.equal((await post('/api/plan/stop', {}, A.token)).plan.renew, false); assert.equal((await pool.query('select card_code from shops')).rows[0].card_code, null)
  ps.down = true; const r = await post('/api/plan/pay', { renew: false }, A.token); assert.equal(r.code, 502); assert.match(r.error, /Paystack is not answering/); ps.down = false
  assert.equal((await post('/api/plan/pay', { renew: false })).code, 401)
})
