import { useEffect, useMemo, useRef, useState } from 'react'
import * as c from './core.js'
import { act, claim, recall, remember, useStore } from './store.js'
import { Field, I, Icon, Keypad, Liquid, Photo, Scanner, Sheet, SplitPay, Stepper, Tabs, Logo, Money } from './ui.jsx'
import { coins, jelly, slosh, splash, toss } from './motion.js'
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
  const [asking, setAsking] = useState(false)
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

  // The basket never holds more than the shop has. Returns false, and says why, when nothing more can be added.
  const setQty = (p, want) => {
    const most = c.canSell(p)
    setSale((x) => {
      const now = x.cart.find((l) => l[0] === p.id)?.[1] ?? 0, v = Math.min(most, Math.round(want(now) * 1000) / 1000)
      if (v <= 0) return { ...x, cart: x.cart.filter((l) => l[0] !== p.id) }
      return { ...x, cart: now ? x.cart.map((l) => (l[0] === p.id ? [p.id, v] : l)) : [[p.id, v], ...x.cart] }
    })
    const had = cart.find((l) => l[0] === p.id)?.[1] ?? 0, asked = want(had)
    if (asked > most) say(c.tooMany(p))
    return asked <= most || most > had
  }
  const bump = (p, d) => setQty(p, (n) => (n ? n + d * c.step(p) : Math.max(0, d)))
  const add = (p, e) => {
    if (!bump(p, 1)) return
    const tile = e?.currentTarget; slosh(tile?.querySelector('.liquid svg'))
    const from = (tile?.querySelector('img') ?? tile)?.getBoundingClientRect(), to = side.current
    toss(p.img, from, to?.getBoundingClientRect(), () => jelly(to?.querySelector('.paybtn') ?? to))
  }
  const bring = (o) => {
    if (cart.length) return say('Pause or finish the current sale first')
    setSale({ cart: o.lines.map((l) => [l.pid, l.qty]), customerId: null, discount: 0, orderId: o.id }); setUi('')
    const gone = o.lines.filter((l) => !s.products.some((p) => p.id === l.pid)).length
    say(gone ? `Order ${o.code}: ${gone} product${gone > 1 ? 's are' : ' is'} no longer sold` : `Order ${o.code} for ${o.name}`)
  }
  const setOrder = (o, status) => act('order', { id: o.id, status }, { by: me.id }).catch((e) => say(e.message))
  const code = (v) => {
    const k = /^PAYNOTE:([A-Z0-9]{4})$/.exec(v.trim())?.[1]
    if (k) { const o = orders.find((x) => x.code === k); if (o) bring(o); else say(`No open order has the code ${k}`); return !!o }
    const p = s.products.find((x) => x.barcode && x.barcode === v.trim())
    if (p) { if (bump(p, 1)) say(`${p.name} added`) } else say('No product has that barcode yet')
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
    else if (found[0] && bump(found[0], 1)) say(`${found[0].name} added`)
    setQ('')
  }
  async function hold() {
    try { await act('hold', { cart, customerId: sale.customerId, discount: sale.discount, ...(sale.orderId ? { orderId: sale.orderId } : {}) }, { by: me.id }) } catch (e) { return say(e.message) }
    setSale(empty); setBasket(false); say('Sale paused. Tap Paused at the top to bring it back.')
  }
  async function toPay() {
    if (asking) return
    setAsking(true)
    try { await claim(cart); setUi('pay') } catch (e) { say(e.message) }
    setAsking(false)
  }
  const basketView = (
    <Basket {...{ till, s, sale, setSale, cart, t, customer, bump, setQty, setUi, hold, asking }} onPay={toPay} />
  )
  const allowed = c.can(me.role, 'sell') === 'yes'
  if (!allowed) return <main className="page"><h1>Sell</h1><p>{me.role}s cannot sell. Ask the owner to change your role.</p><button className="btn" onClick={() => go('today')}>Go to Home</button></main>

  return (
    <div className="till">
      <main>
        <header className="bar">
          <h1><Logo />Paynote</h1>
          {!meta && c.can(me.role, 'staff') === 'yes' && <button className="pill on acct" onClick={() => go('settings')}>Create account</button>}
          <button className="pill" onClick={() => go('today')}><Icon d={I.home} s={20} />Home</button>
          <button className="pill who" onClick={lock}><b>{me.name[0].toUpperCase()}</b>{me.name.split(' ')[0]}<Icon d={I.lock} s={18} /></button>
          {s.held.length > 0 && <button className="pill" onClick={() => setUi('held')}>Paused<em>{s.held.length}</em></button>}
          {(meta || orders.length > 0) && <button className={'pill' + (orders.some((o) => o.status === 'new') ? ' on' : '')} onClick={() => setUi('orders')}>Orders<em>{orders.length}</em></button>}
        </header>
        <div className="find">
          <label className="search"><Icon d={I.scan} /><input id="find" ref={search} aria-label="Scan a barcode or search" placeholder="Scan or type a product" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={enter} autoComplete="off" /></label>
          <button className="scan" aria-label="Scan with the camera" onClick={() => setUi('scan')}><Icon d={I.scan} s={26} /></button>
        </div>
        {cats.length > 1 && <Tabs items={cats} value={cat} onChange={setCat} label="Category" />}
        <div className="tiles">
          {found.map((p) => {
            const n = cart.find((l) => l[0] === p.id)?.[1]
            return (
              <button key={p.id} className={'tile' + (c.canSell(p) ? '' : ' none')} onClick={(e) => add(p, e)}>
                <span className="fill" style={{ color: p.tint }}><Liquid level={p.stock / p.full} color={p.tint} h={12} moving={false} /></span>
                {p.img ? <img src={p.img} alt="" /> : <b className="letter">{p.name[0].toUpperCase()}</b>}
                <span className="t"><span>{p.name}</span><strong>{c.naira(p.price)}</strong> {p.unit === 'each' ? '' : `per ${p.unit}`}</span>
                {n && <em className="n">{n}</em>}
                {c.isLow(p) && <em className="low">{p.stock > 0 ? `${p.stock} left` : 'None left'}</em>}
              </button>
            )
          })}
        </div>
        {!found.length && <div className="blank"><h2>{s.products.length ? 'No product matches that' : 'Your shelves are empty'}</h2><p>{s.products.length ? 'Check the spelling, or add it in Products.' : 'Add your first product, then sell it here.'}</p>{c.can(me.role, 'products') === 'yes' && <button className="btn" onClick={() => go('stock')}>Open Products</button>}</div>}
      </main>
      <aside className="side" ref={side} aria-label="Current sale">{basketView}</aside>
      <button className="mini" ref={(n) => { if (n?.offsetWidth) side.current = n }} onClick={() => setBasket(true)}><span>{cart.length ? `${cart.length} product${cart.length > 1 ? 's' : ''}` : 'Empty basket'}</span><strong><Money v={t.total} /></strong></button>

      {basket && <Sheet title="Basket" onClose={() => setBasket(false)}><div className="in-sheet">{basketView}</div></Sheet>}
      {ui === 'scan' && <Scanner onClose={() => setUi('')} onCode={(v) => { code(v); setUi('') }} />}
      {ui === 'orders' && <Sheet title="Orders from customers" onClose={() => setUi('')}>
        {!orders.length && <div className="blank"><h2>No orders waiting</h2><p>Share your shop link from Settings and orders appear here.</p></div>}
        {orders.map((o) => <article className="order" key={o.id}><header><b className="code">{o.code}</b><span className="g"><b>{o.name}</b><small>{new Date(o.at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}, <a href={`tel:${o.phone}`}>{o.phone}</a></small></span><strong>{c.naira(o.total)}</strong></header>
          <ul>{o.lines.map((l) => <li key={l.pid}>{l.qty}{l.unit === 'kg' ? ' kg' : ' ×'} {l.name}</li>)}</ul>{o.note && <p><b>Note:</b> {o.note}</p>}
          <div className="trio"><button className="btn small" onClick={() => bring(o)}>Sell this</button>{o.status === 'new' ? <button className="btn yellow small" onClick={() => setOrder(o, 'ready')}>Packed</button> : <span className="btn small grey" role="status">Ready ✓</span>}<button className="btn grey small" onClick={() => (sure === o.id ? setOrder(o, 'cancelled') : setSure(o.id))}>{sure === o.id ? 'Tap to cancel' : 'Cancel'}</button></div></article>)}
      </Sheet>}
      {ui === 'held' && <Sheet title="Paused sales" onClose={() => setUi('')}>
        {!s.held.length && <p>No paused sales.</p>}
        {s.held.map((h) => <div className="rowline" key={h.id}><span><b>{c.naira(c.totals(s, h.cart, h).total)}</b><small>{h.cart.length} products, paused by {h.by} at {new Date(h.at).toLocaleTimeString('en-GB', { timeStyle: 'short' })}</small></span>
          <button className="btn small" onClick={async () => {
            if (cart.length) return say('Pause or finish the current sale first')
            try { await act('unhold', { id: h.id }, { by: me.id }) } catch (e) { return say(e.message) }
            setSale({ cart: h.cart, customerId: h.customerId ?? null, discount: h.discount ?? 0, orderId: h.orderId }); setUi('')
          }}>Continue</button></div>)}
      </Sheet>}
      {ui === 'customer' && <PickCustomer {...{ s, me, say }} onClose={() => setUi('')} onPick={(id) => { setSale((x) => ({ ...x, customerId: id })); setUi('') }} />}
      {ui === 'discount' && <Discount max={t.sub} now={sale.discount} onClose={() => setUi('')} onSet={(v) => { setUi(''); approve('discount', `Discount of ${c.naira(v)}`, (boss) => setSale((x) => ({ ...x, discount: v, boss: boss.id }))) }} />}
      {ui === 'pay' && <Pay {...{ s, me, say, cart, sale, t, customer, till }} onClose={() => setUi('')} onDone={() => { setSale(empty); setBasket(false) }} />}
    </div>
  )
}

