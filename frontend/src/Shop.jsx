import { useEffect, useMemo, useRef, useState } from 'react'
import * as c from './core.js'
import { api, recall, remember } from './store.js'
import { Field, Liquid, Photo, Sheet, Stepper, Tabs, Money } from './ui.jsx'
import { jelly, toss } from './motion.js'
import { Qr } from './Qr.jsx'

// The page a shop shares with its customers. It needs no account and never opens the till's own data.
export function Shop({ slug }) {
  const [d, setD] = useState(null), [err, setErr] = useState('')
  const [cart, setCart] = useState(() => recall('cart-' + slug, {})), [who, setWho] = useState(() => recall('me', { name: '', phone: '' }))
  const [note, setNote] = useState(''), [q, setQ] = useState(''), [cat, setCat] = useState('All'), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [msg, setMsg] = useState('')
  const [mine, setMine] = useState(() => recall('order-' + slug, null)), [view, setView] = useState(!!mine)
  const tryId = useRef(null), bar = useRef(null)
  const load = () => api('s/' + slug).then((r) => { setD(r); document.title = r.shop.name; setErr('') }, (e) => setErr(e.message))
  useEffect(() => { load() }, [slug])
  useEffect(() => { remember('cart-' + slug, cart); tryId.current = null }, [cart])
  useEffect(() => { remember('order-' + slug, mine) }, [mine])
  useEffect(() => {
    if (!mine || !['new', 'ready'].includes(mine.status)) return
    const look = () => document.visibilityState === 'visible' && api(`s/${slug}/orders/${mine.id}`).then(setMine, (e) => { if (e.code === 404) setMine(null) })
    look(); const t = setInterval(look, 15000); document.addEventListener('visibilitychange', look)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', look) }
  }, [mine?.id, mine?.status])

  const lines = useMemo(() => (d ? Object.entries(cart).map(([id, n]) => ({ p: d.products.find((x) => x.id === id), n })).filter((l) => l.p?.inStock && l.n > 0) : []), [d, cart])
  const total = lines.reduce((a, l) => a + c.lineTotal(l.p.price, l.n), 0)
  const bump = (p, k) => setCart((x) => { const n = x[p.id] ? Math.round((x[p.id] + k * c.step(p)) * 100) / 100 : 1, y = { ...x }; if (n > 0) y[p.id] = n; else delete y[p.id]; return y })
  async function send(e) {
    e.preventDefault()
    if (busy) return
    setBusy(true); setMsg(''); remember('me', who)
    tryId.current ??= crypto.randomUUID() // the same id on a retry, so a weak connection cannot order twice
    try {
      const o = await api(`s/${slug}/orders`, { id: tryId.current, name: who.name.trim(), phone: who.phone.trim(), note: note.trim(), lines: lines.map((l) => ({ pid: l.p.id, qty: l.n })) })
      setMine(o); setCart({}); setNote(''); setOpen(false); setView(true); scrollTo(0, 0)
    } catch (x) { setMsg(x.message); if (x.code === 409) load() }
    setBusy(false)
  }

  if (err && !d) return <main className="page"><h1>{/not open/.test(err) ? 'This shop link is not open' : 'Could not open the shop'}</h1><p>{/not open/.test(err) ? 'Ask the shop for its new link.' : err}</p><button className="btn" onClick={load}>Try again</button></main>
  if (!d) return <main className="page"><h1>Opening the shop…</h1></main>

  if (view && mine) {
    const at = { new: 0.45, ready: 0.8, done: 1, cancelled: 0 }[mine.status]
    return <div className="setup"><Liquid level={at} h={60} /><main className="ticket"><p className="brand">{d.shop.name}</p>
      <h1>{{ new: 'The shop has your order', ready: 'Packed and ready for you', done: 'Paid. Thank you!', cancelled: 'This order was cancelled' }[mine.status]}</h1>
      {['new', 'ready'].includes(mine.status) && <><p>{mine.status === 'new' ? 'You can come now, or wait here until it says ready.' : 'Come to the counter whenever you like.'} Show this code to the cashier.</p><Qr text={'PAYNOTE:' + mine.code} label={`Order code ${mine.code}`} /><strong className="code">{mine.code}</strong></>}
      <section className="card">{mine.lines.map((l) => <p className="kv" key={l.pid}><span>{l.name} × {l.qty}{l.unit === 'kg' ? ' kg' : ''}</span><b>{c.naira(l.sum)}</b></p>)}<p className="kv sum"><span>Total to pay at the shop</span><b>{c.naira(mine.total)}</b></p></section>
      <button className="btn full tall" onClick={() => { if (['done', 'cancelled'].includes(mine.status)) setMine(null); setView(false) }}>{['done', 'cancelled'].includes(mine.status) ? 'Shop again' : 'Back to the shop'}</button></main></div>
  }

  const w = q.trim().toLowerCase(), cats = ['All', ...d.shop.cats.filter((x) => d.products.some((p) => p.cat === x))]
  const list = d.products.filter((p) => (cat === 'All' || w || p.cat === cat) && (!w || p.name.toLowerCase().includes(w))).sort((a, b) => b.inStock - a.inStock)
  return <div className="till store"><main>
    <header className="front"><h1>{d.shop.name}</h1><p>Fill your basket at home. Pay when you come.{d.shop.address && <><br />{d.shop.address}</>}</p>{mine && ['new', 'ready'].includes(mine.status) && <button className="btn" onClick={() => setView(true)}>Order {mine.code}: {mine.status === 'ready' ? 'ready' : 'sent'}</button>}</header>
    <label className="search"><input id="sq" aria-label="Search the shop" placeholder="What do you need?" value={q} onChange={(e) => setQ(e.target.value)} /></label>
    {cats.length > 2 && <Tabs items={cats} value={cat} onChange={setCat} label="Category" />}
    <div className="tiles">{list.map((p) => { const n = cart[p.id]; return <article key={p.id} className={'tile item' + (p.inStock ? '' : ' out')} style={{ background: p.tint }}><button className="face-btn" disabled={!p.inStock} aria-label={`Add ${p.name}`} onClick={(e) => { bump(p, 1); toss(p.img, e.currentTarget.querySelector('img')?.getBoundingClientRect(), bar.current?.getBoundingClientRect(), () => jelly(bar.current)) }}>{p.img ? <img src={p.img} alt="" loading="lazy" /> : <b className="letter">{p.name[0].toUpperCase()}</b>}<span className="t"><span>{p.name}</span><strong>{c.naira(p.price)}</strong> {p.unit === 'each' ? '' : `per ${p.unit}`}</span></button>{!p.inStock ? <em className="low">Sold out</em> : n ? <Stepper name={p.name} value={n} onDec={() => bump(p, -1)} onInc={() => bump(p, 1)} /> : null}</article> })}</div>
    {!list.length && <div className="blank"><h2>{d.products.length ? 'Nothing matches that' : 'The shop has not added products yet'}</h2></div>}</main>
    <button className="mini always" ref={bar} disabled={!lines.length} onClick={() => setOpen(true)}><span>{lines.length ? `${lines.length} in your basket` : 'Your basket is empty'}</span><strong><Money v={total} /></strong></button>
    {open && <Sheet title="Your basket" onClose={() => setOpen(false)}>{lines.map(({ p, n }) => <div className="line" key={p.id}><Photo p={p} /><span className="g"><b>{p.name}</b><small>{c.naira(c.lineTotal(p.price, n))}</small></span><Stepper name={p.name} value={n} onDec={() => bump(p, -1)} onInc={() => bump(p, 1)} /></div>)}
      <p className="kv sum"><span>Total</span><b>{c.naira(total)}</b></p>
      <form onSubmit={send}><Field label="Your name" id="wn" autoComplete="name" value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} required maxLength={60} /><Field label="Phone, so the shop can reach you" id="wp" type="tel" autoComplete="tel" pattern="[+0-9 \(\)\-]{7,24}" title="A phone number" value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} required maxLength={24} /><Field label="Anything the shop should know?" id="wo" placeholder="For example, ripe bananas please" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />{msg && <p className="warn" role="alert">{msg}</p>}<button className="btn full tall" disabled={busy || !lines.length}>{busy ? 'Sending…' : 'Send to the shop'}</button><p className="soft">You pay at the shop, so no money is taken here. The shop confirms the final weight and price.</p></form></Sheet>}</div>
}
