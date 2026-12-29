import test from 'node:test'
import assert from 'node:assert/strict'
Object.assign(globalThis, { matchMedia: () => ({ matches: false }), addEventListener: () => {} })
const { deviceOf } = await import('../src/install.js')
const K = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0', W = 'AppleWebKit/605.1.15 (KHTML, like Gecko)'
test('each device is recognised', () => {
  const mac = `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${W} Version/26.0 Safari/605.1.15`
  assert.equal(deviceOf(`Mozilla/5.0 (Linux; Android 10; K) ${K} Mobile Safari/537.36`).kind, 'android')
  assert.equal(deviceOf(`Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) ${W} Version/26.0 Mobile/15E148 Safari/604.1`).kind, 'ios')
  assert.equal(deviceOf(mac, 5).kind, 'ios') // an iPad calls itself a Mac
  assert.deepEqual([deviceOf(mac).kind, deviceOf(mac).macSafari], ['computer', true])
  assert.equal(deviceOf(`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${K} Safari/537.36`).macSafari, false)
  assert.equal(deviceOf(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${K} Safari/537.36`).kind, 'computer')
  assert.ok(deviceOf(`Mozilla/5.0 (Linux; Android 14; SM-A15; wv) ${K} Mobile Safari/537.36 Instagram 300`).inside)
})
