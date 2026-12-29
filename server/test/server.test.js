import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import * as c from '../../frontend/src/core.js'
import { buildApp } from '../src/app.js'
import { makePool, migrate } from '../src/db.js'

const url = process.env.TEST_DATABASE_URL
if (!url || !/test/.test(url)) throw new Error('Set TEST_DATABASE_URL to an empty database with "test" in its name')
const pool = makePool(url); let app
before(async () => { await pool.query('drop schema public cascade; create schema public'); await migrate(pool); await migrate(pool); app = buildApp({ pool }) })
after(async () => { await app.close(); await pool.end() })

const PW = 'correct horse battery'
const post = async (path, body, token) => { const r = await app.inject({ method: 'POST', url: path, payload: body, headers: token ? { authorization: 'Bearer ' + token } : {} }); return { code: r.statusCode, ...r.json() } }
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
test('credit, refund, repayment and cash-up agree between till and server', async () => {
  const k = A.s.customers[0].id
  await A.sync([A.sale('Watermelon', 2, [{ m: 'Credit', a: 4750 }], { customerId: k })]); assert.equal(A.s.customers[0].owe, 4750)
  await B.sync(); await B.sync([B.op('repay', { customerId: k, a: 750, m: 'Cash' })]); await A.sync(); assert.equal(A.s.customers[0].owe, 4000)
  const shift = c.openShift(A.s, 1), want = c.drawer(A.s, shift).expected
  await A.sync([A.op('shiftClose', { counted: want })]); const done = A.s.shifts.find((x) => x.id === shift.id); assert.equal(done.expected, want); assert.ok(done.closedAt)
  const sale = A.s.sales.find((x) => x.no === '1001'), r = await B.sync([B.op('refund', { id: sale.id }), B.op('refund', { id: sale.id })])
  assert.equal(r[0].error, null); assert.match(r[1].error, /already refunded/); await A.sync(); assert.equal(A.stock('Mango'), 56)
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
  const X = new Till(await post('/api/signup', { email: 'other@example.com', password: PW, device: 'x', state: fresh('Other shop') })); await X.sync()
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
test('a large shop arrives in pages with nothing missing', async () => {
  const s = fresh('Big'); s.sales = Array.from({ length: 4000 }, (_, i) => ({ id: 's' + i, seq: 5000 - i, no: String(5000 - i), till: 1, at: 1.79e12 - i, staff: 'Ada', shift: 'q', customerId: null, customer: '', lines: [], pays: [], sub: 0, disc: 0, total: 0, vat: 0, change: 0 }))
  const T = new Till(await post('/api/signup', { email: 'big@example.com', password: PW, device: 'x', state: s })); await T.sync(); assert.equal(T.s.sales.length, 4000); assert.equal(c.nextSeq(T.s, 1), 5001)
  assert.equal((await pool.query("select qty::float as q, total::int as t from sale_lines where product = 'Watermelon'")).rows[0].t, 5000)
})
