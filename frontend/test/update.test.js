import test from 'node:test'
import assert from 'node:assert/strict'
globalThis.__BUILT__ = '2026-12-30T09:00:00Z'
const { calm } = await import('../src/update.js')
const at = { sheet: false, typed: false, idle: 60000, locked: false, till: true, basket: false, hidden: false }
test('an update never interrupts work', () => {
  assert.equal(calm(at), false, 'someone is looking at the till')
  assert.equal(calm({ ...at, hidden: true, basket: true }), false, 'a sale is open')
  assert.equal(calm({ ...at, hidden: true, sheet: true }), false, 'a payment is open while they check their bank app')
  assert.equal(calm({ ...at, hidden: true, till: false }), false, 'a cash count or a form may be half done')
  assert.equal(calm({ ...at, locked: true, idle: 500 }), false, 'a PIN is being typed')
  assert.equal(calm({ ...at, locked: true, typed: true }), false, 'a sign-up form is half filled')
})
test('an update goes in while the app is resting', () => {
  assert.equal(calm({ ...at, locked: true, till: false }), true)
  assert.equal(calm({ ...at, hidden: true }), true)
})
