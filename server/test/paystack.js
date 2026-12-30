// A stand-in for Paystack with only the calls Paynote makes. "next" decides what a saved card does.
import { createServer } from 'node:http'
export async function fakePaystack(port = 0, origin = '') {
  const pays = new Map(), log = []; const f = { pays, log, next: 'success', down: false, lose: false }
  const card = { authorization_code: 'AUTH_test1', last4: '4081', brand: 'visa', reusable: true, channel: 'card' }
  f.done = (ref, channel = 'card', change = {}) => pays.set(ref, { ...pays.get(ref), status: 'success', authorization: channel === 'card' ? card : { authorization_code: 'AUTH_x', reusable: false, channel }, ...change })
  const srv = createServer((q, r) => {
    let b = ''; q.on('data', (x) => (b += x)).on('end', () => {
      const send = (code, data, message = 'ok') => r.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status: code < 300, message, data }))
      if (f.down) return r.writeHead(502).end('bad gateway')
      const at = q.url.split('?')[0]
      if (at.startsWith('/checkout/')) { const ref = at.split('/')[2], p = pays.get(ref); f.done(ref); return r.writeHead(302, { Location: `${p.back}?trxref=${ref}&reference=${ref}` }).end() }
      if (q.headers.authorization !== 'Bearer sk_test_abc') return send(401, null, 'Invalid key')
      const d = b ? JSON.parse(b) : null; log.push({ at, d })
      if (at === '/transaction/initialize') { pays.set(d.reference, { reference: d.reference, status: 'abandoned', amount: d.amount, currency: d.currency, customer: { email: d.email }, back: d.callback_url }); return send(200, { authorization_url: `${origin || `http://127.0.0.1:${srv.address().port}`}/checkout/${d.reference}`, reference: d.reference }) }
      if (at === '/transaction/charge_authorization') {
        if (pays.has(d.reference)) return send(400, null, 'Duplicate Transaction Reference')
        if (d.authorization_code !== card.authorization_code) return send(400, null, 'Email does not match Authorization code')
        pays.set(d.reference, { reference: d.reference, status: f.next, amount: d.amount, currency: d.currency, customer: { email: d.email }, authorization: card })
        if (f.lose) { q.socket.destroy(); return }
        return send(200, { status: f.next, reference: d.reference })
      }
      const ref = /^\/transaction\/verify\/(.+)$/.exec(at)?.[1]
      return pays.has(ref) ? send(200, pays.get(ref)) : send(400, null, 'Transaction reference not found.')
    })
  })
  await new Promise((ok) => srv.listen(port, '127.0.0.1', ok))
  f.url = `http://127.0.0.1:${srv.address().port}`; f.close = () => new Promise((ok) => srv.close(ok))
  return f
}
