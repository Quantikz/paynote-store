import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import * as c from '../../frontend/src/core.js'
import { buildApp } from '../src/app.js'
import { createServer } from 'node:http'
import { makePool, migrate } from '../src/db.js'
import { makeMailer } from '../src/mail.js'

const url = process.env.TEST_DATABASE_URL
if (!url || !/test/.test(url)) throw new Error('Set TEST_DATABASE_URL to an empty database with "test" in its name')
const pool = makePool(url), sent = []; let app
before(async () => { await pool.query('drop schema public cascade; create schema public'); await migrate(pool); await migrate(pool); app = buildApp({ pool, mail: async (m) => { sent.push(m) }, site: 'https://www.paynote.site', admins: ['boss@example.com', 'fake@example.com'] }) })
after(async () => { await app.close(); await pool.end() })

let X2
const PW = 'correct horse battery'
const post = async (path, body, token) => { const r = await app.inject({ method: 'POST', url: path, payload: body, headers: token ? { authorization: 'Bearer ' + token } : {} }); const j = r.json(); return { ...j, code: j.code ?? r.statusCode } }
const fresh = (name = 'Musa Stores') => c.newState({ shopName: name, kind: 'Supermarket', owner: { name: 'Ada', hash: 'a'.repeat(64), salt: 'b'.repeat(32) }, sample: true })
// A small stand-in for the till: keeps a copy and merges what the server sends.
class Till {
  constructor(r) { Object.assign(this, { token: r.token, till: r.till, rev: 0, s: { ...Object.fromEntries(c.LISTS.map((k) => [k, []])), shop: null } }) }
  async sync(ops = []) {
    let r = await post('/api/sync', { since: this.rev, ops }, this.token); assert.equal(r.code, 200, r.error); const first = r.results
    for (;;) {
      for (const [k, v] of Object.entries(r.changes)) { const m = new Map(this.s[k].map((x) => [x.id, x])); v.del.forEach((id) => m.delete(id)); v.up.forEach((x) => { const { sameImg, ...y } = x; m.set(x.id, sameImg ? { ...y, img: m.get(x.id).img } : y) }); this.s[k] = [...m.values()] }
      if (r.shop) this.s.shop = r.shop
      this.rev = r.rev; if (!r.more) break
      r = await post('/api/sync', { since: this.rev, ops: [] }, this.token)
    }
    return first
  }
  op(type, data, o = {}) { return c.makeOp(type, data, { by: this.s.staff.find((x) => x.role === 'Owner').id, till: this.till, ...o }) }
  sale(name, qty, pays, o = {}) { const p = this.s.products.find((x) => x.name === name); return this.op('sale', c.makeSale(this.s, { cart: [[p.id, qty]], pays, till: this.till, ...o }), o) }
  stock(n) { return this.s.products.find((x) => x.name === n).stock }
}