function Tick() {
  const ref = useRef(null)
  useEffect(() => { const t = setTimeout(() => { const r = ref.current?.getBoundingClientRect(); if (r) splash(r.left + r.width / 2, r.top + r.height / 2, ['#ffc91f', '#14181a', '#8fd0ec', '#ff9f8f'], 16, 1.5) }, 260); return () => clearTimeout(t) }, [])
  return <span className="tick" ref={ref}><Icon d={I.check} s={42} /></span>
}

function Basket({ till, sale, setSale, cart, t, customer, bump, setQty, setUi, hold, asking, onPay, s }) {
  const none = !cart.length, over = cart.some(([id, n]) => n > c.canSell(s.products.find((x) => x.id === id))), order = s.orders.find((o) => o.id === sale.orderId)
  return (
    <div className="basket">
      <header><div><h2>Receipt {c.saleNo(till, c.nextSeq(s, till))}</h2><small>{none ? 'Empty basket' : order ? `Order ${order.code} for ${order.name}${order.total !== t.sub ? `, was ${c.naira(order.total)}` : ''}` : `${cart.length} product${cart.length > 1 ? 's' : ''}`}</small></div>
        <button className={'pill grey' + (customer ? ' on' : '')} onClick={() => (customer ? setSale((x) => ({ ...x, customerId: null })) : setUi('customer'))}>{customer ? customer.name + ' ✕' : 'Add customer'}</button></header>
      <div className="lines">
        {none && <div className="blank"><h2>Ready for the next customer</h2><p>Scan an item or tap a product.</p></div>}
        {cart.map(([id, n]) => {
          const p = s.products.find((x) => x.id === id)
          return <div className="line" key={id}><Photo p={p} /><span className="g"><b>{p.name}</b><small><Money v={c.lineTotal(p.price, n)} /></small>{n > c.canSell(p) && <small className="warn" role="alert">{c.tooMany(p)}</small>}<button type="button" className="remove" aria-label={`Remove ${p.name}`} onClick={() => setQty(p, () => 0)}>Remove</button></span><Stepper name={p.name} value={p.unit === 'kg' ? <input className="qty" aria-label={`Kilos of ${p.name}`} inputMode="decimal" defaultValue={n} key={n} onBlur={(e) => { const v = c.qtyOf(e.target.value); if (v !== n) setQty(p, () => v); e.target.value = Math.min(v, c.canSell(p)) || n }} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} /> : n} onDec={() => bump(p, -1)} onInc={() => bump(p, 1)} /></div>
        })}
      </div>
      <footer>
        {t.disc > 0 && <><p><span>Subtotal</span><b>{c.naira(t.sub)}</b></p><p><span>Discount</span><b>{c.naira(-t.disc)}</b></p></>}
        {t.vat > 0 && <p className="soft"><span>VAT included</span><span>{c.naira(t.vat)}</span></p>}
        <div className="trio"><button className="btn grey" disabled={none} onClick={hold}>Pause</button><button className="btn grey" disabled={none} onClick={() => (sale.discount ? setSale((x) => ({ ...x, discount: 0, boss: null })) : setUi('discount'))}>{sale.discount ? 'No discount' : 'Discount'}</button><button className="btn grey" disabled={none} onClick={() => setSale(empty)}>Clear</button></div>
        <button className="paybtn" disabled={none || over || asking} onClick={onPay}><span>{over ? 'Not enough stock' : asking ? 'Checking stock…' : 'Take payment'}</span><strong><Money v={t.total} /></strong></button>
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
    {list.slice(0, 30).map((x) => <button key={x.id} className="pick" onClick={() => onPick(x.id)}><b>{x.name}</b><span>{x.owe ? `Owes ${c.naira(x.owe)}` : 'Owes nothing'}</span></button>)}
    {q.trim() && !list.some((x) => x.name.toLowerCase() === q.trim().toLowerCase()) && c.can(me.role, 'customers') === 'yes' && <button className="btn full" onClick={create}>Add “{q.trim()}”</button>}
  </Sheet>
}

