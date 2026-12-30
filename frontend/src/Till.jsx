import { useEffect, useMemo, useRef, useState } from 'react'
import * as c from './core.js'
import { act, recall, remember, useStore } from './store.js'
import { Field, I, Icon, Keypad, Liquid, Photo, Row, Scanner, Sheet, Stepper, Tabs, Tank } from './ui.jsx'
import { Nav } from './Nav.jsx'
import { Receipt } from './Receipt.jsx'

const empty = { cart: [], customerId: null, discount: 0 }

export function Till({ s, me, say, approve, go, lock }) {
  const { meta } = useStore()
  const till = meta?.till ?? 1
  const orders = s.orders.filter((o) => o.status === 'new' || o.status === 'ready').sort((a, b) => a.at - b.at)
  const [sale, setSale] = useState(() => ({ ...empty, ...recall('sale', empty) }))
  const [q, setQ] = useState('')
  const [cat, setCat] = useState('All')
  const [sure, setSure] = useState('')
  const [ui, setUi] = useState('') // orders, scan, pay, held, customer, discount
  const [basket, setBasket] = useState(false)
  const [flies, setFlies] = useState([])
  const side = useRef(null)
  const search = useRef(null)
  const cats = ['All', ...s.shop.cats]
  const cart = sale.cart.filter(([id]) => s.products.some((p) => p.id === id))
  const t = c.totals(s, cart, sale)
  const customer = s.customers.find((x) => x.id === sale.customerId)

  useEffect(() => {
    remember('sale', sale)
    remember('display', { shop: s.shop.name, lines: t.lines.map((l) => ({ ...l, img: s.products.find((p) => p.id === l.pid)?.img, tint: s.products.find((p) => p.id === l.pid)?.tint })), total: t.total, disc: t.disc })
  }, [sale, s])

  const bump = (p, d) => setSale((x) => {
    const i = x.cart.findIndex((l) => l[0] === p.id)
    const next = x.cart.map((l) => [...l])
    if (i < 0) { if (d > 0) next.unshift([p.id, 1]) } else {
      next[i][1] = Math.round((next[i][1] + d * c.step(p)) * 1000) / 1000
      if (next[i][1] <= 0) next.splice(i, 1)
    }
    return { ...x, cart: next }
  })
  const add = (p, e) => {
    bump(p, 1)
    const from = e?.currentTarget?.getBoundingClientRect(), to = side.current?.getBoundingClientRect()
    if (!from || !p.img || !to?.width || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const f = { k: Math.random(), img: p.img, x: from.left + from.width / 2 - 55, y: from.top + 10 }
    f.dx = to.left + 20 - f.x; f.dy = Math.max(to.top, 0) + 40 - f.y
    setFlies((l) => [...l.slice(-5), f]); setTimeout(() => setFlies((l) => l.filter((x) => x.k !== f.k)), 620)
  }
  const bring = (o) => {
    if (cart.length) return say('Hold or finish the current sale first')
    setSale({ cart: o.lines.map((l) => [l.pid, l.qty]), customerId: null, discount: 0, orderId: o.id }); setUi('')
    const gone = o.lines.filter((l) => !s.products.some((p) => p.id === l.pid)).length
    say(gone ? `Order ${o.code}: ${gone} product${gone > 1 ? 's are' : ' is'} no longer sold` : `Order ${o.code} for ${o.name}`)
  }
  const setOrder = (o, status) => act('order', { id: o.id, status }, { by: me.id }).catch((e) => say(e.message))
  const code = (v) => {
    const k = /^PAYNOTE:([A-Z0-9]{4})$/.exec(v.trim())?.[1]
    if (k) { const o = orders.find((x) => x.code === k); if (o) bring(o); else say(`No open order has the code ${k}`); return !!o }
    const p = s.products.find((x) => x.barcode && x.barcode === v.trim())
    if (p) { bump(p, 1); say(`${p.name} added`) } else say('No product has that barcode yet')
    return !!p
  }
  const found = useMemo(() => {
    const w = q.trim().toLowerCase()
    return s.products.filter((p) => (cat === 'All' || w || p.cat === cat) && (!w || p.name.toLowerCase().includes(w) || p.barcode === w))
  }, [s.products, q, cat])
  const enter = (e) => {
    if (e.key !== 'Enter' || !q.trim()) return
    const typed = orders.find((o) => o.code === q.trim().toUpperCase())
    if (/^\d{6,}$|^PAYNOTE:/.test(q.trim())) code(q)
    else if (typed) bring(typed)
    else if (found[0]) { bump(found[0], 1); say(`${found[0].name} added`) }
    setQ('')
  }
  async function hold() {
    try { await act('hold', { cart, customerId: sale.customerId, discount: sale.discount, ...(sale.orderId ? { orderId: sale.orderId } : {}) }, { by: me.id }) } catch (e) { return say(e.message) }
    setSale(empty); setBasket(false); say('Sale held')
  }
  const basketView = (
    <Basket {...{ s, sale, setSale, cart, t, customer, bump, setUi }} onPay={() => setUi('pay')} />
  )
  const menu = cart.length > 0 && <button type="button" className="round" aria-label="Hold, discount or clear" onClick={() => setUi('menu')}><Icon d={I.more} /></button>
  const held = s.held.length, fresh = orders.some((o) => o.status === 'new'), mine = !meta && c.can(me.role, 'staff') === 'yes'
  return (
    <div className={'till' + (cart.length ? ' busy' : '')}>
      <Nav me={me} at="" go={go} lock={lock} />
      <main>
        <header className="bar"><h1>{s.shop.name}</h1>
          <label className="search"><input id="find" ref={search} aria-label="Scan a barcode or search" placeholder="Scan or type a product" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={enter} autoComplete="off" /><button type="button" className="round" aria-label="Scan with the camera" onClick={() => setUi('scan')}><Icon d={I.scan} s={24} /></button></label>
          <button className="me" onClick={lock} aria-label={`${me.name}, lock the till`}>{me.name[0].toUpperCase()}</button></header>
        {(held > 0 || orders.length > 0 || mine) && <div className="alerts">{orders.length > 0 && <button className={'pill' + (fresh ? ' on' : '')} onClick={() => setUi('orders')}>Orders<em>{orders.length}</em></button>}{held > 0 && <button className="pill" onClick={() => setUi('held')}>Held<em>{held}</em></button>}{mine && <button className="pill" onClick={() => go('account')}>Create account</button>}</div>}
        {cats.length > 1 && <Tabs items={cats} value={cat} onChange={setCat} label="Category" />}
        <div className="tiles">
          {found.map((p) => {
            const n = cart.find((l) => l[0] === p.id)?.[1]
            return (
              <button key={p.id} className="tile" onClick={(e) => add(p, e)}>
                <Liquid level={n ? Math.min(0.72, 0.36 + n * 0.08) : 0} h={26} />
                {p.img ? <img src={p.img} alt="" /> : <b className="letter">{p.name[0].toUpperCase()}</b>}
                <span className="t"><span>{p.name}{c.isLow(p) && <i>, {p.stock > 0 ? `${p.stock} left` : 'none left'}</i>}</span><strong>{c.naira(p.price)}</strong> {p.unit === 'each' ? '' : `a ${p.unit}`}</span>
                {n && <em className="n">{n}</em>}
              </button>
            )
          })}
        </div>
        {!found.length && <div className="blank"><h2>{s.products.length ? 'No product matches that' : 'Your shelves are empty'}</h2><p>{s.products.length ? 'Check the spelling, or add it in Stock.' : 'Add your first product, then sell it here.'}</p>{c.can(me.role, 'products') === 'yes' && <button className="btn" onClick={() => go('stock')}>Open stock</button>}</div>}
      </main>
      <aside className="side" ref={side} aria-label="Current sale"><header><h2>Basket</h2>{menu}</header>{basketView}</aside>
      {cart.length > 0 && <button className="mini" ref={(n) => { if (n?.offsetWidth) side.current = n }} onClick={() => setBasket(true)}><span>{cart.length} product{cart.length > 1 ? 's' : ''}</span><strong>{c.naira(t.total)}</strong></button>}

      {flies.map((f) => <span key={f.k} aria-hidden="true" className="fx" style={{ '--dx': f.dx + 'px', left: f.x, top: f.y }}><img className="fy" src={f.img} alt="" style={{ '--dy': f.dy + 'px' }} /></span>)}
      {basket && <Sheet full title="Basket" extra={menu} onClose={() => setBasket(false)}>{basketView}</Sheet>}
      {ui === 'menu' && <Sheet title={`Sale ${c.saleNo(till, c.nextSeq(s, till))}`} onClose={() => setUi('')}><div className="rows"><Row label="Hold" note="Keep it and serve someone else" onClick={() => { setUi(''); hold() }} /><Row label={sale.discount ? 'Remove the discount' : 'Discount'} note={sale.discount ? c.naira(sale.discount) + ' off now' : 'Take an amount off'} onClick={() => { if (sale.discount) { setSale((x) => ({ ...x, discount: 0, boss: null })); setUi('') } else setUi('discount') }} /><Row warn label="Clear the basket" onClick={() => { setSale(empty); setBasket(false); setUi('') }} /></div></Sheet>}
      {ui === 'scan' && <Scanner onClose={() => setUi('')} onCode={(v) => { code(v); setUi('') }} />}
      {ui === 'orders' && <Sheet title="Orders from customers" onClose={() => setUi('')}>
        {!orders.length && <div className="blank"><h2>No orders waiting</h2><p>Share your shop link from Settings and orders appear here.</p></div>}
        {orders.map((o) => <article className="order" key={o.id}><header><b className="code">{o.code}</b><span className="g"><b>{o.name}</b><small>{new Date(o.at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}, <a href={`tel:${o.phone}`}>{o.phone}</a></small></span><strong>{c.naira(o.total)}</strong></header>
          <ul>{o.lines.map((l) => <li key={l.pid}>{l.qty}{l.unit === 'kg' ? ' kg' : ' ×'} {l.name}</li>)}</ul>{o.note && <p><b>Note:</b> {o.note}</p>}
          <div className="trio"><button className="btn small" onClick={() => bring(o)}>Open on till</button>{o.status === 'new' ? <button className="btn yellow small" onClick={() => setOrder(o, 'ready')}>Packed</button> : <span className="btn small grey" role="status">Ready ✓</span>}<button className="btn grey small" onClick={() => (sure === o.id ? setOrder(o, 'cancelled') : setSure(o.id))}>{sure === o.id ? 'Tap to cancel' : 'Cancel'}</button></div></article>)}
      </Sheet>}
      {ui === 'held' && <Sheet title="Held sales" onClose={() => setUi('')}>
        {!s.held.length && <p>Nothing is on hold.</p>}
        {s.held.map((h) => <div className="rowline" key={h.id}><span><b>{c.naira(c.totals(s, h.cart, h).total)}</b><small>{h.cart.length} products, held by {h.by} at {new Date(h.at).toLocaleTimeString('en-GB', { timeStyle: 'short' })}</small></span>
          <button className="btn small" onClick={async () => {
            if (cart.length) return say('Hold or finish the current sale first')
            try { await act('unhold', { id: h.id }, { by: me.id }) } catch (e) { return say(e.message) }
            setSale({ cart: h.cart, customerId: h.customerId ?? null, discount: h.discount ?? 0, orderId: h.orderId }); setUi('')
          }}>Bring back</button></div>)}
      </Sheet>}
      {ui === 'customer' && <PickCustomer {...{ s, me, say }} onClose={() => setUi('')} onPick={(id) => { setSale((x) => ({ ...x, customerId: id })); setUi('') }} />}
      {ui === 'discount' && <Discount max={t.sub} now={sale.discount} onClose={() => setUi('')} onSet={(v) => { setUi(''); approve('discount', `Discount of ${c.naira(v)}`, (boss) => setSale((x) => ({ ...x, discount: v, boss: boss.id }))) }} />}
      {ui === 'pay' && <Pay {...{ s, me, say, cart, sale, t, customer, till }} onClose={() => setUi('')} onDone={() => { setSale(empty); setBasket(false) }} />}
    </div>
  )
}

function Basket({ sale, setSale, cart, t, customer, bump, setUi, onPay, s }) {
  const none = !cart.length, order = s.orders.find((o) => o.id === sale.orderId)
  return (
    <div className="basket">
      {order && <p className="heads-up"><b>Order {order.code} for {order.name}</b>{order.total !== t.sub && `It was ${c.naira(order.total)} when they sent it.`}</p>}
      <div className="lines">
        {none && <div className="blank"><h2>Ready for the next customer</h2><p>Scan an item or tap a product.</p></div>}
        {cart.map(([id, n]) => {
          const p = s.products.find((x) => x.id === id)
          return <div className="line" key={id}><Photo p={p} /><span className="g"><b>{p.name}</b><small>{c.naira(c.lineTotal(p.price, n))}{n > p.stock ? ', more than you have in stock' : ''}</small></span><Stepper name={p.name} value={p.unit === 'kg' ? <input className="qty" aria-label={`Kilos of ${p.name}`} inputMode="decimal" defaultValue={n} key={n} onBlur={(e) => { const v = c.qtyOf(e.target.value); setSale((x) => ({ ...x, cart: v ? x.cart.map((l) => (l[0] === id ? [id, v] : l)) : x.cart.filter((l) => l[0] !== id) })) }} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} /> : n} onDec={() => bump(p, -1)} onInc={() => bump(p, 1)} /></div>
        })}
        {!none && <button className="who" onClick={() => (customer ? setSale((x) => ({ ...x, customerId: null })) : setUi('customer'))} aria-label={customer ? `Remove ${customer.name}` : undefined}><Icon d={I.people} />{customer ? customer.name : 'Add a customer'}{customer && <Icon d={I.x} s={18} />}</button>}
      </div>
      <footer>
        {t.disc > 0 && <><p><span>Subtotal</span><b>{c.naira(t.sub)}</b></p><p><span>Discount</span><b>{c.naira(-t.disc)}</b></p></>}
        {t.vat > 0 && <p className="soft"><span>VAT included</span><span>{c.naira(t.vat)}</span></p>}
        <button className="paybtn" disabled={none} onClick={onPay}><span>Take payment</span><strong>{c.naira(t.total)}</strong></button>
      </footer>
    </div>
  )
}

function Discount({ max, now, onClose, onSet }) {
  const [v, setV] = useState(now || '')
  return <Sheet title="Give a discount" onClose={onClose}><form onSubmit={(e) => { e.preventDefault(); const a = Math.min(max, c.whole(v)); a && onSet(a) }}><Field label="Amount off, in naira" id="disc" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} autoFocus /><button className="btn full">Take it off</button></form></Sheet>
}