let A, B
test('signup stores the shop, login adds a second till, both see the same thing', async () => {
  assert.equal((await post('/api/signup', { email: 'ada@example.com', password: 'short', device: 'x', state: fresh() })).code, 400)
  assert.equal((await post('/api/signup', { email: 'ada@example.com', password: PW, device: 'x', state: { v: 2 } })).code, 400)
  const r = await post('/api/signup', { email: 'Ada@Example.com', password: PW, device: 'Counter', state: fresh() }); assert.equal(r.code, 200, r.error)
  A = new Till(r); await A.sync(); assert.equal(A.till, 1); assert.equal(A.s.products.length, 18); assert.equal(A.s.shop.name, 'Musa Stores')
  assert.equal((await post('/api/login', { email: 'ada@example.com', password: 'wrong password', device: 'x' })).code, 401)
  B = new Till(await post('/api/login', { email: 'ada@example.com', password: PW, device: 'Phone' })); await B.sync(); assert.equal(B.till, 2)
  assert.deepEqual(new Set(B.s.products.map((x) => x.id)), new Set(A.s.products.map((x) => x.id)))
})
test('two tills sell offline, then both merge without losing a sale', async () => {
  const a = A.sale('Mango', 3, [{ m: 'Cash', a: 2000 }]), b = B.sale('Mango', 2, [{ m: 'Transfer', a: 1000 }]) // neither knows about the other
  assert.deepEqual((await B.sync([b])).map((x) => x.error), [null]); assert.deepEqual((await A.sync([a])).map((x) => x.error), [null]); await B.sync()
  assert.equal(A.stock('Mango'), 53); assert.equal(B.stock('Mango'), 53); assert.deepEqual(new Set(B.s.sales.map((x) => x.no)), new Set(['1001', '2-1001']))
  // The reply got lost and the till sends it again: nothing happens twice.
  assert.deepEqual((await A.sync([a])).map((x) => x.error), [null]); assert.equal(A.stock('Mango'), 53)
  assert.equal((await pool.query('select sum(total)::int as t, count(*)::int as n from sales')).rows[0].t, 2500)
})
test('many tills syncing at the same moment keep stock exact', async () => {
  const before = A.stock('Orange'), jobs = []
  for (let i = 0; i < 20; i++) { const t = i % 2 ? A : B; const op = t.sale('Orange', 1, [{ m: 'Cash', a: 200 }]); op.data.seq = 2000 + i; op.data.no = c.saleNo(t.till, op.data.seq); jobs.push(post('/api/sync', { since: 0, ops: [op] }, t.token)) }
  const rs = await Promise.all(jobs); assert.ok(rs.every((r) => r.code === 200 && r.results[0].error === null))
  await A.sync(); await B.sync(); assert.equal(A.stock('Orange'), before - 20); assert.equal(B.stock('Orange'), before - 20)
})
test('the till that takes payment first gets the last one', async () => {
  await A.sync(); await B.sync(); const g = A.s.products.find((x) => x.name === 'Ginger'), keep = (t, qty) => post('/api/reserve', { lines: qty ? [{ pid: g.id, qty }] : [] }, t.token)
  assert.equal(g.stock, 3)
  // Both ask at the same moment for more than there is for two.
  const both = await Promise.all([keep(A, 2), keep(B, 2)]); assert.deepEqual(both.map((x) => x.code).sort(), [200, 409]); assert.match(both.find((x) => x.code === 409).error, /Only 1 kg of Ginger is free. Another till/)
  const [win, lose] = both[0].code === 200 ? [A, B] : [B, A]
  assert.equal((await keep(lose, 1)).code, 200); assert.equal((await keep(win, 3)).code, 409); assert.equal((await keep(win, 2)).code, 200, 'asking again keeps your own')
  await keep(lose, 0); assert.equal((await keep(win, 3)).code, 200); assert.match((await keep(lose, 1)).error, /Another till is selling the last Ginger/)
  await keep(win, 0); assert.equal((await keep(lose, 1)).code, 200, 'closing the payment lets go')
  assert.equal((await keep(win, 2)).code, 200); await win.sync([win.sale('Ginger', 2, [{ m: 'Cash', a: 7000 }])]); assert.equal((await pool.query('select count(*)::int as n from reservations')).rows[0].n, 1, 'a finished sale lets go of its own only')
  assert.match((await keep(win, 1)).error, /Another till/); await pool.query("update reservations set expires_at = now() - interval '1 second'"); assert.equal((await keep(win, 1)).code, 200, 'a till that died lets go'); await keep(win, 0)
  assert.match((await keep(lose, 2)).error, /^Only 1 kg of Ginger left$/); assert.equal((await post('/api/reserve', { lines: [{ pid: g.id, qty: -1 }] }, A.token)).code, 400); await A.sync(); await B.sync()
})
test('credit, refund, repayment and cash-up agree between till and server', async () => {
  const k = A.s.customers[0].id
  await A.sync([A.sale('Watermelon', 2, [{ m: 'Credit', a: 4750 }], { customerId: k })]); assert.equal(A.s.customers[0].owe, 4750)
  await B.sync(); await B.sync([B.op('repay', { customerId: k, a: 750, m: 'Cash' })]); await A.sync(); assert.equal(A.s.customers[0].owe, 4000)
  const shift = c.openShift(A.s, 1), want = c.drawer(A.s, shift).expected
  await A.sync([A.op('shiftClose', { counted: want })]); const done = A.s.shifts.find((x) => x.id === shift.id); assert.equal(done.expected, want); assert.ok(done.closedAt)
  const sale = A.s.sales.find((x) => x.no === '1001'), r = await B.sync([B.op('refund', { id: sale.id }), B.op('refund', { id: sale.id })])
  assert.equal(r[0].error, null); assert.match(r[1].error, /already refunded/); await A.sync(); assert.equal(A.stock('Mango'), 56)
})
test('a receipt changed on one till is the same on every till, even after its drawer was counted', async () => {
  const id = A.s.products.find((x) => x.name === 'Mango').id, k = A.s.customers[0].id, before = A.stock('Mango'), owed = A.s.customers[0].owe
  await A.sync([A.op('shiftOpen', { float: 0 }), A.sale('Mango', 4, [{ m: 'Cash', a: 2000 }])]); const x = A.s.sales.find((y) => y.lines[0].pid === id && y.till === 1 && !y.refundedAt), shift = x.shift
  await A.sync([A.op('shiftClose', { counted: 0 })]); await B.sync(); const due = A.s.shifts.find((y) => y.id === shift).expected
  const data = c.makeEdit(B.s, B.s.sales.find((y) => y.id === x.id), { items: [{ pid: id, qty: 3, price: 500 }], pays: [{ m: 'Transfer', a: 1000 }, { m: 'Credit', a: 500 }], customerId: k, why: 'Typed cash' })
  const r = await B.sync([B.op('editSale', data), B.op('editSale', data)]); assert.equal(r[0].error, null); assert.match(r[1].error, /another device/)
  await A.sync(); const y = A.s.sales.find((z) => z.id === x.id)
  assert.equal(y.total, 1500); assert.equal(y.edits.length, 1); assert.equal(A.stock('Mango'), before - 3); assert.equal(A.s.customers[0].owe, owed + 500); assert.equal(A.s.shifts.find((z) => z.id === shift).expected, due - 2000)
  assert.ok(A.s.log.some((l) => /Typed cash/.test(l.what))); assert.deepEqual(A.s.sales.find((z) => z.id === x.id), B.s.sales.find((z) => z.id === x.id))
  assert.equal((await A.sync([A.op('refund', { id: x.id })]))[0].error, null); await B.sync(); assert.equal(B.stock('Mango'), before); assert.equal(A.s.customers[0].owe, owed)
})
test('photos travel once, removals reach every till, barcodes stay unique', async () => {
  const p = A.s.products.find((x) => x.name === 'Lemon'), img = 'data:image/webp;base64,' + 'A'.repeat(5000)
  await A.sync([A.op('product', { id: p.id, add: 0, set: { img, barcode: '555' } })]); await B.sync(); assert.equal(B.s.products.find((x) => x.id === p.id).img, img)
  const r = await post('/api/sync', { since: B.rev, ops: [B.sale('Lemon', 1, [{ m: 'Cash', a: 350 }])] }, B.token), row = r.changes.products.up[0]; assert.equal(row.sameImg, true); assert.equal(row.img, undefined); await B.sync(); assert.equal(B.s.products.find((x) => x.id === p.id).img.length, img.length)
  const q = B.s.products.find((x) => x.name === 'Ginger'); assert.match((await B.sync([B.op('product', { id: q.id, add: 0, set: { barcode: '555' } })]))[0].error, /barcode/)
  await A.sync([A.op('removeProduct', { id: p.id })]); await B.sync(); assert.ok(!B.s.products.some((x) => x.id === p.id))
  assert.equal((await A.sync([A.op('product', { id: q.id, add: 0, set: { barcode: '555' } })]))[0].error, null)
})
test('the server enforces roles, tills and honest sums itself', async () => {
  await A.sync([A.op('staff', { id: 'amina', name: 'Amina', role: 'Cashier', active: true, hash: 'c'.repeat(64), salt: 'd'.repeat(32) })])
  const m = A.s.products.find((x) => x.name === 'Mango'), sale = A.s.sales.find((x) => !x.refundedAt)
  const good = A.sale('Mango', 1, [{ m: 'Cash', a: 500 }])
  const r = await A.sync([
    A.op('refund', { id: sale.id }, { by: 'amina' }), A.op('product', { id: m.id, add: 0, set: { price: 1 } }, { by: 'amina' }), A.op('staff', { id: 'amina', name: 'Amina', role: 'Owner', active: true }, { by: 'amina' }),
    { ...good, id: 'x1', data: { ...good.data, total: 1 } }, { ...good, id: 'x2', till: 2 }, { ...good, id: 'x3', type: 'constructor' }, { ...good, id: 'x4', data: { ...good.data, customer: 'a\u0000b' } }, { id: "x'; drop table sales;--" }, {}, good,
  ])
  assert.deepEqual(r.map((x) => !!x.error), [true, true, true, true, true, true, true, true, true, false]); assert.equal(A.stock('Mango'), 55)
})
test('one shop can never read or touch another', async () => {
  const X = new Till(await post('/api/signup', { email: 'other@example.com', password: PW, device: 'x', state: fresh('Other shop') })); await X.sync(); X2 = X.token
  const theirs = A.s.sales.find((x) => !x.refundedAt), p = A.s.products[0]
  const r = await X.sync([X.op('refund', { id: theirs.id }), X.op('product', { id: p.id, add: -5, set: { price: 1 } }), X.op('removeProduct', { id: p.id })])
  assert.ok(r[0].error && r[1].error); await A.sync(); assert.equal(A.s.products.find((x) => x.id === p.id).price, p.price); assert.ok(!X.s.sales.length)
  assert.equal((await post('/api/login', { email: 'other@example.com', password: PW, device: 'x', shopId: (await pool.query("select id from shops where name = 'Musa Stores'")).rows[0].id })).code, 404)
})
test('removed devices, bad tokens and password guessing are stopped', async () => {
  assert.equal((await post('/api/sync', { since: 0, ops: [] })).code, 401); assert.equal((await post('/api/sync', { since: 0, ops: [] }, 'A'.repeat(43))).code, 401)
  const list = (await app.inject({ url: '/api/devices', headers: { authorization: 'Bearer ' + A.token } })).json().devices; assert.equal(list.length, 2)
  const id = list.find((x) => !x.me).id
  assert.equal((await post('/api/devices/remove', { email: 'other@example.com', password: PW, id }, A.token)).code, 404)
  assert.equal((await post('/api/devices/remove', { email: 'ada@example.com', password: PW, id }, A.token)).code, 200); assert.equal((await post('/api/sync', { since: 0, ops: [] }, B.token)).code, 401)
  let last; for (let i = 0; i < 11; i++) last = await post('/api/login', { email: 'ada@example.com', password: 'nope nope nope', device: 'x' }); assert.equal(last.code, 429)
  const raw = JSON.stringify((await pool.query('select * from accounts, devices')).rows); assert.ok(!raw.includes(PW) && !raw.includes(A.token))
})
test('register says whether the email still needs its code, and logging out stops only that device', async () => {
  const creds = { email: 'out@example.com', password: PW }, r = await post('/api/signup', { ...creds, device: 'Android', state: fresh('Out Shop') }); assert.equal(r.confirmed, false)
  assert.equal((await post('/api/signup', { ...creds, password: 'not the password', device: 'x', state: fresh() })).code, 401)
  const b = await post('/api/login', { ...creds, device: 'Computer' }); assert.equal((await post('/api/logout', {})).code, 401)
  assert.equal((await post('/api/logout', {}, b.token)).code, 200); assert.equal((await post('/api/sync', { since: 0, ops: [] }, b.token)).code, 401); assert.equal((await post('/api/sync', { since: 0, ops: [] }, r.token)).code, 200)
})
test('a forgotten password is reset by email, once, and only by its owner', async () => {
  const email = 'forgot@example.com', NEW = 'a brand new password', T = new Till(await post('/api/signup', { email, password: PW, device: 'x', state: fresh('Forgetful') })); await T.sync(); const owner = T.s.staff[0]
  await pool.query('update accounts set confirmed_at = now() where email = $1', [email])
  const link = () => /#reset-([\w-]{43})$/.exec(sent.at(-1).button.url)[1]
  sent.length = 0; assert.deepEqual(await post('/api/password/forgot', { email: 'nobody@example.com' }), { ok: true, code: 200 }); assert.equal(sent.length, 0)
  assert.deepEqual(await post('/api/password/forgot', { email: 'Forgot@Example.com' }), { ok: true, code: 200 }); assert.equal(sent.length, 1); assert.equal(sent[0].to, email); const one = link()
  assert.ok(!JSON.stringify((await pool.query('select * from password_resets')).rows).includes(one))
  await post('/api/password/forgot', { email }); const two = link(); assert.notEqual(one, two)
  assert.equal((await post('/api/password/reset', { token: 'A'.repeat(43), next: NEW })).code, 400); assert.equal((await post('/api/password/reset', { token: two, next: 'short' })).code, 400)
  assert.equal((await post('/api/password/reset', { token: two, next: NEW })).email, email); assert.match(sent.at(-1).subject, /was changed/)
  for (const t of [one, two]) assert.equal((await post('/api/password/reset', { token: t, next: PW })).code, 400)
  assert.equal((await post('/api/login', { email, password: PW, device: 'x' })).code, 401); assert.equal((await post('/api/login', { email, password: NEW, device: 'x' })).code, 200)
  await post('/api/password/forgot', { email }); const old = link(); await pool.query("update password_resets set expires_at = now() - interval '1 second'"); assert.equal((await post('/api/password/reset', { token: old, next: PW })).code, 400)
  const n = sent.length; assert.equal((await post('/api/password/forgot', { email })).code, 200); assert.equal(sent.length, n) // too many ask in an hour sends nothing
  assert.equal((await post('/api/password/change', { email, password: NEW, next: PW })).code, 200)
  await T.sync()
  const pin = { staff: owner.id, hash: 'e'.repeat(64), salt: 'f'.repeat(32) }
  assert.equal((await post('/api/owner-pin', { email, password: 'wrong wrong', ...pin }, T.token)).code, 401); assert.equal((await post('/api/owner-pin', { email, password: PW, ...pin })).code, 401); assert.equal((await post('/api/owner-pin', { email: 'other@example.com', password: PW, ...pin }, T.token)).code, 403)
  await T.sync([T.op('staff', { id: 'kash', name: 'Kash', role: 'Cashier', active: true, hash: 'c'.repeat(64), salt: 'd'.repeat(32) })]); assert.equal((await post('/api/owner-pin', { email, password: PW, ...pin, staff: 'kash' }, T.token)).code, 404)
  assert.equal((await post('/api/owner-pin', { email, password: PW, ...pin }, T.token)).code, 200); await T.sync(); assert.equal(T.s.staff.find((x) => x.id === owner.id).hash, pin.hash)
})

