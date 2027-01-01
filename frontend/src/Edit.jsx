import { useState } from 'react'
import * as c from './core.js'
import { act } from './store.js'
import { Field, Photo, Sheet, SplitPay, Stepper } from './ui.jsx'
import { PickCustomer } from './Till.jsx'

const typed = (pays) => { const o = {}; for (const p of pays) o[p.m] = String(c.whole(o[p.m]) + p.a); return o }

// The owner corrects a finished receipt: goods, prices, discount, customer and how it was paid.
export function EditReceipt({ s, me, say, sale, onClose }) {
  const [items, setItems] = useState(() => sale.lines.map((l) => ({ pid: l.pid, name: l.name, unit: l.unit, vat: l.vat, qty: l.qty, price: l.price, text: String(l.qty) })))
  const [disc, setDisc] = useState(sale.disc || ''), [who, setWho] = useState(sale.customerId), [why, setWhy] = useState(''), [q, setQ] = useState('')
  const [pays, setPays] = useState(null), [pick, setPick] = useState(false), [busy, setBusy] = useState(false)
  const set = (pid, o) => setItems((x) => x.map((i) => (i.pid === pid ? { ...i, ...o } : i)))
  const qty = (i, v) => { const n = Math.max(0, Math.round(v * 1000) / 1000); set(i.pid, { qty: n, text: String(n) }) }
  const good = items.filter((i) => i.qty > 0), t = c.editTotals(s, good.map((i) => ({ ...i, sum: c.lineTotal(i.price, i.qty) })), disc)
  // Until someone types an amount, a receipt paid one way simply follows the new total.
  const used = [...new Set(sale.pays.map((p) => p.m))]
  const amounts = pays ?? (t.total === sale.total ? typed(sale.pays) : used.length < 2 ? { [used[0] ?? 'Cash']: String(t.total) } : typed(sale.pays))
  const mix = c.splitPays(amounts, t.total), customer = s.customers.find((x) => x.id === who), w = q.trim().toLowerCase()
  const more = w ? s.products.filter((p) => !items.some((i) => i.pid === p.id) && (p.name.toLowerCase().includes(w) || p.barcode === w)).slice(0, 8) : []
  async function save(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      await act('editSale', (x) => c.makeEdit(x, sale, { items: good.map(({ pid, qty, price }) => ({ pid, qty, price })), pays: mix.pays, disc: c.whole(disc), customerId: who, why: why.trim() }), { by: me.id })
      say('Receipt saved'); onClose()
    } catch (err) { say(err.message); setBusy(false) }
  }
  return <Sheet title={`Edit receipt ${sale.no}`} onClose={onClose} wide><form onSubmit={save} className="change">
    <section><h3>Goods</h3>
      {items.map((i) => { const p = s.products.find((x) => x.id === i.pid), by = i.unit === 'kg' ? 0.5 : 1
        return <div className={'fix' + (i.qty ? '' : ' gone')} key={i.pid}><Photo p={p ?? { name: i.name, tint: c.tintFor(i.name) }} /><span className="g"><b>{i.name}</b><small>{i.qty ? c.naira(c.lineTotal(i.price, i.qty)) : 'Will be removed'}</small></span>
          <Stepper name={i.name} value={<input className="qty" aria-label={`How many ${i.name}`} inputMode="decimal" value={i.text} onChange={(e) => set(i.pid, { text: e.target.value, qty: c.qtyOf(e.target.value) })} onBlur={() => set(i.pid, { text: String(i.qty) })} />} onDec={() => qty(i, i.qty - by)} onInc={() => qty(i, i.qty + by)} />
          <label className="price"><span>Price (₦)</span><input inputMode="numeric" aria-label={`Price of ${i.name}`} value={i.price || ''} onChange={(e) => set(i.pid, { price: c.whole(e.target.value) })} /></label></div> })}
      <Field label="Add another product" id="xadd" placeholder="Type its name" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
      {w && <div className="chips">{more.map((p) => <button type="button" key={p.id} className="chip" onClick={() => { setItems([...items, { pid: p.id, name: p.name, unit: p.unit, vat: !!p.vat, qty: 1, price: p.price, text: '1' }]); setQ('') }}><Photo p={p} size={36} />{p.name}</button>)}{!more.length && <p>No other product has that name.</p>}</div>}
      <div className="two"><Field label="Discount (₦)" id="xdisc" inputMode="numeric" placeholder="0" value={disc} onChange={(e) => setDisc(e.target.value.replace(/\D/g, ''))} />
        <Field label="Customer"><button type="button" className="btn grey full" onClick={() => (customer ? setWho(null) : setPick(true))}>{customer ? `${customer.name} ✕` : 'Choose'}</button></Field></div></section>
    <section><h3>How they paid</h3><SplitPay total={t.total} amounts={amounts} onChange={setPays} later={!!customer} />
      <Field label="Why are you editing it?" id="xwhy" placeholder="Wrong price, wrong quantity" maxLength={120} value={why} onChange={(e) => setWhy(e.target.value)} />
      <p className="kv"><span>It was</span><b>{c.naira(sale.total)}</b></p><p className="kv sum"><span>New total</span><b>{c.naira(t.total)}</b></p>
      <button className="btn full tall" disabled={busy || !good.length || !mix.ok}>{!good.length ? 'Add at least one product' : mix.ok ? 'Save changes' : 'Make the payment match the total'}</button></section>
  </form>{pick && <PickCustomer {...{ s, me, say }} onClose={() => setPick(false)} onPick={(id) => { setWho(id); setPick(false) }} />}</Sheet>
}