export function PickCustomer({ s, me, say, onClose, onPick }) {
  const [q, setQ] = useState('')
  const list = s.customers.filter((x) => (x.name + x.phone).toLowerCase().includes(q.trim().toLowerCase()))
  async function create() {
    const id = c.uid()
    try { await act('customer', { id, name: q.trim().slice(0, 60), phone: '', limit: 0 }, { by: me.id }) } catch (e) { return say(e.message) }
    say('Customer added'); onPick(id)
  }
  return <Sheet title="Choose a customer" onClose={onClose}>
    <Field label="Name or phone" id="cfind" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
    {list.slice(0, 30).map((x) => <button key={x.id} className="pick" onClick={() => onPick(x.id)}><b>{x.name}</b><span>{x.owe ? `Owes ${c.naira(x.owe)}` : 'Clear'}</span></button>)}
    {q.trim() && !list.some((x) => x.name.toLowerCase() === q.trim().toLowerCase()) && c.can(me.role, 'customers') === 'yes' && <button className="btn full" onClick={create}>Add “{q.trim()}”</button>}
  </Sheet>
}

function Pay({ s, me, say, cart, sale, t, customer, till, onClose, onDone }) {
  const [m, setM] = useState('Cash')
  const [entry, setEntry] = useState('')
  const [pays, setPays] = useState([])
  const [done, setDone] = useState(null)
  const saving = useRef(false)
  const total = done?.total ?? t.total
  const paid = c.paidSum(pays), left = Math.max(0, total - paid)
  const given = m === 'Cash' ? c.whole(entry) : 0
  const notes = [...new Set([500, 1000, 5000, 10000].map((r) => Math.ceil(left / r) * r))].filter((v) => v > left).slice(0, 3)
  const wave = total ? Math.min(total, paid + given) / total : 0

  async function take() {
    if (saving.current) return
    const amount = m === 'Cash' ? given || left : c.whole(entry) || left
    const next = total === 0 ? [] : c.addPay(pays, m, amount, total)
    if (c.paidSum(next) < total) { setPays(next); setEntry(''); return }
    saving.current = true
    try {
      const op = await act('sale', (x, n) => {
        const d = c.makeSale(x, { cart, pays: next, customerId: sale.customerId, discount: sale.discount, till: n, orderId: sale.orderId })
        if (d.total !== total) throw new Error('A price changed on another screen. Close this and check the basket.')
        return d
      }, { by: me.id, ok: sale.discount && sale.boss !== me.id ? sale.boss : null })
      const saved = { ...op.data, id: op.id, at: op.at, till: op.till, staff: me.name }
      setPays(next); setDone(saved); onDone()
    } catch (e) { say(e.message) }
    saving.current = false
  }
  const label = { Cash: given && given < left ? `Take ${c.naira(given)} and split the rest` : `Take ${c.naira(given || left)} cash`, Transfer: `${c.naira(c.whole(entry) || left)} has landed`, Card: `Card paid ${c.naira(c.whole(entry) || left)}`, Credit: `Add ${c.naira(c.whole(entry) || left)} to balance` }[m]

  const short = given < left
  return (
    <Sheet title={done ? '' : 'Take payment'} onClose={onClose} wide full flood={done ? 1 : 0}>
      {done ? <section className="done"><div className="g"><span className="tick"><Icon d={I.check} s={42} /></span><h3>{done.change ? 'Give change' : 'Payment complete'}</h3><strong>{c.naira(done.change || done.total)}</strong><p>Sale {done.no} is saved.</p></div><Receipt shop={s.shop} sale={done} customer={s.customers.find((x) => x.id === done.customerId)} /><button className="btn full tall" onClick={onClose}>Next customer</button></section>
        : <div className="pay">
          <Tank level={wave} label={!given ? (pays.length ? 'Left to pay' : 'To pay') : short ? 'Still to pay' : 'Give change'} value={c.naira(!given ? left : short ? left - given : given - left)} note={given ? `Customer gave ${c.naira(given)} for ${c.naira(left)}` : null}>{pays.map((p, i) => <span key={i}>{p.m} {c.naira(p.a)} taken</span>)}</Tank>
          <section>
            <Tabs center items={c.METHODS} value={m} onChange={(v) => { setM(v); setEntry('') }} label="Payment method" />
            {m === 'Cash' ? <><div className="notes"><button aria-pressed={given === left && given > 0} onClick={() => setEntry(String(left))}>Exact</button>{notes.map((v) => <button key={v} aria-pressed={given === v} onClick={() => setEntry(String(v))}>{c.naira(v)}</button>)}</div>
              <Keypad onKey={(k) => setEntry(k === '⌫' ? entry.slice(0, -1) : (entry + k).replace(/^0+/, '').slice(0, 9))} /></>
              : <div className="how">
                {m === 'Transfer' && (s.shop.accountNo ? <><span>Customer sends to</span><strong>{s.shop.accountNo}</strong><span>{s.shop.bank}, {s.shop.accountName}</span></> : <><strong>No account saved</strong><span>Add your bank account in Settings so customers see it here.</span></>)}
                {m === 'Transfer' && <p><b>Check your own bank app before you confirm. Don’t trust a screenshot or an SMS on the customer’s phone.</b></p>}
                {m === 'Card' && <><strong>Use your card machine</strong><span>Type {c.naira(left)} on the machine. Confirm here only after it says approved.</span></>}
                {m === 'Credit' && (customer ? <><strong>{customer.name}</strong><span>Owes {c.naira(customer.owe)} of a {c.naira(customer.limit)} limit.</span></> : <><strong>Choose a customer first</strong><span>Close this and tap Add a customer, so you know who owes the money.</span></>)}
                <Field label="Amount, if they are splitting the bill" id="part" inputMode="numeric" placeholder={String(left)} value={entry} onChange={(e) => setEntry(e.target.value.replace(/\D/g, ''))} />
              </div>}
            <button className="btn full tall" disabled={m === 'Credit' && !customer} onClick={take}>{label}</button>
          </section>
        </div>}
    </Sheet>
  )
}
