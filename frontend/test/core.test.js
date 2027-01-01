import test from 'node:test'
import assert from 'node:assert/strict'
import * as c from '../src/core.js'

const base = () => { const s = c.newState({ shopName: 'Test', kind: 'Supermarket', owner: { name: 'Ada', hash: 'h', salt: 's' }, sample: true }); s.shop.memberPct = 0; return s }
const P = (s, n) => s.products.find((p) => p.name === n)
const own = (s) => s.staff[0].id
const run = (s, type, data, o = {}) => c.apply(s, c.makeOp(type, data, { by: own(s), ...o }))
const sell = (s, cart, pays, o = {}) => run(s, 'sale', c.makeSale(s, { cart, pays, till: o.till, customerId: o.customerId, discount: o.discount }), o)
const withStaff = (s, name, role) => run(s, 'staff', { id: name, name, role, active: true, hash: 'a'.repeat(64), salt: 'b'.repeat(32) })

test('totals, kilo lines, VAT inside the price, discounts', () => {
  const s = base(); P(s, 'Orange').vat = true
  const t = c.totals(s, [[P(s, 'Tomatoes').id, 1.5], [P(s, 'Orange').id, 10]])
  assert.equal(t.total, 4700); assert.equal(t.vat, Math.round((2000 * 7.5) / 107.5))
  s.shop.memberPct = 5
  assert.equal(c.totals(s, [[P(s, 'Mango').id, 2]], { customerId: 'x' }).total, 950)
  assert.equal(c.totals(s, [[P(s, 'Mango').id, 2]], { discount: 99999 }).total, 0)
})
test('shop links are tidy and never take a page the site needs', () => {
  assert.equal(c.slugFor('Musa & Sons Stores!'), 'musa-sons-stores'); assert.equal(c.slugFor('Pay'), 'pay-shop');
  for (const n of ['Admin', 'A', '', '---', 'x'.repeat(80), 'Store']) assert.ok(c.slugOk(c.slugFor(n)), n + ' > ' + c.slugFor(n))
  for (const v of ['api', 'login', 'install', 'sw.js', '-a-', 'ab', 'Musa', 'a b c', 'a/b', undefined]) assert.ok(!c.slugOk(v), String(v))
})
test('only cash can give change', () => {
  assert.deepEqual(c.addPay([], 'Card', 5000, 1000), [{ m: 'Card', a: 1000 }])
  assert.deepEqual(c.addPay([], 'Cash', 5000, 1000), [{ m: 'Cash', a: 5000 }])
})
test('split sale moves stock, drawer and report together, and refund reverses it', () => {
  let s = run(base(), 'shiftOpen', { float: 10000 })
  s = sell(s, [[P(s, 'Tomatoes').id, 1.5], [P(s, 'Mango').id, 2]], [{ m: 'Transfer', a: 1700 }, { m: 'Cash', a: 5000 }])
  assert.equal(s.sales[0].change, 3000); assert.equal(s.sales[0].no, '1001'); assert.equal(P(s, 'Tomatoes').stock, 24.5)
  assert.equal(c.drawer(s, c.openShift(s)).expected, 12000)
  const d = c.daily(s); assert.equal(d.total, 3700); assert.equal(d.mix.Cash + d.mix.Transfer, 3700); assert.equal(d.profit, 3700 - 2025 - 680)
  const id = s.sales[0].id; s = run(s, 'refund', { id })
  assert.equal(P(s, 'Tomatoes').stock, 26); assert.equal(c.drawer(s, c.openShift(s)).expected, 10000); assert.equal(c.daily(s).total, 0)
  assert.throws(() => run(s, 'refund', { id }), /already/)
})
test('credit needs a customer, respects the limit, and refunds correctly after repayment', () => {
  let s = base(); const cart = [[P(s, 'Watermelon').id, 2]], pays = [{ m: 'Credit', a: 5000 }], k = s.customers[0]
  assert.throws(() => c.makeSale(s, { cart, pays }), /customer/)
  k.limit = 4000; assert.throws(() => c.makeSale(s, { cart, pays, customerId: k.id }), /limit/); k.limit = 9000
  s = sell(s, cart, pays, { customerId: k.id }); assert.equal(s.customers[0].owe, 5000)
  s = run(s, 'repay', { customerId: k.id, a: 2000, m: 'Cash' }); assert.equal(c.drawer(s, c.openShift(s)).expected, 2000)
  s = run(s, 'refund', { id: s.sales[0].id }); assert.equal(s.customers[0].owe, 0); assert.equal(c.drawer(s, c.openShift(s)).expected, 0)
})
test('two tills keep separate drawers and sale numbers', () => {
  let s = base(); const cart = [[P(s, 'Mango').id, 1]], pays = [{ m: 'Cash', a: 500 }]
  s = sell(s, cart, pays); s = sell(s, cart, pays, { till: 2 }); s = sell(s, cart, pays, { till: 2 })
  assert.deepEqual(s.sales.map((x) => x.no), ['2-1002', '2-1001', '1001'])
  assert.equal(c.drawer(s, c.openShift(s, 1)).expected, 500); assert.equal(c.drawer(s, c.openShift(s, 2)).expected, 1000); assert.equal(P(s, 'Mango').stock, 55)
})
test('a forged sale is refused', () => {
  const s = base(), good = c.makeSale(s, { cart: [[P(s, 'Mango').id, 1]], pays: [{ m: 'Cash', a: 500 }] })
  for (const bad of [{ total: 1 }, { sub: 1 }, { change: 400 }, { pays: [{ m: 'Cash', a: 1 }] }, { vat: 9999 }, { lines: [{ ...good.lines[0], qty: -5 }] }, { no: '7' }, { pays: [{ m: 'Credit', a: 500 }] }]) assert.throws(() => run(s, 'sale', { ...good, ...bad }), JSON.stringify(bad))
})
test('permissions hold inside apply, not only on the screen', () => {
  let s = withStaff(withStaff(base(), 'cash', 'Cashier'), 'boss', 'Manager')
  s = sell(s, [[P(s, 'Mango').id, 1]], [{ m: 'Cash', a: 500 }], { by: 'cash' }); const id = s.sales[0].id
  assert.throws(() => run(s, 'refund', { id }, { by: 'cash' }), /manager/)
  assert.throws(() => run(s, 'refund', { id }, { by: 'cash', ok: 'cash' }), /manager/)
  assert.throws(() => run(s, 'product', { id: P(s, 'Mango').id, add: 0, set: { price: 1 } }, { by: 'cash' }), /cannot/)
  assert.throws(() => run(s, 'staff', { id: 'cash', name: 'cash', role: 'Owner', active: true }, { by: 'boss' }), /cannot/)
  assert.throws(() => sell(s, [[P(s, 'Mango').id, 1]], [{ m: 'Cash', a: 400 }], { by: 'cash', discount: 100 }), /manager/)
  assert.equal(run(s, 'refund', { id }, { by: 'cash', ok: 'boss' }).sales[0].refundedBy, 'boss')
  assert.throws(() => run(s, 'staff', { id: own(s), name: 'Ada', role: 'Cashier', active: true }), /owner/)
  const off = run(s, 'staff', { id: 'cash', name: 'cash', role: 'Cashier', active: false })
  assert.ok(sell(off, [[P(s, 'Mango').id, 1]], [{ m: 'Cash', a: 500 }], { by: 'cash' })); assert.throws(() => run(off, 'payOut', { a: 5, why: '' }, { by: 'cash' }), /sign in/)
})
test('product edits send differences, so a sale elsewhere survives', () => {
  let s = base(); const p = P(s, 'Ginger')
  s = sell(s, [[p.id, 1]], [{ m: 'Cash', a: 3500 }]); s = run(s, 'product', { id: p.id, add: 5, set: { price: 3600 } })
  assert.equal(P(s, 'Ginger').stock, 7); assert.equal(P(s, 'Ginger').price, 3600); assert.match(s.log[0].what, /price/)
  s = run(s, 'product', { id: p.id, add: 0, set: { barcode: '123' } })
  assert.throws(() => run(s, 'product', { id: P(s, 'Mango').id, add: 0, set: { barcode: '123' } }), /barcode/)
  assert.throws(() => run(s, 'product', { id: p.id, add: 0, set: { img: 'https://evil.example/x' } }), /damaged/)
  assert.throws(() => run(s, 'product', { id: 'gone', add: 0, set: { name: 'x', price: 1 } }), /removed/)
})
test('receiving stock, taking cash out and closing the till', () => {
  let s = run(base(), 'shiftOpen', { float: 5000 }); const p = P(s, 'Ginger')
  s = run(s, 'receive', { supplier: 'Farm', lines: [{ pid: p.id, name: p.name, qty: 10, cost: 2800, expiry: '' }] })
  assert.equal(P(s, 'Ginger').stock, 13); assert.equal(s.deliveries[0].value, 28000)
  s = run(s, 'payOut', { a: 1000, why: 'Diesel' }); s = run(s, 'shiftClose', { counted: 3900 })
  assert.equal(s.shifts[0].counted - s.shifts[0].expected, -100); assert.equal(c.openShift(s), undefined)
})
test('old backups upgrade, bad ones are refused, CSV is safe', () => {
  const v1 = { ...base(), v: 1, nextNo: 1002, sales: [{ id: 'a', no: 1001, at: 1.8e12, staff: 'A', customer: '', lines: [], pays: [], total: 5, change: 0 }], shifts: [{ id: 'b', openedAt: 1, by: 'A', float: 0, outs: [] }], log: [{ at: 1, who: 'A', what: 'x' }] }
  const up = c.checkBackup(JSON.parse(JSON.stringify(v1))); assert.equal(up.v, 3); assert.deepEqual(up.orders, []); assert.equal(up.sales[0].no, '1001'); assert.equal(c.nextSeq(up), 1002); assert.equal(up.shifts[0].till, 1)
  assert.throws(() => c.checkBackup({ v: 1 })); const bad = JSON.parse(JSON.stringify(base())); bad.products[0].img = 'https://evil.example/x'; assert.throws(() => c.checkBackup(bad))
  let s = base(); s.staff[0].name = '=HYPERLINK("x")'; s = sell(s, [[s.products[0].id, 1]], [{ m: 'Cash', a: 1500 }]); assert.match(c.salesCsv(s), /"'=HYPERLINK/)
})

test('a subscription warns, waits a few days, then stops the till', () => {
  const D = 864e5, p = { until: 100 * D, lock: 103 * D, renew: false }
  assert.deepEqual([90, 96, 100, 102.9, 103].map((d) => c.planState(p, d * D)), ['ok', 'soon', 'late', 'late', 'off'])
  assert.equal(c.planState({ ...p, renew: true }, 99 * D), 'ok'); assert.equal(c.planState(null), 'ok'); assert.equal(c.planState(undefined), 'ok')
})

test('nothing can be sold that the shop does not have', () => {
  const s = base(), g = P(s, 'Ginger'), m = P(s, 'Mango'); g.stock = 1.5; m.stock = 3
  const sell = (cart) => { const t = c.totals(s, cart, {}).total; return c.makeSale(s, { cart, pays: [{ m: 'Cash', a: t }] }) }
  assert.throws(() => sell([[g.id, 2]]), /Only 1.5 kg of Ginger left/); assert.equal(sell([[g.id, 1.5]]).lines[0].qty, 1.5)
  assert.throws(() => sell([[m.id, 4]]), /Only 3 of Mango left/); m.stock = -1; assert.throws(() => sell([[m.id, 1]]), /Mango is finished/); assert.equal(c.canSell(m), 0)
  assert.throws(() => c.priceOrder(s.products, [{ pid: g.id, qty: 2 }]), /does not have that much Ginger/); assert.equal(c.priceOrder(s.products, [{ pid: g.id, qty: 1.5 }]).lines.length, 1)
})

const change = (s, o, by) => { const x = s.sales.find((y) => y.id === (o.id ?? s.sales[0].id)); return run(s, 'editSale', c.makeEdit(s, x, { items: x.lines, pays: x.pays, disc: x.disc, customerId: x.customerId, ...o }), by) }
test('the owner changes a receipt and stock, drawer, reports and history follow', () => {
  let s = run(base(), 'shiftOpen', { float: 1000 }); const m = P(s, 'Mango').id, g = P(s, 'Ginger').id
  s = sell(s, [[m, 5]], [{ m: 'Cash', a: 3000 }])
  s = change(s, { items: [{ pid: m, qty: 3, price: 500 }, { pid: g, qty: 1, price: 3000 }], pays: [{ m: 'Cash', a: 2500 }, { m: 'Transfer', a: 2000 }], why: 'Wrong count' })
  const x = s.sales[0]
  assert.equal(x.total, 4500); assert.equal(x.change, 0); assert.equal(x.no, '1001'); assert.equal(P(s, 'Mango').stock, 55); assert.equal(P(s, 'Ginger').stock, 2)
  assert.equal(c.drawer(s, c.openShift(s)).expected, 3500); assert.equal(c.daily(s).total, 4500); assert.equal(c.daily(s).mix.Transfer, 2000)
  assert.equal(x.edits.length, 1); assert.equal(x.edits[0].before.total, 2500); assert.match(s.log[0].what, /1001: ₦2,500 to ₦4,500. Wrong count/)
  s = run(s, 'refund', { id: x.id }); assert.equal(P(s, 'Mango').stock, 58); assert.equal(P(s, 'Ginger').stock, 3); assert.equal(c.drawer(s, c.openShift(s)).expected, 1000)
  assert.throws(() => change(s, {}), /refunded/)
})
test('only an owner changes receipts, and never from an old copy', () => {
  let s = withStaff(withStaff(base(), 'cash', 'Cashier'), 'boss', 'Manager'); s = sell(s, [[P(s, 'Mango').id, 2]], [{ m: 'Cash', a: 1000 }])
  for (const by of ['cash', 'boss']) { assert.throws(() => change(s, {}, { by }), /cannot/); assert.throws(() => change(s, {}, { by, ok: own(s) }), /cannot/) }
  const stale = c.makeEdit(s, s.sales[0], { items: s.sales[0].lines, pays: [{ m: 'Card', a: 1000 }] }); s = change(s, { pays: [{ m: 'Transfer', a: 1000 }] })
  assert.throws(() => run(s, 'editSale', stale), /another device/)
  const ok = c.makeEdit(s, s.sales[0], { items: s.sales[0].lines, pays: s.sales[0].pays })
  for (const bad of [{ total: 1 }, { pays: [] }, { lines: [] }, { lines: [...ok.lines, ...ok.lines], sub: 2000, total: 2000 }, { why: 5 }]) assert.throws(() => run(s, 'editSale', { ...ok, ...bad }), JSON.stringify(bad))
  assert.throws(() => change(s, { items: [{ pid: P(s, 'Mango').id, qty: 999, price: 500 }], pays: [{ m: 'Cash', a: 999 * 500 }] }), /Only 56 of Mango left/)
})
test('changing a receipt moves what a customer owes', () => {
  let s = base(); const k = s.customers[0].id, w = P(s, 'Watermelon').id
  s = run(s, 'customer', { id: 'k2', name: 'Bala', phone: '', limit: 9000 }); const owe = (id) => s.customers.find((x) => x.id === id).owe
  s = sell(s, [[w, 2]], [{ m: 'Credit', a: 5000 }], { customerId: k })
  s = change(s, { customerId: 'k2' }); assert.equal(owe(k), 0); assert.equal(owe('k2'), 5000)
  s = change(s, { pays: [{ m: 'Cash', a: 2000 }, { m: 'Credit', a: 3000 }] }); assert.equal(owe('k2'), 3000)
  s = run(s, 'repay', { customerId: 'k2', a: 1000, m: 'Cash' }); assert.throws(() => change(s, { pays: [{ m: 'Cash', a: 5000 }] }), /already paid back/)
  s = change(s, { why: 'name only' }); assert.equal(owe('k2'), 2000)
  assert.throws(() => change(s, { customerId: null }), /Choose the customer/); assert.throws(() => change(s, { items: [{ pid: w, qty: 2, price: 9000 }], pays: [{ m: 'Credit', a: 18000 }] }), /at most/)
})
test('a wrongly typed payment found after cash-up stops showing as missing cash', () => {
  let s = run(base(), 'shiftOpen', { float: 0 }); s = sell(s, [[P(s, 'Mango').id, 2]], [{ m: 'Cash', a: 1000 }]); s = run(s, 'shiftClose', { counted: 0 })
  assert.equal(s.shifts[0].expected, 1000); s = change(s, { pays: [{ m: 'Transfer', a: 1000 }] }); assert.equal(s.shifts[0].expected, 0); assert.equal(s.shifts[0].counted, 0)
})
test('one bill, several ways to pay', () => {
  const r = c.splitPays({ Cash: '2000', Transfer: '1700' }, 3700); assert.deepEqual(r.pays, [{ m: 'Cash', a: 2000 }, { m: 'Transfer', a: 1700 }]); assert.ok(r.ok)
  assert.equal(c.splitPays({ Cash: '500' }, 3700).left, 3200); assert.equal(c.splitPays({ Cash: '3000', Transfer: '1700' }, 3700).change, 1000)
  const over = c.splitPays({ Transfer: '4000', Cash: '500' }, 3700); assert.ok(!over.ok); assert.equal(over.over, 300); assert.equal(over.change, 0)
})
test('the worth of the shop', () => {
  const s = base(); s.products = [{ price: 500, cost: 300, stock: 4 }, { price: 1000, cost: 0, stock: 1.5 }, { price: 900, cost: 800, stock: -2 }]
  assert.deepEqual(c.stockValue(s), { sell: 3500, cost: 1200, noCost: 1 })
})
