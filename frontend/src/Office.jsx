import { install, useInstall } from './install.js'
import { PlanCard } from './Billing.jsx'
import { applyUpdate, built, check, useUpdate } from './update.js'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import * as c from './core.js'
import { act, api, forget, getMeta, goOnline, hashPin, hasServer, logOut, newSalt, replaceShop, sendReset, sync, useStore } from './store.js'
import { download, Field, Icon, I, Liquid, Photo, Scanner, Sheet, shrink, Stepper, Tabs, Money } from './ui.jsx'
import { droplet, pour } from './motion.js'
import { Receipt } from './Receipt.jsx'
import { Qr } from './Qr.jsx'
import { EditReceipt } from './Edit.jsx'

const Head = ({ title, sub, children }) => <header className="head"><div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>{children}</header>
const when = (t) => new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

const hour = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`
// Sales by the hour. Tap an hour to read it.
function Hours({ hours }) {
  const top = Math.max(...hours), first = hours.findIndex(Boolean), last = 23 - [...hours].reverse().findIndex(Boolean), best = hours.indexOf(top)
  const [pick, setPick] = useState(null), at = pick !== null && pick >= first && pick <= last ? pick : best
  const box = useRef(null), mark = useRef(null), was = useRef(null)
  useEffect(() => pour(box.current), [])
  useLayoutEffect(() => {
    const put = (move) => { const n = box.current?.querySelector('[aria-pressed=true]'); if (!n) return; const r = { x: n.offsetLeft, y: 0, w: n.offsetWidth, h: box.current.offsetHeight }; droplet(mark.current, move ? was.current : null, r); was.current = r }
    put(true)
    const o = new ResizeObserver(() => put(false)); o.observe(box.current); return () => o.disconnect()
  }, [at, first, last])
  return <section className="card"><h2>{at === best ? `${hour(best)} was the busiest hour` : `Sales at ${hour(at)}`}</h2><strong className="fig"><Money v={hours[at]} fresh /></strong>
    <div className="bars" ref={box}><i className="blob" ref={mark} aria-hidden="true" />{hours.slice(first, last + 1).map((v, i) => { const h = first + i; return <button type="button" className="col" key={h} data-v={v} aria-pressed={h === at} aria-label={`${hour(h)}, ${c.naira(v)}`} onClick={() => setPick(h)}><span>{v >= 1000 ? `${Math.round(v / 1000)}k` : v || ''}</span><em><i style={{ height: Math.max(v ? 14 : 4, (v / top) * 150), background: h === at && v ? '#ffe07a' : v ? 'var(--yellow)' : 'var(--line)' }}>{h === at && v > 0 && <Liquid level={0.8} color="var(--ink)" h={9} />}</i></em><small>{h % 12 || 12}{h === first || h === 12 ? (h < 12 ? 'am' : 'pm') : ''}</small></button> })}</div></section>
}

// Everything the shop can do, as big buttons, so nobody has to hunt through a menu.
function Doors({ pages, go, sell }) {
  return <div className="doors" role="group" aria-label="What do you want to do?">
    {sell && <button className="door sell" onClick={() => go('')}><Icon d={I.sell} s={34} /><span><b>Sell</b><small>Start a new sale</small></span></button>}
    {pages.map(([k, name, , , pic, why]) => <button className="door" key={k} onClick={() => go(k)}><Icon d={pic} s={26} /><span><b>{name}</b><small>{why}</small></span></button>)}
  </div>
}

export function Today({ s, me, go, pages }) {
  const { meta } = useStore()
  const [back, setBack] = useState(0)
  const at = new Date(); at.setHours(12, 0, 0, 0); at.setDate(at.getDate() - back)
  const d = c.daily(s, at), day = at.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const low = s.products.filter(c.isLow), soon = s.products.filter((p) => p.stock > 0 && c.expiresSoon(p))
  const late = s.customers.filter((x) => x.owe > 0 && x.dueAt < Date.now())
  const money = c.can(me.role, 'reports') === 'yes'
  const color = { Cash: 'var(--yellow)', Transfer: 'var(--ink)', Card: '#8fd0ec', Credit: 'var(--red)' }
  const doors = <Doors pages={pages} go={go} sell={c.can(me.role, 'sell') === 'yes'} />, hello = `Hello, ${me.name.split(' ')[0]}`
  if (!money) return <><Head title={hello} sub="What do you want to do?" />{doors}</>
  const worth = c.stockValue(s)
  return <>
    <header className="head top"><div><h1>{hello}</h1><p>{s.shop.name}</p></div>
      {me.role === 'Owner' && <button className="worth" onClick={() => go('stock')}><span>All goods in shop</span><strong><Money v={worth.sell} fresh /></strong><small>{worth.noCost ? `${worth.noCost} without a cost price` : `Cost you ${c.naira(worth.cost)}`}</small></button>}</header>
{doors}
    <header className="head day"><div><h2>{back ? 'Sales that day' : 'Sales today'}</h2><p>{day}</p></div><div className="trio fit"><button className="btn white" aria-label="Previous day" onClick={() => setBack(back + 1)}>‹</button><button className="btn white" disabled={!back} aria-label="Next day" onClick={() => setBack(back - 1)}>›</button></div></header>
    <div className="hero"><section className="tank big"><Liquid level={s.shop.target ? Math.min(0.78, (d.total / s.shop.target) * 0.78) : d.total ? 0.6 : 0} h={34} /><div><span>Sales</span>{s.shop.target > 0 && <span>{Math.round((d.total / s.shop.target) * 100)}% of {c.naira(s.shop.target)}</span>}</div><div><strong><Money v={d.total} fresh /></strong><span>{d.count ? `${d.count} sale${d.count > 1 ? 's' : ''}, ${c.naira(d.total / d.count)} on average` : 'No sales yet'}</span></div></section>
      <div><section className="card"><span>Profit</span><strong className="fig"><Money v={d.profit} fresh /></strong><small>After what the goods cost you{d.vat > 0 && ` and ${c.naira(d.vat)} VAT`}</small></section>
        <section className="card dark"><span>Needs your attention</span><strong className="fig">{low.length ? `${low.length} running low` : soon.length ? `${soon.length} expiring soon` : late.length ? `${late.length} late to pay` : 'Nothing, all good'}</strong>{low.length || soon.length ? <button className="link" onClick={() => go('stock')}>See them</button> : late.length ? <button className="link" onClick={() => go('customers')}>See them</button> : null}</section></div></div>
    {d.count > 0 && <><Hours key={back} hours={d.hours} />
      <div className="cols"><section className="card"><h2>How customers paid</h2><div className="mix">{c.METHODS.filter((m) => d.mix[m] > 0).map((m) => <i key={m} style={{ flexGrow: d.mix[m], background: color[m] }} />)}</div>{c.METHODS.filter((m) => d.mix[m] > 0).map((m) => <p className="kv" key={m}><span><i className="dot" style={{ background: color[m] }} />{c.payName(m)}</span><b>{c.naira(d.mix[m])}</b></p>)}</section>
        <section className="card"><h2>Best sellers</h2>{d.best.map((b) => { const p = s.products.find((x) => x.id === b.pid); return <div className="rowline" key={b.pid}><span className="with"><Photo p={p ?? { name: b.name, tint: c.tintFor(b.name) }} /><span><b>{b.name}</b><small>{b.qty}{b.unit === 'kg' ? ' kg' : ''} sold</small></span></span><b>{c.naira(b.sum)}</b></div> })}</section></div></>}
  </>
}

export function Sales({ s, say, approve, me }) {
  const [q, setQ] = useState(''), [n, setN] = useState(40), [open, setOpen] = useState(null)
  const w = q.trim().toLowerCase()
  const list = s.sales.filter((x) => !w || String(x.no).includes(w) || x.customer.toLowerCase().includes(w) || x.staff.toLowerCase().includes(w))
  const x = s.sales.find((y) => y.id === open), fix = c.can(me.role, 'edit') === 'yes'
  const [change, setChange] = useState(false)
  return <>
    <Head title="Receipts" sub={fix ? 'Tap one to print it, edit it or return goods' : 'Tap one to print it or return goods'}>{c.can(me.role, 'reports') === 'yes' && s.sales.length > 0 && <button className="btn white" onClick={() => download(`paynote-sales-${new Date().toLocaleDateString('en-CA')}.csv`, c.salesCsv(s), 'text/csv')}>Download for Excel</button>}</Head>
    <label className="search"><input id="sfind" aria-label="Find a receipt" placeholder="Receipt number, customer or staff" value={q} onChange={(e) => setQ(e.target.value)} /></label>
    <section className="card list">{!list.length && <div className="blank"><h2>No receipts here yet</h2><p>Every sale you finish shows up here.</p></div>}
      {list.slice(0, n).map((y) => <button className="pick" key={y.id} onClick={() => setOpen(y.id)}><span><b>Receipt {y.no}{y.refundedAt ? ', returned' : y.edits ? ', edited' : ''}</b><small>{when(y.at)}, {y.staff}{y.customer && `, ${y.customer}`}</small></span><b style={{ textDecoration: y.refundedAt ? 'line-through' : '' }}>{c.naira(y.total)}</b></button>)}
      {list.length > n && <button className="btn grey full" onClick={() => setN(n + 40)}>Show more</button>}</section>
    {x && <Sheet title={`Receipt ${x.no}`} onClose={() => setOpen(null)}><p>{when(x.at)}, served by {x.staff}{x.customer && ` for ${x.customer}`}</p>{x.lines.map((l) => <p className="kv" key={l.pid}><span>{l.name} × {l.qty}</span><b>{c.naira(l.sum)}</b></p>)}{x.disc > 0 && <p className="kv"><span>Discount</span><b>{c.naira(-x.disc)}</b></p>}<p className="kv sum"><span>Total</span><b>{c.naira(x.total)}</b></p>{x.pays.map((p, i) => <p className="kv" key={i}><span>{c.payName(p.m)}</span><b>{c.naira(p.a)}</b></p>)}{x.change > 0 && <p className="kv"><span>Change given</span><b>{c.naira(x.change)}</b></p>}
      {x.edits && <div className="heads-up"><b>This receipt was edited</b>{x.edits.map((h, i) => <p key={i}>{h.by}, {when(h.at)}. It was {c.naira(h.before.total)}, {h.before.pays.map((p) => c.payName(p.m).toLowerCase()).join(' and ') || 'free'}.{h.why && ` Reason: ${h.why}`}</p>)}</div>}
      <Receipt shop={s.shop} sale={x} customer={s.customers.find((y) => y.id === x.customerId)} />
      {x.refundedAt ? <p><b>Goods returned. Refunded by {x.refundedBy}, {when(x.refundedAt)}</b></p> : <>{fix && <button className="btn yellow full" onClick={() => setChange(true)}>Edit this receipt</button>} <button className="btn red full" onClick={() => approve('refund', `Return goods on receipt ${x.no} and give back ${c.naira(x.total)}`, async (boss) => { try { await act('refund', { id: x.id }, { by: me.id, ok: boss.id === me.id ? null : boss.id }); say('Refunded. The goods are back in stock.') } catch (e) { say(e.message) } }, true)}>Return goods, give back {c.naira(x.total)}</button></>}
      {change && <EditReceipt {...{ s, me, say }} sale={x} onClose={() => setChange(false)} />}</Sheet>}
  </>
}

export function Stock({ s, me, say, go }) {
  const [tab, setTab] = useState('All'), [q, setQ] = useState(''), [edit, setEdit] = useState(null)
  const boss = c.can(me.role, 'products') === 'yes', w = q.trim().toLowerCase()
  const list = s.products.filter((p) => (tab === 'All' || (tab === 'Low' && c.isLow(p)) || (tab === 'Expiring' && c.expiresSoon(p))) && (!w || p.name.toLowerCase().includes(w) || p.barcode === w))
  const low = s.products.filter(c.isLow)
  const order = encodeURIComponent(`Order for ${s.shop.name}\n` + low.map((p) => `${p.name}: ${Math.max(1, Math.ceil(p.full - p.stock))} ${p.unit}`).join('\n'))
  return <>
    <Head title="Products" sub={low.length ? `${low.length} running low` : `${s.products.length} products`}><div className="trio fit">{low.length > 0 && <a className="btn white" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${order}`}>Order more</a>}{boss && <button className="btn" onClick={() => setEdit({ id: '', name: '', price: 0, cost: 0, unit: 'each', cat: s.shop.cats[0] ?? '', barcode: '', stock: 0, full: 0, low: 5, vat: false, expiry: '', img: '', tint: '' })}>Add product</button>}</div></Head>
    <div className="find"><Tabs items={['All', 'Low', 'Expiring']} names={(t) => ({ Low: 'Running low', Expiring: 'Expiring soon' })[t] ?? t} value={tab} onChange={setTab} label="Show" /><label className="search"><input id="pfind" aria-label="Find a product" placeholder="Find a product" value={q} onChange={(e) => setQ(e.target.value)} /></label></div>
    <section className="card list">{!list.length && <div className="blank"><h2>Nothing here</h2><p>{s.products.length ? 'Try another name or filter.' : 'Add your first product to start selling.'}</p></div>}
      {list.map((p) => <button className="pick stock" key={p.id} disabled={!boss} onClick={() => setEdit(p)}><span className="with"><Photo p={p} /><span><b>{p.name}</b><small>{c.naira(p.price)}{boss && p.price > 0 && p.cost > 0 && (p.price < p.cost ? <span className="warn">, you lose {c.naira(p.cost - p.price)}</span> : `, you gain ${c.naira(p.price - p.cost)}`)}{p.expiry && <span className={c.expiresSoon(p) ? 'warn' : ''}>, expires {p.expiry.split('-').reverse().join('/')}</span>}</small></span></span>
        <span className="gauge"><i style={{ width: `${Math.max(0, Math.min(1, p.stock / p.full)) * 100}%`, background: c.isLow(p) ? '#ff9f8f' : 'var(--yellow)' }} /><b>{p.stock < 0 ? `${-p.stock} oversold` : `${p.stock} ${['kg', 'litre'].includes(p.unit) ? p.unit : 'left'}`}</b></span></button>)}</section>
    {c.can(me.role, 'receive') === 'yes' && s.products.length > 0 && <button className="btn full tall" onClick={() => go('deliveries')}>Add goods that arrived</button>}
    {edit && <Product {...{ s, me, say }} p={edit} onClose={() => setEdit(null)} />}
  </>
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
    <Head title="New stock" sub="Did goods arrive? Add them here." />
    <div className="cols wide1"><section className="card"><Field label="Supplier" id="sup" list="sups" value={sup} onChange={(e) => setSup(e.target.value)} placeholder="Who brought it?" /><datalist id="sups">{suppliers.map((x) => <option key={x} value={x} />)}</datalist>
      {lines.map((l) => { const p = s.products.find((x) => x.id === l.pid); if (!p) return null
        return <div className="came" key={l.pid} style={{ background: p.tint }}><div className="with"><Photo p={{ ...p, tint: '#fff' }} /><b className="g">{p.name}</b><Stepper name={p.name} value={l.qty} onDec={() => (l.qty <= c.step(p) ? setLines((x) => x.filter((y) => y.pid !== l.pid)) : set(l.pid, { qty: l.qty - c.step(p) }))} onInc={() => set(l.pid, { qty: l.qty + c.step(p) })} /></div>
          <div className="two three"><Field label="Quantity" id={'q' + l.pid} inputMode="decimal" value={l.qtyText ?? l.qty} onChange={(e) => set(l.pid, { qtyText: e.target.value, qty: c.qtyOf(e.target.value) })} onBlur={() => set(l.pid, { qtyText: undefined })} /><Field label={`Cost per ${p.unit} (₦)`} id={'c' + l.pid} inputMode="numeric" value={l.cost} onChange={(e) => set(l.pid, { cost: c.whole(e.target.value) })} /><Field label="Expiry" id={'e' + l.pid} type="date" value={l.expiry} onChange={(e) => set(l.pid, { expiry: e.target.value })} /></div>
          {l.cost > p.cost && p.cost > 0 && <p><b>{c.naira(l.cost - p.cost)} more than last time.</b> You sell at {c.naira(p.price)}, so you {p.price < l.cost ? 'lose' : 'gain'} {c.naira(Math.abs(p.price - l.cost))} on each.</p>}</div> })}
      <label className="search in"><input id="dfind" aria-label="Find a product to add" placeholder="Find a product to add" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <div className="chips">{left.slice(0, 12).map((p) => <button key={p.id} className="chip" onClick={() => { setLines([...lines, { pid: p.id, qty: 1, cost: p.cost, expiry: '' }]); setQ('') }}><Photo p={p} size={36} />{p.name}</button>)}</div></section>
      <div><section className="tank"><Liquid level={lines.length ? 0.62 : 0} /><div><span>These goods cost</span></div><div><strong><Money v={value} /></strong><span>{lines.length} products</span></div></section><button className="btn full tall" disabled={!lines.length} onClick={save}>Add to stock</button>
        {s.deliveries.length > 0 && <section className="card"><h2>Goods added before</h2>{s.deliveries.slice(0, 8).map((d) => <p className="kv" key={d.id}><span>{d.supplier || 'No supplier'}<small>{when(d.at)}, {d.lines.length} products</small></span><b>{c.naira(d.value)}</b></p>)}</section>}</div></div>
  </>
}

