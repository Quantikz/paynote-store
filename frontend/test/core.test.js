import test from 'node:test'
import assert from 'node:assert/strict'
import * as c from '../src/core.js'

const base = () => {
  const s = c.newState({ shopName: 'Test', kind: 'Supermarket', owner: { name: 'Ada', hash: 'h', salt: 's' }, sample: true })
  s.shop.memberPct = 0
  return s
}
const id = (s, n) => s.products.find((p) => p.name === n).id
const stock = (s, n) => s.products.find((p) => p.name === n).stock

test('totals, kilo lines and VAT inside the price', () => {
  const s = base()
  s.products.find((p) => p.name === 'Orange').vat = true
  const t = c.totals(s, [[id(s, 'Tomatoes'), 1.5], [id(s, 'Orange'), 10]])
  assert.equal(t.total, 2700 + 2000)
  assert.equal(t.vat, Math.round((2000 * 7.5) / 107.5))
})
test('member and manual discount never go below zero', () => {
  const s = base(); s.shop.memberPct = 5
  const cart = [[id(s, 'Mango'), 2]]
  assert.equal(c.totals(s, cart, { customerId: 'x' }).total, 950)
  assert.equal(c.totals(s, cart, { discount: 99999 }).total, 0)
})
test('only cash can give change', () => {
  assert.deepEqual(c.addPay([], 'Card', 5000, 1000), [{ m: 'Card', a: 1000 }])
  assert.deepEqual(c.addPay([], 'Cash', 5000, 1000), [{ m: 'Cash', a: 5000 }])
  assert.deepEqual(c.addPay([{ m: 'Cash', a: 1000 }], 'Cash', 5, 1000).length, 1)
})
test('split sale moves stock, drawer and report together, and refund reverses it', () => {
  let s = c.startShift(base(), 10000, 'Ada')
  const cart = [[id(s, 'Tomatoes'), 1.5], [id(s, 'Mango'), 2]] // 2700 + 1000
  let pays = c.addPay([], 'Transfer', 1700, 3700); pays = c.addPay(pays, 'Cash', 5000, 3700)
  const r = c.completeSale(s, { cart, pays, staff: 'Ada' }); s = r.state
  assert.equal(r.sale.change, 3000)
  assert.equal(stock(s, 'Tomatoes'), 24.5)
  assert.equal(c.drawer(s, c.openShift(s)).expected, 12000)
  const d = c.daily(s)
  assert.equal(d.total, 3700); assert.equal(d.mix.Cash + d.mix.Transfer, 3700)
  assert.equal(d.profit, 3700 - Math.round(1350 * 1.5) - 680)
  s = c.refundSale(s, r.sale.id, 'Ada')
  assert.equal(stock(s, 'Tomatoes'), 26); assert.equal(c.drawer(s, c.openShift(s)).expected, 10000); assert.equal(c.daily(s).total, 0)
  assert.throws(() => c.refundSale(s, r.sale.id, 'Ada'))
})
test('credit needs a customer, respects the limit, and refunds correctly after repayment', () => {
  let s = c.startShift(base(), 0, 'Ada')
  const cart = [[id(s, 'Watermelon'), 2]], pays = [{ m: 'Credit', a: 5000 }], cust = s.customers[0].id
  assert.throws(() => c.completeSale(s, { cart, pays, staff: 'Ada' }), /customer/)
  s.customers[0].limit = 4000
  assert.throws(() => c.completeSale(s, { cart, pays, customerId: cust, staff: 'Ada' }), /limit/)
  s.customers[0].limit = 9000
  const r = c.completeSale(s, { cart, pays, customerId: cust, staff: 'Ada' }); s = r.state
  assert.equal(s.customers[0].owe, 5000)
  s = c.repay(s, cust, 2000, 'Cash', 'Ada')
  assert.equal(c.drawer(s, c.openShift(s)).expected, 2000)
  s = c.refundSale(s, r.sale.id, 'Ada')
  assert.equal(s.customers[0].owe, 0); assert.equal(c.drawer(s, c.openShift(s)).expected, 0)
})
test('cannot finish an unpaid or empty sale', () => {
  const s = base()
  assert.throws(() => c.completeSale(s, { cart: [], pays: [], staff: 'A' }))
  assert.throws(() => c.completeSale(s, { cart: [[id(s, 'Mango'), 1]], pays: [{ m: 'Cash', a: 100 }], staff: 'A' }))
})
test('receiving stock updates quantity and cost; cash-up records the difference', () => {
  let s = c.startShift(base(), 5000, 'Ada')
  s = c.receive(s, { supplier: 'Farm', lines: [{ pid: id(s, 'Ginger'), qty: 10, cost: 2800, expiry: '' }] }, 'Ada')
  assert.equal(stock(s, 'Ginger'), 13); assert.equal(s.deliveries[0].value, 28000)
  s = c.payOut(s, 1000, 'Diesel', 'Ada')
  s = c.closeShift(s, 3900, 'Ada')
  assert.equal(s.shifts[0].counted - s.shifts[0].expected, -100); assert.equal(c.openShift(s), undefined)
})
test('permissions, duplicate barcodes, backups and CSV safety', () => {
  assert.equal(c.can('Cashier', 'refund'), 'ask'); assert.equal(c.can('Stock keeper', 'sell'), 'no'); assert.equal(c.can('x', 'y'), 'no')
  let s = base(); s.products[0].barcode = '123'
  assert.throws(() => c.saveProduct(s, { ...s.products[1], barcode: '123' }, 'A'), /barcode/)
  assert.ok(c.checkBackup(JSON.parse(JSON.stringify(s))))
  assert.throws(() => c.checkBackup({ v: 1 }))
  const bad = JSON.parse(JSON.stringify(s)); bad.products[0].img = 'https://evil.example/x'
  assert.throws(() => c.checkBackup(bad))
  s = c.completeSale(s, { cart: [[s.products[0].id, 1]], pays: [{ m: 'Cash', a: 1500 }], staff: '=HYPERLINK("x")' }).state
  assert.match(c.salesCsv(s), /"'=HYPERLINK/)
})
