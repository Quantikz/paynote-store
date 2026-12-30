import { useEffect, useState } from 'react'
import * as c from './core.js'
import { act, api, forget, getMeta, goOnline, hashPin, hasServer, logOut, newSalt, replaceShop, sendReset, sync, useStore } from './store.js'
import { download, Field, Icon, I, Photo, Row, Scanner, Sheet, shrink, Stepper, Tabs, Tank, Vial } from './ui.jsx'
import { Receipt } from './Receipt.jsx'
import { Qr } from './Qr.jsx'

const Head = ({ title, sub, back, children }) => <header className="head">{back && <a className="back" href="#more" aria-label="Back to More"><Icon d={I.back} s={24} /></a>}<div className="g"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children}</header>
const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const plural = (n, one, some = one + 's') => `${n} ${n === 1 ? one : some}`
const names = (l) => l.slice(0, 2).map((x) => x.name).join(' and ') + (l.length > 2 ? ` and ${l.length - 2} more` : '')
const days = (x) => Math.max(1, Math.floor((Date.now() - x.dueAt) / 864e5))
const isLate = (x) => x.owe > 0 && x.dueAt < Date.now()
const useWide = () => { const q = '(min-width:1101px)', [w, set] = useState(matchMedia(q).matches); useEffect(() => { const m = matchMedia(q), f = () => set(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, []); return w }
const waFor = (s, l) => `https://wa.me/?text=${encodeURIComponent(`Order for ${s.shop.name}\n` + l.map((p) => `${p.name}: ${Math.max(1, Math.ceil(p.full - p.stock))} ${p.unit}`).join('\n'))}`
const Plus = ({ label, onClick }) => <button className="round ink" aria-label={label} onClick={onClick}><Icon d={I.plus} s={24} /></button>
const Find = ({ id, label, q, setQ }) => <label className="search"><Icon d={I.search} /><input id={id} aria-label={label} placeholder={label} value={q} onChange={(e) => setQ(e.target.value)} /></label>

export function Today({ s, me, go }) {
  const { meta } = useStore()
  const [back, setBack] = useState(0)
  const at = new Date(); at.setHours(12, 0, 0, 0); at.setDate(at.getDate() - back)
  const d = c.daily(s, at), day = at.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const low = s.products.filter(c.isLow), soon = s.products.filter((p) => p.stock > 0 && c.expiresSoon(p)), late = s.customers.filter(isLate), orders = s.orders.filter((o) => o.status === 'new')
  const top = Math.max(...d.hours), first = d.hours.findIndex(Boolean), last = 23 - [...d.hours].reverse().findIndex(Boolean), peak = d.hours.indexOf(top)
  const hour = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`
  if (c.can(me.role, 'reports') !== 'yes') return <><Head title="Today" /><section className="card"><h2>Sales figures are for managers and the owner</h2><p>Use the menu for the parts you can open.</p></section></>
  const share = s.shop.target ? d.total / s.shop.target : 0
  const needs = [
    orders.length && [plural(orders.length, 'order') + ' to pack', names(orders), ''],
    low.length && [`${plural(low.length, 'product')} ${low.length === 1 ? 'is' : 'are'} low`, names(low), 'stock'],
    soon.length && [`${plural(soon.length, 'product')} expiring soon`, names(soon), 'stock'],
    late.length === 1 && [`${late[0].name} is ${plural(days(late[0]), 'day')} late`, `Owes ${c.naira(late[0].owe)}`, 'customers'],
    late.length > 1 && [`${late.length} customers are late to pay`, names(late), 'customers'],
    me.role === 'Owner' && meta?.confirmed === false && !meta.removed && ['Confirm your email', 'So you can reset a forgotten password', 'account'],
    me.role === 'Owner' && !meta && ['Create your account', 'So this shop is safe if the device is lost', 'account'],
  ].filter(Boolean)
  return <>
    <Head title={back ? 'That day' : 'Today'} sub={day}><button className="round white" aria-label="Previous day" onClick={() => setBack(back + 1)}><Icon d={I.back} s={24} /></button>{back > 0 && <button className="round white" aria-label="Next day" onClick={() => setBack(back - 1)}><Icon d={I.next} s={24} /></button>}</Head>
    <div className="duo"><Tank level={s.shop.target ? share : d.total ? 0.6 : 0} label="Sales" value={c.naira(d.total)} note={s.shop.target ? `${Math.round(share * 100)}% of your ${c.naira(s.shop.target)} target` : d.count ? null : 'No sales yet'} />
      <section className="card rows"><h2>Needs you</h2>{needs.map(([a, b, to]) => <Row key={a} label={a} note={b} go={() => go(to)} />)}{!needs.length && <p className="calm">Nothing right now. All good.</p>}</section></div>
    <div className="duo">{d.count > 0 && <section className="card"><h2>{hour(peak)} was the busiest hour</h2><div className="bars" role="img" aria-label={`Sales by hour, highest at ${hour(peak)}`}>{d.hours.slice(first, last + 1).map((v, i) => { const h = first + i; return <div key={h} title={c.naira(v)}><i style={{ height: Math.max(v ? 14 : 4, (v / top) * 160), background: v === top ? 'var(--yellow)' : '#dfe5e2' }} /><small>{last - first < 8 ? hour(h) : h % 12 || 12}</small></div> })}</div></section>}
      <section className="card rows plain-rows"><Row label="Sales made" value={d.count} />{d.count > 0 && <Row label="Average sale" value={c.naira(d.total / d.count)} />}<Row label="Profit" value={c.naira(d.profit)} />{d.vat > 0 && <Row label="VAT collected" value={c.naira(d.vat)} />}{c.METHODS.filter((m) => d.mix[m] > 0).map((m) => <Row key={m} label={m === 'Credit' ? 'Sold on credit' : `Paid by ${m.toLowerCase()}`} value={c.naira(d.mix[m])} />)}</section></div>
    {d.count > 0 && <section className="card rows"><h2>Best sellers</h2>{d.best.map((b) => { const p = s.products.find((x) => x.id === b.pid); return <div className="r" key={b.pid}><Photo p={p ?? { name: b.name, tint: c.tintFor(b.name) }} size={46} /><span className="g"><b>{b.name}</b><small>{b.qty}{b.unit === 'kg' ? ' kg' : ''} sold</small></span><span className="v">{c.naira(b.sum)}</span></div> })}</section>}
  </>
}

export function More({ s, me, go, lock }) {
  const { meta } = useStore(), may = (a) => c.can(me.role, a) === 'yes', boss = may('staff')
  return <>
    <header className="head"><span className="me big" aria-hidden="true">{me.name[0].toUpperCase()}</span><div className="g"><h1>{me.name}</h1><p>{me.role}</p></div><button className="round white" aria-label="Lock the till" onClick={lock}><Icon d={I.lock} s={24} /></button></header>
    <section className="card rows">{may('cashup') && <Row icon={I.cash} label="Cash-up" note="Count the drawer and close the till" go={() => go('cashup')} />}{may('sell') && <Row icon={I.receipt} label="Sales" note="Reprint or refund a sale" go={() => go('sales')} />}{may('receive') && <Row icon={I.truck} label="Deliveries" note="Add new stock from a supplier" go={() => go('deliveries')} />}</section>
    {boss && <section className="card rows"><Row icon={I.people} label="Staff" note={plural(s.staff.filter((x) => x.active).length, 'person', 'people')} go={() => go('staff')} /><Row icon={I.link} label="Customer link" note="Customers fill a basket at home" go={() => go('link')} /><Row icon={I.cog} label="Settings" note="Shop details, money and receipts" go={() => go('settings')} /></section>}
    {boss && (meta ? <p className="aside">Everything is saved to {meta.email}</p> : <button className="btn full tall" onClick={() => go('account')}>Create your account</button>)}
  </>
}

export function Sales({ s, say, approve, me }) {
  const [q, setQ] = useState(''), [n, setN] = useState(40), [open, setOpen] = useState(null)
  const w = q.trim().toLowerCase()
  const list = s.sales.filter((x) => !w || String(x.no).includes(w) || x.customer.toLowerCase().includes(w) || x.staff.toLowerCase().includes(w))
  const x = s.sales.find((y) => y.id === open)
  return <>
    <Head back title="Sales">{c.can(me.role, 'reports') === 'yes' && s.sales.length > 0 && <button className="btn white" onClick={() => download(`paynote-sales-${new Date().toLocaleDateString('en-CA')}.csv`, c.salesCsv(s), 'text/csv')}>Download for Excel</button>}</Head>
    <Find id="sfind" label="Sale number, customer or staff" q={q} setQ={setQ} />
    <section className="card list">{!list.length && <div className="blank"><h2>No sales here yet</h2><p>Finished sales show up on this page.</p></div>}
      {list.slice(0, n).map((y) => <button className="pick" key={y.id} onClick={() => setOpen(y.id)}><span className="g"><b>Sale {y.no}{y.refundedAt ? ', refunded' : ''}</b><small>{when(y.at)}, {y.staff}{y.customer && `, ${y.customer}`}</small></span><b style={{ textDecoration: y.refundedAt ? 'line-through' : '' }}>{c.naira(y.total)}</b></button>)}</section>
    {list.length > n && <button className="btn white full" onClick={() => setN(n + 40)}>Show more</button>}
    {x && <Sheet title={`Sale ${x.no}`} onClose={() => setOpen(null)}><p>{when(x.at)}, served by {x.staff}{x.customer && ` for ${x.customer}`}</p>{x.lines.map((l) => <p className="kv" key={l.pid}><span>{l.name} × {l.qty}</span><b>{c.naira(l.sum)}</b></p>)}{x.disc > 0 && <p className="kv"><span>Discount</span><b>{c.naira(-x.disc)}</b></p>}<p className="kv sum"><span>Total</span><b>{c.naira(x.total)}</b></p>{x.pays.map((p, i) => <p className="kv" key={i}><span>{p.m}</span><b>{c.naira(p.a)}</b></p>)}
      <Receipt shop={s.shop} sale={x} customer={s.customers.find((y) => y.id === x.customerId)} />
      {x.refundedAt ? <p><b>Refunded by {x.refundedBy}, {when(x.refundedAt)}</b></p> : <button className="btn red full" onClick={() => approve('refund', `Refund sale ${x.no}, ${c.naira(x.total)}`, async (boss) => { try { await act('refund', { id: x.id }, { by: me.id, ok: boss.id === me.id ? null : boss.id }); say('Refunded. The goods are back in stock.') } catch (e) { say(e.message) } }, true)}>Refund this sale</button>}</Sheet>}
  </>
}

export function Stock({ s, me, say, go }) {
  const [tab, setTab] = useState('All'), [q, setQ] = useState(''), [edit, setEdit] = useState(null), [on, setOn] = useState(null), wide = useWide()
  const boss = c.can(me.role, 'products') === 'yes', w = q.trim().toLowerCase()
  const low = s.products.filter(c.isLow), soon = s.products.filter(c.expiresSoon)
  const list = s.products.filter((p) => (tab === 'All' || (tab === 'Low' && c.isLow(p)) || (tab === 'Expiring' && c.expiresSoon(p))) && (!w || p.name.toLowerCase().includes(w) || p.barcode === w))
  const left = (p) => (['kg', 'litre'].includes(p.unit) ? `${p.stock} ${p.unit}` : p.stock), pct = (p) => (p.price > 0 ? Math.round(((p.price - p.cost) / p.price) * 100) + '%' : '')
  const name = { All: 'All', Low: low.length ? `Low ${low.length}` : 'Low', Expiring: soon.length ? `Expiring ${soon.length}` : 'Expiring' }
  const p = wide && (s.products.find((x) => x.id === on) ?? low[0] ?? list[0])
  return <div className={wide ? 'split' : 'flow'}><div className="flow">
    <Head title="Stock">{wide && <Find id="pfind" label="Find a product" q={q} setQ={setQ} />}{boss && <Plus label="Add a product" onClick={() => setEdit({ id: '', name: '', price: 0, cost: 0, unit: 'each', cat: s.shop.cats[0] ?? '', barcode: '', stock: 0, full: 0, low: 5, vat: false, expiry: '', img: '', tint: '' })} />}</Head>
    {!wide && <Find id="pfind" label="Find a product" q={q} setQ={setQ} />}
    <Tabs items={Object.values(name)} value={name[tab]} onChange={(t) => setTab(Object.keys(name).find((k) => name[k] === t))} label="Show" />
    <section className="card list">{!list.length && <div className="blank"><h2>Nothing here</h2><p>{s.products.length ? 'Try another name or filter.' : 'Add your first product to start selling.'}</p></div>}
      {wide && list.length > 0 && <p className="cap"><span className="g">Product</span><span className="col">Price</span>{boss && <span className="col">Margin</span>}<span className="col">Left</span></p>}
      {list.map((x) => <button className={'pick' + (p?.id === x.id ? ' on' : '')} key={x.id} disabled={!boss && !wide} onClick={() => (wide ? setOn(x.id) : setEdit(x))}><Photo p={x} size={46} /><span className="g"><b>{x.name}</b><small>{wide ? (x.unit === 'each' ? 'each' : `a ${x.unit}`) : c.naira(x.price) + (x.unit === 'each' ? '' : ` a ${x.unit}`)}{x.expiry && c.expiresSoon(x) && <span className="warn">, expires {x.expiry.split('-').reverse().join('/')}</span>}</small></span>{wide && <span className="col">{c.naira(x.price)}</span>}{wide && boss && <span className="col">{pct(x)}</span>}<span className={'left' + (c.isLow(x) ? ' warn' : '')}>{left(x)}{c.isLow(x) && !['kg', 'litre'].includes(x.unit) ? ' left' : ''}<Vial level={x.stock / x.full} low={c.isLow(x)} /></span></button>)}</section>
    {!wide && low.length > 0 && <a className="btn white full" target="_blank" rel="noopener noreferrer" href={waFor(s, low)}>Order the {plural(low.length, 'low product')} on WhatsApp</a>}
    {!wide && c.can(me.role, 'receive') === 'yes' && s.products.length > 0 && <button className="btn full tall" onClick={() => go('deliveries')}>Receive a delivery</button>}</div>
    {p && <aside className="side detail" aria-label={p.name}><div className="stage"><Tank level={p.stock / p.full} color={c.isLow(p) ? 'var(--red)' : undefined} value="" />{p.img ? <img src={p.img} alt="" /> : <b className="letter">{p.name[0].toUpperCase()}</b>}</div><div className="flow g"><h2>{p.name}</h2><p>{c.isLow(p) ? <b className="warn">{p.stock > 0 ? `Only ${left(p)} left.` : 'None left.'}</b> : <b>{left(p)} left.</b>} {pace(s, p)}</p>
      <div className="plain-rows"><Row label="Price" value={c.naira(p.price)} />{boss && <Row label="Cost" value={c.naira(p.cost)} />}<Row label="Warn me at" value={`${p.low} left`} />{p.expiry && <Row label="Expires" value={p.expiry.split('-').reverse().join('/')} />}</div>
      <div className="foot"><a className="btn full tall" target="_blank" rel="noopener noreferrer" href={waFor(s, c.isLow(p) ? low : [p])}>{c.isLow(p) && low.length > 1 ? `Order the ${low.length} low products` : 'Order more'}</a>{boss && <button className="btn grey full" onClick={() => setEdit(p)}>Edit product</button>}</div></div></aside>}
    {edit && <Product {...{ s, me, say }} p={edit} onClose={() => setEdit(null)} />}
  </div>
}
// How fast it sells, from the last 14 days. Says nothing until there are a few days to go on.
function pace(s, p) {
  const from = Date.now() - 14 * 864e5, all = s.sales.filter((x) => x.at > from && !x.refundedAt), since = all.length ? Math.ceil((Date.now() - Math.min(...all.map((x) => x.at))) / 864e5) : 0
  const sold = all.reduce((a, x) => a + (x.lines.find((l) => l.pid === p.id)?.qty ?? 0), 0)
  if (since < 3 || !sold) return ''
  const n = sold / since
  return `You sell about ${n >= 1 ? Math.round(n) : Math.round(n * 10) / 10 || 0.1}${p.unit === 'kg' ? ' kg' : ''} a day.`
}

function Product({ s, me, say, p, onClose }) {
  const [f, setF] = useState({ ...p, price: p.price || '', cost: p.cost || '', stock: p.id ? p.stock : '' })
  const [scan, setScan] = useState(false), [sure, setSure] = useState(false)
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  async function save(e) {
    e.preventDefault()
    try {
      const v = { name: f.name.trim(), price: c.whole(f.price), cost: c.whole(f.cost), unit: f.unit, cat: f.cat, barcode: f.barcode.trim(), low: c.qtyOf(f.low), vat: f.vat, expiry: f.expiry, img: f.img, tint: f.tint || c.tintFor(f.name) }
      const changed = Object.fromEntries(Object.entries(v).filter(([k, x]) => !p.id || x !== p[k]))
      await act('product', { id: p.id || c.uid(), isNew: !p.id, set: changed, add: Math.round((c.qtyOf(f.stock) - (p.id ? p.stock : 0)) * 1000) / 1000 }, { by: me.id })
      say(p.id ? 'Saved' : `${f.name} added`); onClose()
    } catch (err) { say(err.message) }
  }
  return <Sheet title={p.id ? 'Edit product' : 'Add a product'} onClose={onClose}><form onSubmit={save}>
    <label className="upload"><Photo p={{ ...f, tint: f.tint || '#eef1ef' }} size={96} /><span>{f.img ? 'Change photo' : 'Add a photo'}</span><input type="file" accept="image/*" onChange={async (e) => { const file = e.target.files[0]; if (!file) return; try { const img = await shrink(file); setF((x) => ({ ...x, img })) } catch { say('That picture could not be opened. Try a JPG or PNG.') } }} /></label>
    <Field label="Name" id="n" value={f.name} onChange={set('name')} required maxLength={60} />
    <div className="two"><Field label="Selling price (₦)" id="pr" inputMode="numeric" value={f.price} onChange={set('price')} required /><Field label="Cost price (₦)" id="co" inputMode="numeric" value={f.cost} onChange={set('cost')} /></div>
    <div className="two"><Field label="Sold by"><select id="un" value={f.unit} onChange={set('unit')}>{['each', 'kg', 'pack', 'bunch', 'carton', 'litre'].map((u) => <option key={u}>{u}</option>)}</select></Field><Field label="Category"><select id="ca" value={f.cat} onChange={set('cat')}><option value="">None</option>{s.shop.cats.map((u) => <option key={u}>{u}</option>)}</select></Field></div>
    <div className="two"><Field label="In stock now" id="st" inputMode="decimal" value={f.stock} onChange={set('stock')} /><Field label="Warn me at" id="lo" inputMode="decimal" value={f.low} onChange={set('low')} /></div>
    <Field label="Barcode"><span className="join"><input id="bc" value={f.barcode} onChange={set('barcode')} inputMode="numeric" /><button type="button" className="btn grey" onClick={() => setScan(true)}>Scan</button></span></Field>
    <Field label="Expiry date" id="ex" type="date" value={f.expiry} onChange={set('expiry')} />
    <label className="switch"><span><b>Price includes VAT</b><small>Turn on for goods that carry VAT. Ask your accountant which ones do.</small></span><input type="checkbox" checked={f.vat} onChange={set('vat')} /></label>
    <button className="btn full tall">{p.id ? 'Save product' : 'Add product'}</button>
    {p.id && <button type="button" className="btn red full" onClick={async () => { if (!sure) return setSure(true); try { await act('removeProduct', { id: p.id }, { by: me.id }); say('Product removed'); onClose() } catch (e) { say(e.message) } }}>{sure ? 'Tap again to remove it for good' : 'Remove product'}</button>}
  </form>{scan && <Scanner onClose={() => setScan(false)} onCode={(v) => { setF((x) => ({ ...x, barcode: v })); setScan(false) }} />}</Sheet>
}

export function Deliveries({ s, me, say }) {
  const [sup, setSup] = useState(''), [lines, setLines] = useState([]), [q, setQ] = useState('')
  const w = q.trim().toLowerCase(), left = s.products.filter((p) => !lines.some((l) => l.pid === p.id) && (!w || p.name.toLowerCase().includes(w) || p.barcode === w))
  const set = (id, o) => setLines((x) => x.map((l) => (l.pid === id ? { ...l, ...o } : l)))
  const value = lines.reduce((a, l) => a + c.lineTotal(l.cost, l.qty), 0)
  const suppliers = [...new Set(s.deliveries.map((d) => d.supplier).filter(Boolean))]
  async function save() {
    try { await act('receive', { supplier: sup.trim().slice(0, 80), lines: lines.map((l) => ({ pid: l.pid, name: s.products.find((p) => p.id === l.pid)?.name ?? '', qty: l.qty, cost: l.cost, expiry: l.expiry })) }, { by: me.id }); say('Stock updated'); setLines([]); setSup('') } catch (e) { say(e.message) }
  }
  return <>
    <Head back title="Deliveries" sub="Count what came off the van and your stock goes up" />
    <div className="cols wide1"><section className="card"><Field label="Supplier" id="sup" list="sups" value={sup} onChange={(e) => setSup(e.target.value)} placeholder="Who brought it?" /><datalist id="sups">{suppliers.map((x) => <option key={x} value={x} />)}</datalist>
      {lines.map((l) => { const p = s.products.find((x) => x.id === l.pid); if (!p) return null; const pct = p.price ? Math.round(((p.price - l.cost) / p.price) * 100) : 0
        return <div className="came" key={l.pid}><div className="with"><Photo p={p} /><b className="g">{p.name}</b><Stepper name={p.name} value={l.qty} onDec={() => (l.qty <= c.step(p) ? setLines((x) => x.filter((y) => y.pid !== l.pid)) : set(l.pid, { qty: l.qty - c.step(p) }))} onInc={() => set(l.pid, { qty: l.qty + c.step(p) })} /></div>
          <div className="two three"><Field label="Quantity" id={'q' + l.pid} inputMode="decimal" value={l.qtyText ?? l.qty} onChange={(e) => set(l.pid, { qtyText: e.target.value, qty: c.qtyOf(e.target.value) })} onBlur={() => set(l.pid, { qtyText: undefined })} /><Field label={`Cost per ${p.unit} (₦)`} id={'c' + l.pid} inputMode="numeric" value={l.cost} onChange={(e) => set(l.pid, { cost: c.whole(e.target.value) })} /><Field label="Expiry" id={'e' + l.pid} type="date" value={l.expiry} onChange={(e) => set(l.pid, { expiry: e.target.value })} /></div>
          {l.cost > p.cost && p.cost > 0 && <p><b>{c.naira(l.cost - p.cost)} more than last time.</b> At {c.naira(p.price)} your margin is now {pct}%.</p>}</div> })}
      <label className="search in"><input id="dfind" aria-label="Find a product to add" placeholder="Find a product to add" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <div className="chips">{left.slice(0, 12).map((p) => <button key={p.id} className="chip" onClick={() => { setLines([...lines, { pid: p.id, qty: 1, cost: p.cost, expiry: '' }]); setQ('') }}><Photo p={p} size={36} />{p.name}</button>)}</div></section>
      <div><Tank level={lines.length ? 0.7 : 0} label="Delivery value" value={c.naira(value)} note={`${lines.length} product${lines.length === 1 ? '' : 's'}`} /><button className="btn full tall" disabled={!lines.length} onClick={save}>Add to stock</button>
        {s.deliveries.length > 0 && <section className="card"><h2>Past deliveries</h2>{s.deliveries.slice(0, 8).map((d) => <p className="kv" key={d.id}><span>{d.supplier || 'No supplier'}<small>{when(d.at)}, {d.lines.length} products</small></span><b>{c.naira(d.value)}</b></p>)}</section>}</div></div>
  </>
}

export function Customers({ s, me, say }) {
  const [id, setId] = useState(null), [edit, setEdit] = useState(null), [pay, setPay] = useState(false), [q, setQ] = useState(''), wide = useWide()
  const w = q.trim().toLowerCase(), list = s.customers.filter((x) => (x.name + x.phone).toLowerCase().includes(w)).sort((a, b) => b.owe - a.owe)
  const x = s.customers.find((y) => y.id === id) ?? (wide ? list[0] : null)
  const owed = s.customers.reduce((a, y) => a + y.owe, 0), debt = s.customers.filter((y) => y.owe > 0), late = debt.filter(isLate), room = s.customers.reduce((a, y) => a + Math.max(y.limit, y.owe), 0)
  const limitOk = c.can(me.role, 'reports') === 'yes'
  const due = (y) => (isLate(y) ? <span className="warn">{plural(days(y), 'day')} late</span> : y.owe ? `Due ${new Date(y.dueAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : y.spent ? `Spent ${c.naira(y.spent)} with you` : 'Nothing bought yet')
  const save = async (e) => {
    e.preventDefault(); if (!edit.name.trim()) return
    try { await act('customer', { id: edit.id ?? c.uid(), name: edit.name.trim(), phone: edit.phone.slice(0, 40), limit: c.whole(edit.limit) }, { by: me.id }) } catch (err) { return say(err.message) }
    say('Saved'); setEdit(null)
  }
  const one = x && <><div className="plain-rows"><Row label="Owes" value={c.naira(x.owe)} />{x.owe > 0 && <Row label="When" value={due(x)} />}<Row label="Credit limit" value={c.naira(x.limit)} /><Row label="Spent with you" value={c.naira(x.spent)} />{x.phone && <Row label="Phone" value={<a href={`tel:${x.phone}`}>{x.phone}</a>} />}</div>
    {s.repayments.some((r) => r.customerId === x.id) && <div><h3>Payments</h3>{s.repayments.filter((r) => r.customerId === x.id).slice(0, 6).map((r) => <p className="kv" key={r.id}><span>{r.m}<small>{when(r.at)}</small></span><b>{c.naira(r.a)}</b></p>)}</div>}
    <div className="foot">{x.owe > 0 && <button className="btn full tall" onClick={() => setPay(true)}>Record payment</button>}{x.owe > 0 && <a className="btn grey full" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${x.phone.replace(/\D/g, '').replace(/^0/, '234')}?text=${encodeURIComponent(`Hello ${x.name}, this is ${s.shop.name}. Your balance is ${c.naira(x.owe)}. Thank you.`)}`}>WhatsApp reminder</a>}<button className="btn grey full" onClick={() => setEdit(x)}>Edit</button></div></>
  return <div className={wide && x ? 'split' : 'flow'}><div className="flow">
    <Head title="Customers"><Plus label="Add a customer" onClick={() => setEdit({ name: '', phone: '', limit: '' })} /></Head>
    {!s.customers.length ? <section className="card"><div className="blank"><h2>No customers yet</h2><p>Add regulars to give them a discount or sell on credit.</p></div></section> : <>
      <Tank level={room ? owed / room : 0} label="Owed to you" value={c.naira(owed)} note={debt.length ? `${plural(debt.length, 'customer')}${late.length ? `, ${late.length} ${late.length === 1 ? 'is' : 'are'} late` : ''}` : 'Nobody owes you anything'} />
      <Find id="cufind" label="Find a customer" q={q} setQ={setQ} />
      <section className="card list">{!list.length && <div className="blank"><h2>Nobody by that name</h2></div>}{list.map((y) => <button key={y.id} className={'pick' + (wide && y.id === x?.id ? ' on' : '')} onClick={() => setId(y.id)}><span className="g"><b>{y.name}</b><small>{due(y)}</small></span><span className={y.owe ? 'v' : 'v off'}>{y.owe ? c.naira(y.owe) : 'Clear'}</span></button>)}</section></>}</div>
    {x && (wide ? <aside className="side detail" aria-label={x.name}><div className="flow g"><h2>{x.name}</h2>{one}</div></aside> : <Sheet title={x.name} onClose={() => setId(null)}>{one}</Sheet>)}
    {edit && <Sheet title={edit.id ? 'Edit customer' : 'Add a customer'} onClose={() => setEdit(null)}><form onSubmit={save}><Field label="Name" id="cn" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required maxLength={60} /><Field label="Phone, for receipts and reminders" id="cp" type="tel" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />{limitOk && <Field label="Credit limit (₦)" id="cl" inputMode="numeric" value={edit.limit} onChange={(e) => setEdit({ ...edit, limit: e.target.value })} hint="Leave at 0 if they always pay at once" />}<button className="btn full tall">Save customer</button></form></Sheet>}
    {pay && x && <Repay x={x} onClose={() => setPay(false)} onPay={async (a, m) => { try { await act('repay', { customerId: x.id, a: c.whole(a), m }, { by: me.id }); say('Payment recorded'); setPay(false) } catch (e) { say(e.message) } }} />}
  </div>
}
function Repay({ x, onClose, onPay }) {
  const [a, setA] = useState(String(x.owe)), [m, setM] = useState('Cash')
  return <Sheet title={`Payment from ${x.name}`} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); onPay(a, m) }}><Field label="Amount (₦)" id="ra" inputMode="numeric" value={a} onChange={(e) => setA(e.target.value)} /><Tabs dark items={['Cash', 'Transfer', 'Card']} value={m} onChange={setM} label="Paid by" /><button className="btn full tall">Record payment</button></form></Sheet>
}

const NOTES = [1000, 500, 200, 100, 50, 20, 10, 5]
export function CashUp({ s, me, say }) {
  const { meta } = useStore(), till = meta?.till ?? 1
  const shift = c.openShift(s, till), d = c.drawer(s, shift)
  const [n, setN] = useState({}), [fl, setFl] = useState(''), [out, setOut] = useState(null), [sure, setSure] = useState(false), [start, setStart] = useState(false)
  const count = NOTES.reduce((a, v) => a + v * (n[v] || 0), 0), diff = count - d.expected
  const past = s.shifts.filter((x) => x.closedAt)
  const open = async (e) => { e.preventDefault(); try { await act('shiftOpen', { float: c.whole(fl) }, { by: me.id }); say(shift ? 'Opening cash updated' : 'Till open'); setFl(''); setStart(false) } catch (err) { say(err.message) } }
  const close = async () => { if (diff && !sure) return setSure(true); try { await act('shiftClose', { counted: count }, { by: me.id }); setN({}); setSure(false); say('Till closed') } catch (err) { say(err.message) } }
  return <>
    <Head back title="Cash-up" sub={shift ? `Till ${till}, open since ${when(shift.openedAt)}` : `Till ${till} is closed`} />
    {!shift ? <section className="card"><h2>Open the till</h2><form onSubmit={open}><Field label="Cash in the drawer to start with (₦)" id="fl" inputMode="numeric" value={fl} onChange={(e) => setFl(e.target.value)} /><button className="btn full tall">Open till</button></form></section>
      : <div className="count"><Tank level={d.expected ? Math.min(1, count / d.expected) : count ? 1 : 0} label="Counted" value={c.naira(count)} note={!count ? `The drawer should hold ${c.naira(d.expected)}` : !diff ? 'Exactly right' : <><b>{c.naira(Math.abs(diff))} {diff < 0 ? 'short' : 'over'}.</b> It should hold {c.naira(d.expected)}.</>} />
        <section className="card rows notes-in"><p className="aside">Type how many of each note you have</p>{NOTES.map((v) => <label className="r" key={v}><b>{c.naira(v)}</b><input className="qty" aria-label={`How many ${v} naira`} inputMode="numeric" value={n[v] ?? ''} placeholder="0" onChange={(e) => { setSure(false); setN({ ...n, [v]: Number(e.target.value.replace(/\D/g, '')) || '' }) }} /><span className={n[v] ? 'v' : 'v off'}>{c.naira(v * (n[v] || 0))}</span></label>)}</section>
        <div className="flow rest"><button className="btn full tall" onClick={close}>{sure ? 'Tap again to close anyway' : 'Close till'}</button>
          <section className="card rows plain-rows"><Row label="Opening cash" value={c.naira(d.float)} onClick={() => { setFl(String(d.float || '')); setStart(true) }} />{[['Cash sales', d.sales], ['Customers paid back', d.repaid], ['Cash refunds', -d.refunds], ['Taken out', -d.outs]].filter((x, i) => !i || x[1]).map(([k, v]) => <Row key={k} label={k} value={c.naira(v)} />)}<Row label="Take cash out" onClick={() => setOut({ a: '', why: '' })} /></section></div></div>}
    {past.length > 0 && <section className="card"><h2>Past cash-ups</h2>{past.slice(0, 14).map((x) => { const g = x.counted - x.expected; return <p className="kv" key={x.id}><span>Till {x.till}, {x.closedBy}<small>{when(x.closedAt)}, counted {c.naira(x.counted)}</small></span><b className={g < 0 ? 'warn' : ''}>{g ? `${c.naira(Math.abs(g))} ${g < 0 ? 'short' : 'over'}` : 'Exact'}</b></p> })}</section>}
    {start && <Sheet title="Opening cash" onClose={() => setStart(false)}><form onSubmit={open}><Field label="Cash in the drawer at the start (₦)" id="fl2" inputMode="numeric" value={fl} onChange={(e) => setFl(e.target.value)} autoFocus /><button className="btn full tall">Save</button></form></Sheet>}
    {out && <Sheet title="Take cash out" onClose={() => setOut(null)}><form onSubmit={async (e) => { e.preventDefault(); try { await act('payOut', { a: c.whole(out.a), why: out.why.trim().slice(0, 200) }, { by: me.id }); say('Recorded'); setOut(null) } catch (err) { say(err.message) } }}><Field label="Amount (₦)" id="oa" inputMode="numeric" value={out.a} onChange={(e) => setOut({ ...out, a: e.target.value })} autoFocus /><Field label="What for?" id="ow" value={out.why} onChange={(e) => setOut({ ...out, why: e.target.value })} placeholder="Diesel, change, bank" required /><button className="btn full tall">Record it</button></form></Sheet>}
  </>
}

export function Staff({ s, me, say }) {
  const [e, setE] = useState(null), [n, setN] = useState(8)
  const sold = (n) => s.sales.filter((x) => x.staff === n && c.sameDay(x.at, Date.now()) && !x.refundedAt).reduce((a, x) => a + x.total, 0)
  async function save(ev) {
    ev.preventDefault()
    const name = e.name.trim()
    if (!name) return
    if (!e.id && !/^\d{4}$/.test(e.pin)) return say('Choose a 4 digit PIN')
    if (e.pin && !/^\d{4}$/.test(e.pin)) return say('The PIN must be 4 digits')
    if (s.staff.some((x) => x.id !== e.id && x.name.toLowerCase() === name.toLowerCase())) return say('Someone already has that name')
    const extra = {}
    if (e.pin) { extra.salt = newSalt(); extra.hash = await hashPin(e.pin, extra.salt) }
    try {
      await act('staff', { id: e.id || c.uid(), name, role: e.role, active: e.active, ...extra }, { by: me.id }); say('Saved'); setE(null)
    } catch (err) { say(err.message) }
  }
  const a = e && (e.role === 'Owner' ? 'an' : 'a')
  return <>
    <Head back title="Staff" sub="Everyone signs in with their own PIN"><Plus label="Add staff" onClick={() => setE({ name: '', role: 'Cashier', pin: '', active: true })} /></Head>
    <section className="card rows">{s.staff.map((x) => <button key={x.id} className="r" onClick={() => setE({ ...x, pin: '' })}><span className="me" aria-hidden="true">{x.name[0].toUpperCase()}</span><span className="g"><b>{x.name}</b><small>{x.role}{!x.active && ', switched off'}</small></span>{sold(x.name) > 0 && <span className="v">{c.naira(sold(x.name))}<small>today</small></span>}<Icon d={I.next} s={18} /></button>)}</section>
    <section className="card"><h2>Activity log</h2>{!s.log.length && <p>Refunds, price changes, stock changes and cash-ups are listed here.</p>}{s.log.slice(0, n).map((l, i) => <p className="kv" key={i}><span>{l.what}<small>{when(l.at)}</small></span><b>{l.who}</b></p>)}{s.log.length > n && <button className="btn grey full" onClick={() => setN(n + 25)}>Show more</button>}</section>
    {e && <Sheet title={e.id ? e.name || 'Edit staff' : 'Add staff'} onClose={() => setE(null)}><form onSubmit={save}><Field label="Name" id="sn" value={e.name} onChange={(v) => setE({ ...e, name: v.target.value })} required maxLength={40} /><div className="field"><span>Role</span><Tabs dark items={c.ROLES} value={e.role} onChange={(role) => setE({ ...e, role })} label="Role" /></div><Field label={e.id ? 'New PIN, only if you want to change it' : 'PIN, 4 digits'} id="staff-code" inputMode="numeric" maxLength={4} autoComplete="off" type="password" value={e.pin} onChange={(v) => setE({ ...e, pin: v.target.value.replace(/\D/g, '') })} />{e.id && <label className="switch"><span><b>Can sign in</b></span><input type="checkbox" checked={e.active} onChange={(v) => setE({ ...e, active: v.target.checked })} /></label>}<button className="btn full tall">Save</button></form>
      <h3>What {a} {e.role.toLowerCase()} can do</h3><div className="plain-rows">{c.RULES.map(([k, t, r]) => <Row key={k} label={t} value={r[e.role] === 'no' ? <span className="off">No</span> : r[e.role] === 'ask' ? 'Asks first' : 'Yes'} />)}</div>{e.role === 'Cashier' && <p className="aside">“Asks first” means a manager or owner types their PIN on the till.</p>}</Sheet>}
  </>
}

export function Settings({ s, me, say, go }) {
  const { meta } = useStore()
  const [f, setF] = useState(null), [at, setAt] = useState(''), [cat, setCat] = useState(''), [file, setFile] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value }), open = (k) => () => { setF(s.shop); setAt(k) }
  async function save(e) {
    e.preventDefault()
    if (!f.name.trim()) return say('Your shop needs a name')
    const v = { ...f, name: f.name.trim(), target: c.whole(f.target), memberPct: Math.min(100, Number(f.memberPct) || 0), vatRate: Math.min(100, Number(f.vatRate) || 0) }
    const { cats: _, kind: __, ...all } = v
    try { await act('shop', Object.fromEntries(Object.entries(all).filter(([k, x]) => x !== s.shop[k])), { by: me.id }) } catch (err) { return say(err.message) }
    say('Saved'); setAt('')
  }
  const cats = (d) => act('shop', d, { by: me.id }).catch((e) => say(e.message))
  async function restore(ev) {
    const x = ev.target.files[0]; ev.target.value = ''
    if (!x) return
    try { setFile(c.checkBackup(JSON.parse(await x.text()))) } catch (e) { say(e instanceof SyntaxError ? 'That file is not a Paynote backup' : e.message) }
  }
  const v = (t) => <span className="off">{t}</span>
  const forms = {
    shop: ['Shop details', () => <><Field label="Shop name" id="s1" value={f.name} onChange={set('name')} /><Field label="Address" id="s2" value={f.address} onChange={set('address')} /><Field label="Phone" id="s3" type="tel" value={f.phone} onChange={set('phone')} /><Field label="Tax number (TIN)" id="s4" value={f.tin} onChange={set('tin')} /></>],
    bank: ['Bank for transfers', () => <><p>The till shows this when a customer pays by transfer.</p><Field label="Bank" id="s6" value={f.bank} onChange={set('bank')} /><Field label="Account number" id="s8" inputMode="numeric" value={f.accountNo} onChange={set('accountNo')} /><Field label="Name on the account" id="s7" value={f.accountName} onChange={set('accountName')} /></>],
    target: ['Daily target', () => <Field label="Sales you aim for each day (₦)" id="s11" inputMode="numeric" value={f.target} onChange={set('target')} hint="Today fills up as you get closer" />],
    vat: ['VAT and discounts', () => <><Field label="VAT rate (%)" id="s9" inputMode="decimal" value={f.vatRate} onChange={set('vatRate')} hint="Only for products marked as carrying VAT" /><Field label="Discount for saved customers (%)" id="s10" inputMode="decimal" value={f.memberPct} onChange={set('memberPct')} /></>],
    receipt: ['Receipt message', () => <Field label="Line at the bottom of receipts" id="s5" value={f.footer} onChange={set('footer')} />],
  }
  return <>
    <Head back title="Settings" />
    <section className="card rows"><Row label="Shop details" value={v(s.shop.name)} onClick={open('shop')} /><Row label="Bank for transfers" value={v(s.shop.bank || 'Not set')} onClick={open('bank')} /><Row label="Daily target" value={v(s.shop.target ? c.naira(s.shop.target) : 'Not set')} onClick={open('target')} /><Row label="VAT and discounts" value={v(`${s.shop.vatRate}% VAT`)} onClick={open('vat')} /><Row label="Receipt message" value={v(s.shop.footer || 'Not set')} onClick={open('receipt')} /><Row label="Categories" value={v(s.shop.cats.length)} onClick={() => setAt('cats')} /></section>
    <section className="card rows"><Row label="Your account" value={v(meta ? meta.email : 'Not created yet')} go={() => go('account')} /><Row label="Backup file" onClick={() => setAt('backup')} /><Row label="Second screen for customers" href="#display" target="_blank" rel="noopener" /><Row label="Install on this device" href="/install" /></section>
    {forms[at] && <Sheet title={forms[at][0]} onClose={() => setAt('')}><form onSubmit={save}>{forms[at][1]()}<button className="btn full tall">Save</button></form></Sheet>}
    {at === 'cats' && <Sheet title="Categories" onClose={() => setAt('')}><p>They are the filters on the Sell screen. Tap one to remove it.</p><div className="chips">{s.shop.cats.map((x) => <button key={x} className="chip" aria-label={`Remove ${x}`} onClick={() => cats({ dropCat: x })}>{x}<Icon d={I.x} s={16} /></button>)}</div><form className="join" onSubmit={(e) => { e.preventDefault(); const n = cat.trim(); if (n && n !== 'All' && !s.shop.cats.includes(n)) cats({ addCat: n }); setCat('') }}><input id="newcat" aria-label="New category" placeholder="New category" maxLength={24} value={cat} onChange={(e) => setCat(e.target.value)} /><button className="btn">Add</button></form></Sheet>}
    {at === 'backup' && <Sheet title="Backup file" onClose={() => setAt('')}><p>{meta ? 'Your shop is kept on the server. You can still download a copy.' : 'Download a copy every day and keep it somewhere else. Clearing browser data or losing the device loses the shop book.'} Anyone with the file can read it.</p><button className="btn full tall" onClick={() => download(`paynote-backup-${new Date().toLocaleDateString('en-CA')}.json`, JSON.stringify(s), 'application/json')}>Download backup</button>{!meta && <label className="btn grey full">Restore a backup<input type="file" accept=".json,application/json" onChange={restore} /></label>}</Sheet>}
    {file && <Sheet title="Replace this shop?" onClose={() => setFile(null)}><p>The backup is for <b>{file.shop.name}</b>, with {file.products.length} products and {file.sales.length} sales. It will replace everything on this device now. This cannot be undone.</p><button className="btn red full tall" onClick={async () => { try { await replaceShop(file); location.reload() } catch (e) { say(e.message) } }}>Replace everything</button></Sheet>}
  </>
}

export function Link({ s, me, say }) {
  return <><Head back title="Customer link" sub="Customers fill a basket at home and collect it packed" /><LinkCard {...{ s, me, say }} /></>
}

function LinkCard({ s, me, say }) {
  const { meta, online } = useStore(), ok = meta && !meta.removed
  const [l, setL] = useState(null), [slug, setSlug] = useState('')
  useEffect(() => { if (ok) api('link', null, meta.token).then((r) => { setL(r); setSlug(r.slug ?? c.slugFor(s.shop.name)) }, () => {}) }, [!!ok, online])
  const save = async (on) => { try { const r = await api('link', { by: me.id, slug: slug.trim(), on }, meta.token); setL(r); say(on ? 'Your link is open' : 'Your link is closed') } catch (e) { say(e.message) } }
  if (!ok) return <section className="card"><p>Create your account first, then turn the link on here.</p><a className="btn full" href="#account">Create account</a></section>
  const url = l?.slug && `${location.origin}/${l.slug}`
  return <section className="card"><p className="pad">Customers open it, fill a basket at home and send it. You pack it, and they pay at the shop. They see names, photos, prices and whether something is sold out. They never see your cost or how many you have.</p>
    {l?.on && <div className="share"><Qr text={url} label="QR code for your shop link" /><div><b className="url">{url.replace(/^https?:\/\//, '')}</b><p>Print the code for your door or send the link.</p><div className="trio"><a className="btn yellow" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`Shop from home at ${s.shop.name}. Fill your basket here and collect it packed: ${url}`)}`}>Share on WhatsApp</a><button className="btn grey" onClick={() => navigator.clipboard.writeText(url).then(() => say('Link copied'), () => say('Could not copy. Press and hold the link instead.'))}>Copy link</button><a className="btn grey" href={url} target="_blank" rel="noopener">Open it</a></div></div></div>}
    {l ? <form onSubmit={(e) => { e.preventDefault(); save(true) }}><Field label={`Your link: ${location.host}/`} id="slug" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-'))} maxLength={40} hint="Small letters, numbers and dashes. Changing it stops the old link from working." /><div className="trio"><button className="btn">{l.on ? 'Save link' : 'Turn on the link'}</button>{l.on && <button type="button" className="btn grey" onClick={() => save(false)}>Turn it off</button>}</div></form> : <p>Connect to the internet to change the link.</p>}</section>
}

export function Account({ s, say }) {
  const { meta } = useStore()
  return <><Head back title={meta ? 'Your account' : 'Create your account'} /><Online {...{ s, say }} /></>
}

function Online({ s, say }) {
  const { meta, waiting, online } = useStore()
  const [server, setServer] = useState(null), [f, setF] = useState({ email: '', password: '', device: 'Main till' }), [busy, setBusy] = useState(false), [list, setList] = useState([]), [drop, setDrop] = useState(null), [wipe, setWipe] = useState(false), [pw, setPw] = useState(''), [sec, setSec] = useState(''), [code, setCode] = useState(''), [next, setNext] = useState('')
  useEffect(() => { if (!meta) hasServer().then(setServer) }, [meta])
  const devices = () => api('devices', null, getMeta().token).then((r) => setList(r.devices), () => {})
  useEffect(() => { if (meta && !meta.removed) devices() }, [!!meta, online])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  if (!meta) return <section className="card"><p>{server ? 'It keeps this shop safe if the device is lost. You can also log in on other tills and watch sales from your own phone.' : 'Everything is saved on this device only. Connect to the internet to create your account. Selling still works.'}</p>
    {server && <form className="join-up" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await goOnline({ ...f, email: f.email.trim() }); say('Account created. Check your email for the code.') } catch (err) { say(err.message) } setBusy(false) }}><Field label="Email" id="oe" type="email" autoComplete="email" value={f.email} onChange={set('email')} required /><Field label="Password, 10 characters or more" id="op" type="password" autoComplete="new-password" minLength={10} value={f.password} onChange={set('password')} required /><Field label="Name for this device" id="od" value={f.device} onChange={set('device')} required maxLength={60} /><button className="btn full tall" disabled={busy}>{busy ? 'Uploading your shop…' : 'Create account'}</button></form>}</section>
  return <section className="card">
    <p className="kv"><span>{meta.email}<small>{meta.removed ? 'This device was removed from the shop. Sales stay on it but no longer sync.' : meta.paused ? 'This shop is blocked. Contact Paynote.' : waiting ? `${waiting} change${waiting > 1 ? 's' : ''} waiting to be sent` : online === false ? 'No connection. Selling still works.' : 'Everything is up to date'}</small></span><b>Till {meta.till}</b></p>
    {meta.removed && <button className="btn red full" onClick={async () => { if (!wipe) return setWipe(true); await forget(); location.hash = '' }}>{wipe ? (waiting ? `Tap again. ${waiting} unsent changes will be lost.` : 'Tap again to clear this device') : 'Clear this device and sign in again'}</button>}
    {list.map((d) => <div className="rowline" key={d.id}><span><b>{d.name}{d.me && ', this device'}</b><small>Till {d.till}, last seen {when(d.seenAt)}</small></span>{!d.me && <button className="btn grey small" onClick={() => { setDrop(d); setPw('') }}>Remove</button>}</div>)}
    {!meta.removed && meta.confirmed === false && <form className="confirm" onSubmit={async (e) => { e.preventDefault(); try { await api('email/confirm', { code }, meta.token); await sync(); setCode(''); say('Email confirmed') } catch (err) { say(err.message) } }}><h3>Confirm your email</h3><p>We sent a 6-digit code to <b>{meta.email}</b>. Until you confirm it, a forgotten password cannot be reset by email.</p><div className="join"><input id="ec" aria-label="6-digit code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /><button className="btn" disabled={code.length < 6}>Confirm</button></div><button type="button" className="plain" onClick={() => api('email/send', {}, meta.token).then(() => say('New code sent'), (e) => say(e.message))}>Send a new code</button></form>}
    {!meta.removed && <div className="trio"><button className="btn grey" onClick={() => { setSec('email'); setPw(''); setNext('') }}>Change email</button><button className="btn grey" onClick={() => { setSec('password'); setPw(''); setNext('') }}>Change password</button><button className="btn grey" onClick={() => setSec('out')}>Log out</button></div>}
    {sec === 'out' && <Sheet title="Log out on this device?" onClose={() => setSec('')}><p>The shop is removed from this device but stays safe in your account, <b>{meta.email}</b>. You need the password to log in again.</p><button className="btn full tall" onClick={async () => { try { await logOut(); location.replace('/') } catch (err) { say(err.message) } }}>Log out</button></Sheet>}
    {sec === 'email' && <Sheet title="Change email" onClose={() => setSec('')}><form onSubmit={async (e) => { e.preventDefault(); try { await api('email/change', { email: meta.email, password: pw, next: next.trim() }, meta.token); await sync(); setSec(''); say('Email changed. Check it for a code.') } catch (err) { say(err.message) } }}><p>Now: <b>{meta.email}</b></p><Field label="New email" id="ne" type="email" autoComplete="email" value={next} onChange={(e) => setNext(e.target.value)} required /><Field label="Your account password" id="ep" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /><button className="btn full tall">Change email</button></form></Sheet>}
    {sec === 'password' && <Sheet title="Change password" onClose={() => setSec('')}><form onSubmit={async (e) => { e.preventDefault(); try { await api('password/change', { email: meta.email, password: pw, next }); setSec(''); say('Password changed') } catch (err) { say(err.message) } }}><Field label="Your password now" id="cp" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /><Field label="New password, 10 characters or more" id="np" type="password" autoComplete="new-password" minLength={10} value={next} onChange={(e) => setNext(e.target.value)} required /><button className="btn full tall">Change password</button></form><button className="plain" onClick={() => sendReset(meta.email).then(() => say(`Check ${meta.email} for the link`), (e) => say(e.message))}>Forgot it? Email me a link</button></Sheet>}
    <p className="pad">To add another till or your own phone, open Paynote there and choose “Log in”.</p>
    {drop && <Sheet title={`Remove ${drop.name}?`} onClose={() => setDrop(null)}><p>It stops syncing at once. Changes it has not sent yet are lost to the shop.</p><form onSubmit={async (e) => { e.preventDefault(); try { await api('devices/remove', { email: meta.email, password: pw, id: drop.id }, meta.token); say('Device removed'); setDrop(null); devices() } catch (err) { say(err.message) } }}><Field label="Your account password" id="dp" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} required /><button className="btn red full tall">Remove device</button></form></Sheet>}</section>
}