test('an email is confirmed only with the code, on the shop\'s own till', async () => {
  sent.length = 0; const email = 'typo@example.com', T = new Till(await post('/api/signup', { email, password: PW, device: 'x', state: fresh('Typo') })), code = () => /^(\d{6}) is/.exec(sent.at(-1).subject)[1]
  const acct = async () => (await post('/api/sync', { since: 0, ops: [] }, T.token)).account
  assert.equal(sent[0].to, email); assert.equal((await acct()).confirmed, false); const n = sent.length; assert.equal((await post('/api/password/forgot', { email })).code, 200); assert.equal(sent.length, n, 'an unconfirmed address gets no reset link'); const first = code(), wrong = first === '000000' ? '111111' : '000000'
  assert.equal((await post('/api/email/confirm', { code: first })).code, 401); assert.equal((await post('/api/email/confirm', { code: first }, X2)).code, 400) // a stranger's shop cannot use it
  for (let i = 0; i < 5; i++) assert.equal((await post('/api/email/confirm', { code: wrong }, T.token)).code, 400)
  assert.match((await post('/api/email/confirm', { code: first }, T.token)).error, /too many/)
  assert.equal((await post('/api/email/change', { email, password: 'not the one', next: 'right@example.com' }, T.token)).code, 401); assert.equal((await post('/api/email/change', { email, password: PW, next: 'ada@example.com' }, T.token)).code, 409)
  assert.equal((await post('/api/email/change', { email, password: PW, next: 'Right@Example.com' }, T.token)).email, 'right@example.com'); assert.equal(sent.at(-1).to, 'right@example.com')
  assert.equal((await post('/api/email/confirm', { code: code() }, T.token)).code, 200); assert.deepEqual(await acct(), { email: 'right@example.com', confirmed: true, plan: null }); assert.equal((await post('/api/email/send', {}, T.token)).code, 409)
  await post('/api/email/change', { email: 'right@example.com', password: PW, next: 'third@example.com' }, T.token); assert.ok(sent.some((m) => m.to === 'right@example.com' && /was changed/.test(m.subject))); assert.equal((await acct()).confirmed, false)
})
test('only a listed, confirmed admin with the emailed code gets in, and blocking a shop loses nothing', async () => {
  const get = async (t) => { const r = await app.inject({ url: '/api/admin/shops', headers: t ? { authorization: 'Bearer ' + t } : {} }); return { code: r.statusCode, ...r.json() } }
  const codeFor = (to, part) => sent.filter((m) => m.to === to && m.subject.includes(part)).at(-1).subject.slice(0, 6)
  const boss = { email: 'boss@example.com', password: PW }, own = await post('/api/signup', { ...boss, device: 'x', state: fresh('Boss Shop') }), shopper = { email: 'keeper@example.com', password: PW }
  const k = await post('/api/signup', { ...shopper, device: 'till', state: fresh('Keeper Shop') }), T = new Till(k); await T.sync()
  assert.equal((await post('/api/admin/login', boss)).code, 403) // on the list but not confirmed
  assert.equal((await post('/api/email/confirm', { code: codeFor(boss.email, 'your Paynote code') }, own.token)).code, 200)
  assert.equal((await post('/api/admin/login', shopper)).code, 403); assert.equal((await post('/api/admin/login', { ...boss, password: 'wrong wrong wrong' })).code, 401)
  const a = await post('/api/admin/login', boss); assert.equal((await get(a.token)).code, 401) // no code yet
  const right = codeFor(boss.email, 'admin code'), wrong = right === '000000' ? '111111' : '000000'
  assert.equal((await post('/api/admin/code', { code: wrong }, a.token)).code, 400); assert.equal((await post('/api/admin/code', { code: right }, a.token)).code, 200); assert.equal((await get()).code, 401); assert.equal((await get(k.token)).code, 401)
  const guess = await post('/api/admin/login', boss), real = codeFor(boss.email, 'admin code'); for (let i = 0; i < 5; i++) await post('/api/admin/code', { code: real === '000000' ? '111111' : '000000' }, guess.token)
  assert.equal((await post('/api/admin/code', { code: real }, guess.token)).code, 401)
  let l = await get(a.token), row = l.shops.find((x) => x.name === 'Keeper Shop'); assert.equal(row.email, shopper.email); assert.ok(!JSON.stringify(l).includes('total_sales') && !('data' in row))
  assert.equal((await post('/api/admin/reset', { shop: row.id }, a.token)).code, 409); assert.equal((await post('/api/admin/pause', { shop: row.id, on: true, why: ' ' }, a.token)).code, 400)
  assert.equal((await post('/api/admin/pause', { shop: row.id, on: true, why: 'No payment' }, k.token)).code, 401)
  assert.equal((await post('/api/admin/pause', { shop: row.id, on: true, why: 'No payment' }, a.token)).code, 200)
  const op = T.sale('Mango', 1, [{ m: 'Cash', a: 50000 }]), n = T.stock('Mango')
  assert.equal((await post('/api/sync', { since: T.rev, ops: [op] }, T.token)).code, 423); assert.equal((await post('/api/login', { ...shopper, device: 'y' })).code, 423); assert.equal((await post('/api/signup', { ...shopper, device: 'y', state: fresh() })).code, 423)
  assert.equal((await post('/api/admin/pause', { shop: row.id, on: false, why: '' }, a.token)).code, 200)
  const [res] = await T.sync([op]); assert.ok(!res.error, res.error); assert.equal(T.stock('Mango'), n - 1)
  l = await get(a.token); assert.deepEqual(l.log.map((x) => x.what), ['Unblocked', 'Blocked: No payment'])
  await post('/api/password/change', { ...boss, next: 'a brand new password' }); assert.equal((await get(a.token)).code, 401)
})
test('with its own address, admin answers there and nowhere else', async () => {
  const two = buildApp({ pool, admins: ['boss@example.com'], adminUrl: 'https://admin.paynote.site' }), ask = (url, host) => two.inject({ url, headers: { host } })
  const go = await ask('/admin', 'www.paynote.site'); assert.equal(go.statusCode, 302); assert.equal(go.headers.location, 'https://admin.paynote.site')
  assert.equal((await ask('/api/admin/shops', 'www.paynote.site')).statusCode, 404); assert.equal((await ask('/api/admin/shops', 'admin.paynote.site')).statusCode, 401)
  assert.equal((await ask('/api/devices', 'admin.paynote.site')).statusCode, 404); assert.equal((await ask('/api/devices', 'www.paynote.site')).statusCode, 401)
  assert.equal((await ask('/api/health', 'admin.paynote.site')).statusCode, 200); assert.equal((await ask('/api/health', '127.0.0.1:8080')).statusCode, 200); await two.close()
})
test('the mailer talks to Resend the way it expects', async () => {
  const got = [], codes = [500, 200, 403], srv = createServer((q, r) => { let b = ''; q.on('data', (x) => (b += x)).on('end', () => { got.push({ h: q.headers, b: JSON.parse(b) }); r.writeHead(codes[got.length - 1], { 'Content-Type': 'application/json' }).end('{"message":"domain not verified"}') }) })
  await new Promise((f) => srv.listen(0, '127.0.0.1', f)); const mail = makeMailer({ key: 're_test', from: 'Paynote <no-reply@paynote.site>', api: `http://127.0.0.1:${srv.address().port}` }), m = { to: 'a@b.co', id: 'k1', subject: 'Hi <b>', body: ['One'], button: { label: 'Go', url: 'https://x.co/#reset-1' } }
  await mail(m); assert.equal(got.length, 2); assert.equal(got[0].h.authorization, 'Bearer re_test'); assert.equal(got[0].h['idempotency-key'], got[1].h['idempotency-key']); assert.deepEqual(got[1].b.to, ['a@b.co']); assert.ok(!got[1].b.html.includes('<b>')); assert.ok(got[1].b.text.includes('https://x.co/#reset-1'))
  await assert.rejects(mail(m), /403.*domain not verified/); assert.equal(got.length, 3); srv.close(); assert.equal(makeMailer({}), null)
})
test('customer link: owner turns it on, a customer orders, the till packs and sells it', async () => {
  const r = await post('/api/signup', { email: 'link@example.com', password: PW, device: 'Counter', state: fresh('Link Shop') }), T = new Till(r); await T.sync()
  const own = T.s.staff[0].id, get = async (u) => { const x = await app.inject(u); return { code: x.statusCode, type: x.headers['content-type'], cache: x.headers['cache-control'], ...(x.headers['content-type'].includes('json') ? x.json() : {}) } }
  assert.equal((await get('/api/s/link-shop')).code, 404)
  assert.equal((await post('/api/link', { by: 'nobody', slug: 'link-shop', on: true }, T.token)).code, 403); assert.equal((await post('/api/link', { by: own, slug: 'Bad Slug!', on: true }, T.token)).code, 400); assert.equal((await post('/api/link', { by: own, slug: 'login', on: true }, T.token)).code, 400)
  assert.equal((await post('/api/link', { by: own, slug: 'link-shop', on: true }, T.token)).code, 200)
  const page = await get('/api/s/link-shop'), text = JSON.stringify(page); assert.equal(page.shop.name, 'Link Shop'); assert.equal(page.products.length, 18)
  for (const secret of ['cost', 'stock"', 'hash', 'salt', 'accountNo', 'target', 'Ada']) assert.ok(!text.includes(secret), secret)
  const mango = page.products.find((p) => p.name === 'Mango'), tom = page.products.find((p) => p.name === 'Tomatoes'), id = '11111111-2222-4333-8444-555555555555'
  const order = { id, name: 'Grace', phone: '0803 555 0100', note: '', lines: [{ pid: mango.id, qty: 2 }, { pid: tom.id, qty: 1.5 }] }
  for (const bad of [{ lines: [{ pid: 'nope', qty: 1 }] }, { lines: [{ pid: mango.id, qty: 1.5 }] }, { lines: [{ pid: mango.id, qty: -1 }] }, { phone: '<script>' }, { lines: [] }, { name: ' ' }]) assert.ok((await post('/api/s/link-shop/orders', { ...order, ...bad })).code >= 400, JSON.stringify(bad))
  const a = await post('/api/s/link-shop/orders', { ...order, total: 1 }), b = await post('/api/s/link-shop/orders', order); assert.equal(a.total, 3700); assert.equal(a.code.length, 4, JSON.stringify(a)); assert.equal(b.id, a.id)
  await T.sync(); assert.equal(T.s.orders.length, 1); assert.equal(T.s.orders[0].name, 'Grace'); assert.equal(T.stock('Mango'), 58)
  assert.equal((await T.sync([T.op('order', { id, status: 'ready' })]))[0].error, null); assert.equal((await get('/api/s/link-shop/orders/' + id)).status, 'ready')
  const sale = c.makeSale(T.s, { cart: a.lines.map((l) => [l.pid, l.qty]), pays: [{ m: 'Cash', a: 4000 }], till: 1, orderId: id })
  assert.equal((await T.sync([T.op('sale', sale)]))[0].error, null); assert.equal((await get('/api/s/link-shop/orders/' + id)).status, 'done'); assert.equal(T.stock('Mango'), 56)
  assert.match((await T.sync([T.op('order', { id, status: 'cancelled' })]))[0].error, /already paid/)
  await T.sync([T.op('product', { id: mango.id, add: 0, set: { img: 'data:image/png;base64,iVBORw0KGgo=' } })]); const ph = await get((await get('/api/s/link-shop')).products.find((p) => p.id === mango.id).img); assert.equal(ph.type, 'image/png'); assert.match(ph.cache, /immutable/)
  assert.equal((await post('/api/link', { by: A.s.staff.find((x) => x.role === 'Owner').id, slug: 'link-shop', on: true }, A.token)).code, 409)
  await post('/api/link', { by: own, slug: 'link-shop', on: false }, T.token); assert.equal((await get('/api/s/link-shop')).code, 404); assert.equal((await post('/api/s/link-shop/orders', { ...order, id: id.replace('1', '2') })).code, 404)
})
test('a large shop arrives in pages with nothing missing', async () => {
  const s = fresh('Big'); s.sales = Array.from({ length: 4000 }, (_, i) => ({ id: 's' + i, seq: 5000 - i, no: String(5000 - i), till: 1, at: 1.79e12 - i, staff: 'Ada', shift: 'q', customerId: null, customer: '', lines: [], pays: [], sub: 0, disc: 0, total: 0, vat: 0, change: 0 }))
  const T = new Till(await post('/api/signup', { email: 'big@example.com', password: PW, device: 'x', state: s })); await T.sync(); assert.equal(T.s.sales.length, 4000); assert.equal(c.nextSeq(T.s, 1), 5001)
  assert.equal((await pool.query("select qty::float as q, total::int as t from sale_lines where product = 'Watermelon'")).rows[0].t, 5000)
})