export function Customers({ s, me, say }) {
  const [id, setId] = useState(null), [edit, setEdit] = useState(null), [pay, setPay] = useState(false), [q, setQ] = useState('')
  const w = q.trim().toLowerCase(), list = s.customers.filter((x) => (x.name + x.phone).toLowerCase().includes(w)).sort((a, b) => b.owe - a.owe)
  const x = s.customers.find((y) => y.id === id) ?? list[0]
  const owed = s.customers.reduce((a, y) => a + y.owe, 0)
  const late = x?.owe > 0 && x.dueAt < Date.now()
  const limitOk = c.can(me.role, 'reports') === 'yes'
  const phone = x?.phone.replace(/\D/g, '').replace(/^0/, '234') ?? ''
  const save = async (e) => {
    e.preventDefault(); if (!edit.name.trim()) return
    try { await act('customer', { id: edit.id ?? c.uid(), name: edit.name.trim(), phone: edit.phone.slice(0, 40), limit: c.whole(edit.limit) }, { by: me.id }) } catch (err) { return say(err.message) }
    say('Saved'); setEdit(null)
  }
  return <>
    <Head title="Customers" sub={owed ? `They owe you ${c.naira(owed)} in all` : 'Nobody owes you anything'}><button className="btn" onClick={() => setEdit({ name: '', phone: '', limit: '' })}>Add customer</button></Head>
    {!s.customers.length ? <section className="card"><div className="blank"><h2>No customers yet</h2><p>Add regular customers to let them pay later or give them a discount.</p></div></section> : <div className="cols wide2"><section className="card list"><label className="search in"><input id="cufind" aria-label="Find a customer" placeholder="Find a customer" value={q} onChange={(e) => setQ(e.target.value)} /></label>{list.map((y) => <button key={y.id} className={'pick' + (y.id === x?.id ? ' on' : '')} onClick={() => setId(y.id)}><b>{y.name}</b><span>{y.owe ? c.naira(y.owe) : 'Owes nothing'}</span></button>)}</section>
      {x && <div><section className="tank big"><Liquid level={x.owe ? Math.min(1, x.owe / Math.max(x.limit, x.owe)) * 0.6 : 0} color={late ? '#ff9f8f' : 'var(--yellow)'} h={32} /><div><b>{x.name}</b><span>{x.owe ? (late ? 'Payment is late' : `Due ${new Date(x.dueAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`) : 'Nothing due'}</span></div><div><span>Owes</span><strong><Money v={x.owe} /></strong><span>May owe up to {c.naira(x.limit)}. Has bought {c.naira(x.spent)} from you.</span></div></section>
        <div className="trio"><button className="btn" disabled={!x.owe} onClick={() => setPay(true)}>They paid me</button>{x.owe > 0 && <a className="btn white" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${phone}?text=${encodeURIComponent(`Hello ${x.name}, this is ${s.shop.name}. Your balance is ${c.naira(x.owe)}. Thank you.`)}`}>WhatsApp reminder</a>}<button className="btn white" onClick={() => setEdit(x)}>Edit</button></div>
        {s.repayments.some((r) => r.customerId === x.id) && <section className="card"><h2>Payments</h2>{s.repayments.filter((r) => r.customerId === x.id).slice(0, 10).map((r) => <p className="kv" key={r.id}><span>{r.m}<small>{when(r.at)}</small></span><b>{c.naira(r.a)}</b></p>)}</section>}</div>}</div>}
    {edit && <Sheet title={edit.id ? 'Edit customer' : 'Add a customer'} onClose={() => setEdit(null)}><form onSubmit={save}><Field label="Name" id="cn" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} required maxLength={60} /><Field label="Phone, for receipts and reminders" id="cp" type="tel" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />{limitOk && <Field label="Most they may owe you (₦)" id="cl" inputMode="numeric" value={edit.limit} onChange={(e) => setEdit({ ...edit, limit: e.target.value })} hint="Leave at 0 if they must always pay at once" />}<button className="btn full tall">Save customer</button></form></Sheet>}
    {pay && <Repay x={x} onClose={() => setPay(false)} onPay={async (a, m) => { try { await act('repay', { customerId: x.id, a: c.whole(a), m }, { by: me.id }); say('Payment recorded'); setPay(false) } catch (e) { say(e.message) } }} />}
  </>
}
function Repay({ x, onClose, onPay }) {
  const [a, setA] = useState(String(x.owe)), [m, setM] = useState('Cash')
  return <Sheet title={`Payment from ${x.name}`} onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); onPay(a, m) }}><Field label="Amount (₦)" id="ra" inputMode="numeric" value={a} onChange={(e) => setA(e.target.value)} /><Tabs dark items={['Cash', 'Transfer', 'Card']} value={m} onChange={setM} label="Paid by" /><button className="btn full tall">Record payment</button></form></Sheet>
}

const NOTES = [[1000, '#d9e0ee'], [500, '#cdebf8'], [200, '#ffe3b3'], [100, '#e5d9ee'], [50, '#d8efc6'], [20, '#d3ebd6'], [10, '#ffd5cf'], [5, '#f6e6c8']]
export function CashUp({ s, me, say }) {
  const { meta } = useStore(), till = meta?.till ?? 1
  const shift = c.openShift(s, till), d = c.drawer(s, shift)
  const [n, setN] = useState({}), [fl, setFl] = useState(''), [out, setOut] = useState(null), [sure, setSure] = useState(false)
  const count = NOTES.reduce((a, [v]) => a + v * (n[v] || 0), 0), diff = count - d.expected
  const set = (v, q) => { setSure(false); setN({ ...n, [v]: Math.max(0, Math.round(q) || 0) }) }
  const past = s.shifts.filter((x) => x.closedAt)
  return <>
    <Head title="Count cash" sub={shift ? `Started ${when(shift.openedAt)} by ${shift.by}` : 'The cash drawer is closed'}>{shift && <button className="btn white" onClick={() => setOut({ a: '', why: '' })}>Take cash out</button>}</Head>
    {!shift ? <section className="card"><h2>Start the day</h2><form onSubmit={async (e) => { e.preventDefault(); try { await act('shiftOpen', { float: c.whole(fl) }, { by: me.id }); say('Ready to sell'); setFl('') } catch (err) { say(err.message) } }}><Field label="How much cash is in the drawer now? (₦)" id="fl" inputMode="numeric" value={fl} onChange={(e) => setFl(e.target.value)} /><button className="btn full tall">Start</button></form></section>
      : <div className="cols"><section className="card"><h2>How many of each note?</h2>{NOTES.map(([v, col]) => <div className="note" key={v}><b style={{ background: col }}>{c.naira(v)}</b><Stepper name={`${v} naira`} value={<input className="qty" aria-label={`How many ${v} naira`} inputMode="numeric" value={n[v] ?? ''} placeholder="0" onChange={(e) => set(v, Number(e.target.value.replace(/\D/g, '')))} />} onDec={() => set(v, (n[v] || 0) - 1)} onInc={() => set(v, (n[v] || 0) + 1)} /><span>{c.naira(v * (n[v] || 0))}</span></div>)}<hr />
        <form className="join" onSubmit={async (e) => { e.preventDefault(); try { await act('shiftOpen', { float: c.whole(fl) }, { by: me.id }); say('Updated'); setFl('') } catch (err) { say(err.message) } }}><input id="fl2" aria-label="Correct the cash at the start" placeholder={`Cash at the start ${c.naira(d.float)}`} inputMode="numeric" value={fl} onChange={(e) => setFl(e.target.value)} /><button className="btn grey" disabled={!fl}>Change</button></form>
        {[['Cash at the start', d.float], ['Cash sales', d.sales], ['Customers paid back', d.repaid], ['Cash refunds', -d.refunds], ['Taken out', -d.outs]].filter((x, i) => i < 2 || x[1]).map(([k, v]) => <p className="kv" key={k}><span>{k}</span><b>{c.naira(v)}</b></p>)}<p className="kv sum"><span>There should be</span><b>{c.naira(d.expected)}</b></p></section>
        <section className="tank big tallest"><Liquid level={count ? Math.min(1, count / Math.max(1, d.expected)) * 0.7 : 0} color={!diff ? 'var(--yellow)' : Math.abs(diff) < 1000 ? '#ffe07a' : '#ff9f8f'} h={34} /><div><span>{me.name}</span></div><div><span>Counted</span><strong><Money v={count} ms={260} /></strong><b className="diff">{!diff ? 'Exactly right' : `${c.naira(Math.abs(diff))} ${diff < 0 ? 'short' : 'over'}`}</b><button className="btn full tall" onClick={async () => { if (diff && !sure) return setSure(true); try { await act('shiftClose', { counted: count }, { by: me.id }); setN({}); setSure(false); say('Cash counted and closed') } catch (err) { say(err.message) } }}>{sure ? 'Tap again to close anyway' : 'Finish and close'}</button></div></section></div>}
    {past.length > 0 && <section className="card"><h2>Counted before</h2>{past.slice(0, 14).map((x) => { const g = x.counted - x.expected; return <p className="kv" key={x.id}><span>Till {x.till}, {x.closedBy}<small>{when(x.closedAt)}, counted {c.naira(x.counted)}</small></span><b className={g < 0 ? 'warn' : ''}>{g ? `${c.naira(Math.abs(g))} ${g < 0 ? 'short' : 'over'}` : 'Exact'}</b></p> })}</section>}
    {out && <Sheet title="Take cash out" onClose={() => setOut(null)}><form onSubmit={async (e) => { e.preventDefault(); try { await act('payOut', { a: c.whole(out.a), why: out.why.trim().slice(0, 200) }, { by: me.id }); say('Recorded'); setOut(null) } catch (err) { say(err.message) } }}><Field label="Amount (₦)" id="oa" inputMode="numeric" value={out.a} onChange={(e) => setOut({ ...out, a: e.target.value })} autoFocus /><Field label="What for?" id="ow" value={out.why} onChange={(e) => setOut({ ...out, why: e.target.value })} placeholder="Diesel, change, bank" required /><button className="btn full tall">Record it</button></form></Sheet>}
  </>
}

export function Staff({ s, me, say }) {
  const [e, setE] = useState(null)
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
  const mark = { yes: ['Yes', 'y'], ask: ['Asks first', 'a'], no: ['No', ''] }
  return <>
    <Head title="Staff" sub="Everyone signs in with their own PIN"><button className="btn" onClick={() => setE({ name: '', role: 'Cashier', pin: '', active: true })}>Add staff</button></Head>
    <div className="people">{s.staff.map((x) => <button key={x.id} className="card" onClick={() => setE({ ...x, pin: '' })}><b className="face">{x.name[0].toUpperCase()}</b><h2>{x.name}</h2><span>{x.role}{!x.active && ', switched off'}</span><strong>{sold(x.name) ? `${c.naira(sold(x.name))} today` : ''}</strong></button>)}</div>
    <section className="card scroll"><h2>Who can do what</h2><table><thead><tr><th scope="col">Action</th>{c.ROLES.map((r) => <th scope="col" key={r}>{r}</th>)}</tr></thead><tbody>{c.RULES.map(([k, t, r]) => <tr key={k}><th scope="row">{t}</th>{c.ROLES.map((o) => <td key={o}><span className={'mark ' + mark[r[o]][1]}>{mark[r[o]][0]}</span></td>)}</tr>)}</tbody></table><p>“Asks first” needs a manager or owner to type their PIN on the till.</p></section>
    <section className="card"><h2>Activity log</h2>{!s.log.length && <p>Refunds, price changes, stock changes and cash-ups are listed here.</p>}{s.log.slice(0, 25).map((l, i) => <p className="kv" key={i}><span>{l.what}<small>{when(l.at)}</small></span><b>{l.who}</b></p>)}</section>
    {e && <Sheet title={e.id ? 'Edit staff' : 'Add staff'} onClose={() => setE(null)}><form onSubmit={save}><Field label="Name" id="sn" value={e.name} onChange={(v) => setE({ ...e, name: v.target.value })} required maxLength={40} /><Tabs dark items={c.ROLES} value={e.role} onChange={(role) => setE({ ...e, role })} label="Role" /><Field label={e.id ? 'New PIN, only if you want to change it' : 'PIN, 4 digits'} id="staff-code" inputMode="numeric" maxLength={4} autoComplete="off" type="password" value={e.pin} onChange={(v) => setE({ ...e, pin: v.target.value.replace(/\D/g, '') })} />{e.id && <label className="switch"><span><b>Can sign in</b></span><input type="checkbox" checked={e.active} onChange={(v) => setE({ ...e, active: v.target.checked })} /></label>}<button className="btn full tall">Save</button></form></Sheet>}
  </>
}

export function Settings({ s, me, say, go }) {
  const { meta } = useStore()
  const [f, setF] = useState(s.shop), [cat, setCat] = useState(''), [file, setFile] = useState(null)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  async function save(e) {
    e.preventDefault()
    if (!f.name.trim()) return say('Your shop needs a name')
    const v = { ...f, name: f.name.trim(), target: c.whole(f.target), memberPct: Math.min(100, Number(f.memberPct) || 0), vatRate: Math.min(100, Number(f.vatRate) || 0) }
    const { cats: _, kind: __, ...all } = v
    try { await act('shop', Object.fromEntries(Object.entries(all).filter(([k, x]) => x !== s.shop[k])), { by: me.id }) } catch (err) { return say(err.message) }
    say('Settings saved')
  }
  const cats = (d) => act('shop', d, { by: me.id }).catch((e) => say(e.message))
  async function restore(ev) {
    const x = ev.target.files[0]; ev.target.value = ''
    if (!x) return
    try { setFile(c.checkBackup(JSON.parse(await x.text()))) } catch (e) { say(e instanceof SyntaxError ? 'That file is not a Paynote backup' : e.message) }
  }
  return <>
    <Head title="Settings" sub={s.shop.kind} />
    <PlanCard go={go} />
    {!meta && <Online {...{ s, say }} />}
    <form className="cols" onSubmit={save}><section className="card"><h2>Your shop</h2><Field label="Shop name" id="s1" value={f.name} onChange={set('name')} /><Field label="Address" id="s2" value={f.address} onChange={set('address')} /><Field label="Phone" id="s3" type="tel" value={f.phone} onChange={set('phone')} /><Field label="Tax number (TIN)" id="s4" value={f.tin} onChange={set('tin')} /><Field label="Line at the bottom of receipts" id="s5" value={f.footer} onChange={set('footer')} /></section>
      <section className="card"><h2>Money</h2><Field label="Bank for transfers" id="s6" value={f.bank} onChange={set('bank')} /><Field label="Name on the account" id="s7" value={f.accountName} onChange={set('accountName')} /><Field label="Where customers send transfers" id="s8" inputMode="numeric" value={f.accountNo} onChange={set('accountNo')} hint="Shown when a customer pays by transfer" /><div className="two"><Field label="VAT rate (%)" id="s9" inputMode="decimal" value={f.vatRate} onChange={set('vatRate')} /><Field label="Discount for saved customers (%)" id="s10" inputMode="decimal" value={f.memberPct} onChange={set('memberPct')} /></div><Field label="Daily sales target (₦)" id="s11" inputMode="numeric" value={f.target} onChange={set('target')} /><button className="btn full tall">Save settings</button></section></form>
    <div className="cols"><section className="card"><h2>Categories</h2><div className="chips">{s.shop.cats.map((x) => <button key={x} className="chip" aria-label={`Remove ${x}`} onClick={() => cats({ dropCat: x })}>{x}<Icon d={I.x} s={16} /></button>)}</div><form className="join" onSubmit={(e) => { e.preventDefault(); const v = cat.trim(); if (v && v !== 'All' && !s.shop.cats.includes(v)) cats({ addCat: v }); setCat('') }}><input id="newcat" aria-label="New category" placeholder="New category" maxLength={24} value={cat} onChange={(e) => setCat(e.target.value)} /><button className="btn grey">Add</button></form></section>
      <section className="card"><h2>Second screen for customers</h2><p>Open this in another window on the same computer and turn it to face the customer.</p><a className="btn grey full" href="#display" target="_blank" rel="noopener">Open customer screen</a></section></div>
    {meta && <Online {...{ s, say }} />}
    <InstallCard />
    <VersionCard />
    <Link {...{ s, me, say }} />
    <section className="card"><h2>Backup file</h2><p className="pad">{meta ? 'Your shop is kept on the server. You can still download a copy.' : 'Download a copy every day and keep it somewhere else. Clearing browser data or losing the device loses the shop book.'} Anyone with the file can read it.</p><div className="trio"><button className="btn yellow" onClick={() => download(`paynote-backup-${new Date().toLocaleDateString('en-CA')}.json`, JSON.stringify(s), 'application/json')}>Download backup</button>{!meta && <label className="btn grey">Restore a backup<input type="file" accept=".json,application/json" onChange={restore} /></label>}</div></section>
    {file && <Sheet title="Replace this shop?" onClose={() => setFile(null)}><p>The backup is for <b>{file.shop.name}</b>, with {file.products.length} products and {file.sales.length} sales. It will replace everything on this device now. This cannot be undone.</p><button className="btn red full tall" onClick={async () => { try { await replaceShop(file); location.reload() } catch (e) { say(e.message) } }}>Replace everything</button></Sheet>}
  </>
}

function InstallCard() {
  const { prompt, installed } = useInstall()
  return <section className="card"><h2>{installed ? 'Paynote is installed here' : 'Install Paynote on this device'}</h2><p className="pad">{installed ? 'Put it on another phone, tablet or computer from the install page.' : 'It opens from its own icon like any other app. It works on Android, iPhone, iPad and computers.'}</p><div className="trio">{prompt && !installed && <button className="btn yellow" onClick={install}>Install now</button>}<a className="btn grey" href="/install">{installed ? 'Open the install page' : 'Show me how'}</a></div></section>
}

function VersionCard() {
  const newer = useUpdate(), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false)
  async function look() {
    setBusy(true); setMsg('')
    try { setMsg(await check(true) ? 'A new version is downloading. It will be ready in a moment.' : 'You have the newest version.') } catch { setMsg('Could not check. Connect to the internet and try again.') }
    setBusy(false)
  }
  return <section className="card"><h2>{newer ? 'A new version is ready' : 'Paynote updates itself'}</h2><p className="pad">{newer ? 'Updating takes a few seconds. Your shop and any open sale stay as they are.' : 'New versions arrive over the internet, so nobody has to install it again.'} You have the version from {built.toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}.</p>
    {newer ? <button className="btn yellow" onClick={applyUpdate}>Update now</button> : <button className="btn grey" disabled={busy} onClick={look}>{busy ? 'Checking…' : 'Check for updates'}</button>}{msg && !newer && <p className="told" role="status">{msg}</p>}</section>
}

function Link({ s, me, say }) {
  const { meta, online } = useStore(), ok = meta && !meta.removed
  const [l, setL] = useState(null), [slug, setSlug] = useState('')
  useEffect(() => { if (ok) api('link', null, meta.token).then((r) => { setL(r); setSlug(r.slug ?? c.slugFor(s.shop.name)) }, () => {}) }, [!!ok, online])
  const save = async (on) => { try { const r = await api('link', { by: me.id, slug: slug.trim(), on }, meta.token); setL(r); say(on ? 'Your link is open' : 'Your link is closed') } catch (e) { say(e.message) } }
  if (!ok) return <section className="card"><h2>Shop link for customers</h2><p>Customers can fill a basket at home and collect it packed. Create your account first, then turn the link on here.</p></section>
  const url = l?.slug && `${location.origin}/${l.slug}`
  return <section className="card"><h2>Shop link for customers</h2><p className="pad">Customers open it, fill a basket at home and send it. You pack it, and they pay at the shop. They see names, photos, prices and whether something is sold out. They never see your cost or how many you have.</p>
    {l?.on && <div className="share"><Qr text={url} label="QR code for your shop link" /><div><b className="url">{url.replace(/^https?:\/\//, '')}</b><p>Print the code for your door or send the link.</p><div className="trio"><a className="btn yellow" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`Shop from home at ${s.shop.name}. Fill your basket here and collect it packed: ${url}`)}`}>Share on WhatsApp</a><button className="btn grey" onClick={() => navigator.clipboard.writeText(url).then(() => say('Link copied'), () => say('Could not copy. Press and hold the link instead.'))}>Copy link</button><a className="btn grey" href={url} target="_blank" rel="noopener">Open it</a></div></div></div>}
    {l ? <form onSubmit={(e) => { e.preventDefault(); save(true) }}><Field label={`Your link: ${location.host}/`} id="slug" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/\s+/g, '-'))} maxLength={40} hint="Small letters, numbers and dashes. Changing it stops the old link from working." /><div className="trio"><button className="btn">{l.on ? 'Save link' : 'Turn on the link'}</button>{l.on && <button type="button" className="btn grey" onClick={() => save(false)}>Turn it off</button>}</div></form> : <p>Connect to the internet to change the link.</p>}</section>
}