function Pay({ s, me, say, cart, sale, t, customer, till, onClose, onDone }) {
  const [m, setM] = useState('Cash')
  const [entry, setEntry] = useState('')
  const [pays, setPays] = useState([])
  const [split, setSplit] = useState(null) // amounts by method, when they pay in more than one way
  const [done, setDone] = useState(null)
  const saving = useRef(false), sold = useRef(false), tank = useRef(null)
  // Money pours from the button into the tank. Credit is a promise, so no coins.
  const show = (from, all) => {
    if ((m === 'Credit' && !split) || !total) return
    // after the next paint, because the sheet changes height when the sale is done
    requestAnimationFrame(() => requestAnimationFrame(() => { const n = tank.current; if (n) coins(from, n.getBoundingClientRect(), all ? 9 : 5, () => slosh(n, 0.7)) }))
  }
  // The goods stay kept while this is open. Leaving without a sale lets the other tills have them again.
  useEffect(() => {
    const t = setInterval(() => { if (!sold.current) claim(cart).catch(() => {}) }, 2 * 60e3)
    return () => { clearInterval(t); if (!sold.current) claim([]) }
  }, [])
  const total = done?.total ?? t.total
  const paid = c.paidSum(pays), left = Math.max(0, total - paid)
  const mix = split && c.splitPays(split, total)
  const given = split ? c.paidSum(mix.pays) : m === 'Cash' ? c.whole(entry) : 0
  const notes = [...new Set([500, 1000, 5000, 10000].map((r) => Math.ceil(left / r) * r))].filter((v) => v > left).slice(0, 3)
  const wave = done ? 1 : total ? (Math.min(total, paid + given) / total) * 0.62 : 0

  async function take(e) {
    if (saving.current) return
    const from = e.currentTarget.getBoundingClientRect()
    // Less cash than the bill: the rest is paid another way.
    if (!split && given && given < left) { setSplit({ Cash: String(given) }); setEntry(''); return }
    const next = split ? mix.pays : total === 0 ? [] : c.addPay([], m, given || left, total)
    saving.current = true
    try {
      sold.current = true
      const op = await act('sale', (x, n) => {
        const d = c.makeSale(x, { cart, pays: next, customerId: sale.customerId, discount: sale.discount, till: n, orderId: sale.orderId })
        if (d.total !== total) throw new Error('A price changed on another screen. Close this and check the basket.')
        return d
      }, { by: me.id, ok: sale.discount && sale.boss !== me.id ? sale.boss : null })
      const saved = { ...op.data, id: op.id, at: op.at, till: op.till, staff: me.name }
      setPays(next); setDone(saved); onDone(); show(from, true)
    } catch (e) { sold.current = false; say(e.message) }
    saving.current = false
  }
  const label = { Cash: given && given < left ? `Pay the other ${c.naira(left - given)} another way` : given > left ? `Finish, give ${c.naira(given - left)} change` : `Received ${c.naira(left)} cash`, Transfer: `Received ${c.naira(left)} transfer`, Card: `Received ${c.naira(left)} by card`, Credit: `${c.naira(left)} to pay later` }[m]

  return (
    <Sheet title={done ? 'Sale complete' : 'How are they paying?'} onClose={onClose} wide>
      <div className="pay">
        <section className="tank" ref={tank}><Liquid level={wave} h={34} />
          <div><span>{done ? (done.change ? 'Change to give back' : 'Paid in full') : split ? (mix.change ? 'Change to give back' : 'Left to pay') : given ? 'Cash given' : 'Left to pay'}</span>{/* change is shown at once, never counted, so nobody hands out a number that is still moving */}<strong>{done?.change ? c.naira(done.change) : <Money v={done ? done.total : split ? mix.change || mix.left : given || left} ms={260} />}</strong></div>
          <div>{(mix && !done ? mix.pays : pays).map((p, i) => <p key={i}><b>{c.payName(p.m)}</b><b>{c.naira(p.a)}</b></p>)}<p><span>Sale total</span><span>{c.naira(total)}</span></p></div></section>
        {done ? <section className="done"><Tick /><h3>{done.change ? `Give ${c.naira(done.change)} change` : 'Payment complete'}</h3><p>Print the receipt or send it to the customer.</p><Receipt shop={s.shop} sale={done} customer={s.customers.find((x) => x.id === done.customerId)} /><button className="btn full tall" onClick={onClose}>Next customer</button></section>
          : <section>
            {split ? <><div className="between"><h3>How much for each?</h3><button type="button" className="plain" onClick={() => { setSplit(null); setM('Cash') }}>Use only one</button></div>
              <SplitPay total={total} amounts={split} onChange={setSplit} later={!!customer} />
              {c.whole(split.Transfer) > 0 && <p className="soft-note">{s.shop.accountNo && <><b>{s.shop.accountNo}</b>, {s.shop.bank}, {s.shop.accountName}. </>}Check your own bank app before you finish.</p>}
              <button className="btn full tall" disabled={!mix.ok} onClick={take}>{mix.ok ? (mix.change ? `Finish, give ${c.naira(mix.change)} change` : 'Finish sale') : `${c.naira(mix.over || mix.left)} ${mix.over ? 'too much' : 'still to pay'}`}</button></> : <>
            <Tabs dark items={c.METHODS} names={c.payName} value={m} onChange={(v) => { setM(v); setEntry('') }} label="Payment method" />
            {total > 0 && <button type="button" className="btn grey full" onClick={() => { setSplit(m === 'Cash' && entry ? { Cash: entry } : {}); setEntry('') }}>Pay two ways, like cash and transfer</button>}
            {m === 'Cash' ? <><div className="notes"><button onClick={() => setEntry(String(left))}>Exact</button>{notes.map((v) => <button key={v} onClick={() => setEntry(String(v))}>{c.naira(v)}</button>)}</div>
              <Keypad onKey={(k) => setEntry(k === '⌫' ? entry.slice(0, -1) : (entry + k).replace(/^0+/, '').slice(0, 9))} /></>
              : <div className="how">
                {m === 'Transfer' && (s.shop.accountNo ? <><span>Customer sends to</span><strong>{s.shop.accountNo}</strong><span>{s.shop.bank}, {s.shop.accountName}</span></> : <><strong>No account saved</strong><span>Add your bank account in Settings so customers see it here.</span></>)}
                {m === 'Transfer' && <p><b>Check your own bank app before you confirm. Don’t trust a screenshot or an SMS on the customer’s phone.</b></p>}
                {m === 'Card' && <><strong>Use your card machine</strong><span>Type {c.naira(left)} on the machine. Confirm here only after it says approved.</span></>}
                {m === 'Credit' && (customer ? <><strong>{customer.name}</strong><span>Owes {c.naira(customer.owe)} of a {c.naira(customer.limit)} limit.</span></> : <><strong>Choose a customer first</strong><span>Close this and tap Add customer, so you know who owes the money.</span></>)}
              </div>}
            <button className="btn full tall" disabled={m === 'Credit' && !customer} onClick={take}>{label}</button></>}
          </section>}
      </div>
    </Sheet>
  )
}