function Online({ s, say }) {
  const { meta, waiting, online } = useStore()
  const [server, setServer] = useState(null), [f, setF] = useState({ email: '', password: '', device: 'Main till' }), [busy, setBusy] = useState(false), [list, setList] = useState([]), [drop, setDrop] = useState(null), [wipe, setWipe] = useState(false), [pw, setPw] = useState(''), [sec, setSec] = useState(''), [code, setCode] = useState(''), [next, setNext] = useState('')
  useEffect(() => { if (!meta) hasServer().then(setServer) }, [meta])
  const devices = () => api('devices', null, getMeta().token).then((r) => setList(r.devices), () => {})
  useEffect(() => { if (meta && !meta.removed) devices() }, [!!meta, online])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  if (!meta) return <section className="card dark"><h2>{server === false ? 'Everything is saved on this device only' : 'Create your account'}</h2><p>{server ? 'It keeps this shop safe if the device is lost. You can also log in on other tills and watch sales from your own phone.' : 'Connect to the internet to create your account. Selling still works.'}</p>
    {server && <form className="ondark" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await goOnline({ ...f, email: f.email.trim() }); say('Account created. Check your email for the code.') } catch (err) { say(err.message) } setBusy(false) }}><Field label="Email" id="oe" type="email" autoComplete="email" value={f.email} onChange={set('email')} required /><Field label="Password, 10 characters or more" id="op" type="password" autoComplete="new-password" minLength={10} value={f.password} onChange={set('password')} required /><Field label="Name for this device" id="od" value={f.device} onChange={set('device')} required maxLength={60} /><button className="btn yellow full tall" disabled={busy}>{busy ? 'Uploading your shop…' : 'Create account'}</button></form>}</section>
  return <section className="card"><h2>Your account</h2>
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
