import '@fontsource-variable/plus-jakarta-sans'
import './styles.css'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import * as c from './core.js'
import { api, getMeta, hashPin, hasServer, joinShop, listenForProblems, load, newSalt, sendReset, startShop, sync, useStore } from './store.js'
import { Field, Liquid, PinPad, Sheet, Tabs, Logo } from './ui.jsx'
import { Till } from './Till.jsx'
import { Display } from './Display.jsx'
import { Shop } from './Shop.jsx'
import { Install } from './Install.jsx'
import { apart, useInstall } from './install.js'
import * as O from './Office.jsx'

const PAGES = [['today', 'Today', O.Today], ['sales', 'Sales', O.Sales, 'sell'], ['stock', 'Stock', O.Stock], ['deliveries', 'Deliveries', O.Deliveries, 'receive'], ['customers', 'Customers', O.Customers, 'customers'], ['cashup', 'Cash-up', O.CashUp, 'cashup'], ['staff', 'Staff', O.Staff, 'staff'], ['settings', 'Settings', O.Settings, 'staff']]
const useHash = () => { const [h, set] = useState(location.hash.slice(1)); useEffect(() => { const f = () => set(location.hash.slice(1)); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, []); return h }

function Setup({ say }) {
  const [server, setServer] = useState(false), [join, setJoin] = useState(false)
  useEffect(() => { hasServer().then(setServer) }, [])
  const [step, setStep] = useState(0), [f, setF] = useState({ shopName: '', kind: 'Supermarket', name: '', pin: '', pin2: '' })
  const set = (k) => (e) => setF({ ...f, [k]: k.startsWith('pin') ? e.target.value.replace(/\D/g, '') : e.target.value })
  async function finish(sample) {
    const salt = newSalt()
    const owner = { name: f.name.trim(), salt, hash: await hashPin(f.pin, salt) }
    navigator.storage?.persist?.()
    try { await startShop(c.newState({ shopName: f.shopName.trim(), kind: f.kind, owner, sample })) } catch (e) { say(e.message) }
  }
  const next = (e) => {
    e.preventDefault()
    if (step === 1 && !/^\d{4}$/.test(f.pin)) return say('Choose 4 digits')
    if (step === 1 && f.pin !== f.pin2) return say('The two PINs are different')
    setStep(step + 1)
  }
  const { installed } = useInstall()
  if (join === 'forgot') return <Forgot back={() => setJoin(true)} />
  if (join) return <Join forgot={() => setJoin('forgot')} say={say} back={() => setJoin(false)} />
  return <div className="setup"><Liquid level={0.3 + step * 0.1} h={60} /><form onSubmit={next}>
    <p className="brand"><Logo />Paynote</p>
    {step === 0 && <><h1>The till for your shop</h1><p>Sell, track stock, give receipts and cash up. It works with no internet.</p><Field label="Shop name" id="u1" value={f.shopName} onChange={set('shopName')} required maxLength={60} /><div className="kinds" role="group" aria-label="Kind of shop">{Object.keys(c.KINDS).map((k) => <button type="button" key={k} aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{k}</button>)}</div><button className="btn full tall">Continue</button>{server && <button type="button" className="btn white full" onClick={() => setJoin(true)}>I already have a shop</button>}{!installed && <a className="plain" href="/install">{apart ? 'Install the app first, then set up inside it' : 'Install Paynote on this device'}</a>}</>}
    {step === 1 && <><h1>Who owns {f.shopName}?</h1><p>You will use this PIN to open the till. Write it down. You can only replace a lost PIN after you put the shop online.</p><Field label="Your name" id="u2" value={f.name} onChange={set('name')} required maxLength={40} /><div className="two"><Field label="PIN, 4 digits" id="u3" type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={f.pin} onChange={set('pin')} /><Field label="PIN again" id="u4" type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={f.pin2} onChange={set('pin2')} /></div><button className="btn full tall">Continue</button></>}
    {step === 2 && <><h1>What is on your shelves?</h1><p>Sample fruit and vegetables let you try everything first. You can remove them later.</p><button type="button" className="btn full tall" onClick={() => finish(true)}>Try it with samples</button><button type="button" className="btn white full tall" onClick={() => finish(false)}>Start with an empty shop</button></>}
  </form></div>
}

function Forgot({ back }) {
  const [email, setEmail] = useState(''), [sent, setSent] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const go = async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { await sendReset(email); setSent(true) } catch (x) { setErr(x.message) } setBusy(false) }
  return <div className="setup"><Liquid level={sent ? 0.5 : 0.34} h={60} /><form onSubmit={go}><p className="brand"><Logo />Paynote</p>
    {sent ? <><h1>Check your email</h1><p>If <b>{email.trim()}</b> is a confirmed Paynote account, a link is on its way. It works once, for 30 minutes. Look in spam too.</p><p>Never confirmed your email? Contact Paynote and we will help you.</p><button type="button" className="btn full tall" onClick={() => setSent(false)}>Try another email</button></>
      : <><h1>Forgot your password?</h1><p>We email you a link to choose a new one.</p><Field label="Email of your account" id="fe" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />{err && <p className="warn" role="alert">{err}</p>}<button className="btn full tall" disabled={busy}>{busy ? 'Sending…' : 'Email me a link'}</button></>}
    <button type="button" className="btn white full" onClick={back}>Back</button></form></div>
}

// Opened from the email. The secret is taken out of the address bar straight away.
function Reset({ token }) {
  const [next, setNext] = useState(''), [done, setDone] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { history.replaceState(null, '', '/') }, [])
  const go = async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { setDone((await api('password/reset', { token, next })).email) } catch (x) { setErr(x.message) } setBusy(false) }
  return <div className="setup"><Liquid level={done ? 0.5 : 0.34} h={60} /><form onSubmit={go}><p className="brand"><Logo />Paynote</p>
    {done ? <><h1>Password changed</h1><p>Your tills keep working. Use the new password for <b>{done}</b> when you add a device.</p><button type="button" className="btn full tall" onClick={() => location.reload()}>Open Paynote</button></>
      : <><h1>Choose a new password</h1><Field label="New password, 10 characters or more" id="fn" type="password" autoComplete="new-password" minLength={10} value={next} onChange={(e) => setNext(e.target.value)} required />{err && <p className="warn" role="alert">{err}</p>}<button className="btn full tall" disabled={busy}>Save new password</button>{err && <button type="button" className="btn white full" onClick={() => location.reload()}>Open Paynote</button>}</>}</form></div>
}

function Join({ say, back, forgot }) {
  const [f, setF] = useState({ email: '', password: '', device: 'My phone' }), [shops, setShops] = useState(null), [busy, setBusy] = useState(false)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const go = async (shopId) => { setBusy(true); try { setShops(await joinShop({ ...f, email: f.email.trim(), shopId })); navigator.storage?.persist?.() } catch (e) { say(e.message) } setBusy(false) }
  return <div className="setup"><Liquid level={busy ? 0.5 : 0.34} h={60} /><form onSubmit={(e) => { e.preventDefault(); go() }}><p className="brand"><Logo />Paynote</p>
    {shops ? <><h1>Which shop?</h1>{shops.map((x) => <button type="button" key={x.id} className="btn full tall" disabled={busy} onClick={() => go(x.id)}>{x.name}</button>)}</> : <><h1>Open your shop here</h1><p>Sign in with the owner’s account. After that, staff use their own PINs.</p><Field label="Email" id="je" type="email" autoComplete="email" value={f.email} onChange={set('email')} required /><Field label="Password" id="jp" type="password" autoComplete="current-password" value={f.password} onChange={set('password')} required /><Field label="Name for this device" id="jd" value={f.device} onChange={set('device')} required maxLength={60} /><button className="btn full tall" disabled={busy}>{busy ? 'Bringing in your shop…' : 'Open shop'}</button><button type="button" className="plain" onClick={forgot}>Forgot password?</button></>}
    <button type="button" className="btn white full" onClick={back}>Back</button></form></div>
}

function NewPin({ p, onClose, say }) {
  const [f, setF] = useState({ password: '', pin: '', pin2: '' }), [busy, setBusy] = useState(false)
  const digits = (k) => (e) => setF({ ...f, [k]: e.target.value.replace(/\D/g, '') })
  async function save(e) {
    e.preventDefault()
    if (!/^\d{4}$/.test(f.pin)) return say('Choose 4 digits')
    if (f.pin !== f.pin2) return say('The two PINs are different')
    setBusy(true)
    try { const m = getMeta(), salt = newSalt(); await api('owner-pin', { email: m.email, password: f.password, staff: p.id, salt, hash: await hashPin(f.pin, salt) }, m.token); await sync(); say('New PIN saved'); onClose() } catch (x) { say(x.message) }
    setBusy(false)
  }
  return <Sheet title="Choose a new PIN" onClose={onClose}><form onSubmit={save}><p>Type the password of your online account to prove it is you.</p><Field label="Account password" id="lp" type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} required /><div className="two"><Field label="New PIN" id="l1" type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={f.pin} onChange={digits('pin')} /><Field label="PIN again" id="l2" type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={f.pin2} onChange={digits('pin2')} /></div><button className="btn full tall" disabled={busy}>Save new PIN</button></form></Sheet>
}

function Lock({ s, onIn, say, online }) {
  const [lost, setLost] = useState(false)
  const people = s.staff.filter((x) => x.active)
  const [who, setWho] = useState(people.length === 1 ? people[0].id : null)
  const p = people.find((x) => x.id === who)
  return <div className="lock"><h1>{p ? `Hello, ${p.name.split(' ')[0]}` : s.shop.name}</h1><p>{p ? 'Enter your PIN' : 'Who is working?'}</p>
    {p ? <>{!lost && <PinPad key={p.id + p.hash} big people={[p]} onOk={onIn} />}<button className="plain" onClick={() => (p.role !== 'Owner' ? say('Ask the owner to give you a new PIN in Staff') : online ? setLost(true) : say('This shop is not online, so a lost PIN cannot be replaced'))}>Forgot PIN?</button>{lost && <NewPin p={p} say={say} onClose={() => setLost(false)} />}{people.length > 1 && <button className="btn grey" onClick={() => setWho(null)}>Someone else</button>}</> : <div className="faces">{people.map((x) => <button key={x.id} onClick={() => setWho(x.id)}><b>{x.name[0].toUpperCase()}</b>{x.name}</button>)}</div>}</div>
}

function App() {
  const { shop: s, ready, meta, waiting, online } = useStore(), hash = useHash()
  const [meId, setMe] = useState(null), [ask, setAsk] = useState(null), [msg, setMsg] = useState(''), [bad, setBad] = useState('')
  const toast = useRef(null), timer = useRef(0)
  useEffect(() => { load().catch(() => setBad('Paynote could not open its storage. Private browsing blocks it, so open paynote.site in a normal window.')) }, [])
  useEffect(() => { listenForProblems((l) => say(l.length > 1 ? `${l.length} changes were refused. ${l[0]}` : `The server refused a change. ${l[0]}`)) }, [])
  const say = (t) => {
    setMsg(t); clearTimeout(timer.current)
    const n = toast.current
    try { n.hidePopover() } catch { /* not open */ }
    try { n.showPopover() } catch { /* old browser */ }
    timer.current = setTimeout(() => { try { n.hidePopover() } catch { /* closed */ } setMsg('') }, 3200)
  }
  const known = useRef(null), orders = s?.orders
  useEffect(() => {
    if (!orders) return
    const fresh = orders.filter((o) => o.status === 'new'), before = known.current
    known.current = new Set(orders.map((o) => o.id))
    const one = before && fresh.find((o) => !before.has(o.id))
    if (one) { say(`New order ${one.code} from ${one.name}, ${c.naira(one.total)}`); navigator.vibrate?.(200) }
  }, [orders])
  const go = (h) => { location.hash = h; scrollTo(0, 0) }
  const me = s?.staff.find((x) => x.id === meId && x.active)
  const approve = (action, title, then) => {
    const r = c.can(me.role, action)
    if (r === 'yes') return then(me)
    if (r === 'ask') setAsk({ title, then, people: s.staff.filter((x) => x.active && c.can(x.role, action) === 'yes') })
    else say('Your role cannot do that')
  }
  if (hash === 'display') return <Display />
  let view
  if (bad) view = <main className="page"><h1>Paynote cannot start</h1><p>{bad}</p></main>
  else if (!ready) view = null
  else if (!s) view = <Setup say={say} />
  else if (!me) view = <Lock s={s} say={say} online={!!meta && !meta.removed} onIn={(p) => setMe(p.id)} />
  else {
    const allowed = PAGES.filter((p) => !p[3] || c.can(me.role, p[3]) !== 'no')
    const page = allowed.find((p) => p[0] === hash)
    const Page = page?.[2]
    const props = { s, me, say, approve, go, lock: () => setMe(null) }
    view = Page ? <div className="office"><nav aria-label="Office"><b><Logo />Paynote</b><button className="open" onClick={() => go('')}>Till</button>{allowed.map(([k, t]) => <button key={k} aria-current={k === hash ? 'page' : undefined} ref={k === hash ? (n) => { const v = n?.parentNode; if (v && v.scrollWidth > v.clientWidth) v.scrollLeft = n.offsetLeft - v.clientWidth / 2 + n.offsetWidth / 2 } : null} onClick={() => go(k)}>{t}</button>)}<button onClick={() => setMe(null)}>Lock</button></nav><main><Page {...props} /></main></div> : <Till {...props} />
  }
  const net = meta && me && (meta.removed ? 'This device was removed from the shop' : online === false ? (waiting ? `Offline, ${waiting} to send` : 'Offline, selling still works') : '')
  return <>{net && <p className="net" role="status">{net}</p>}{view}{ask && <Sheet title="Manager PIN" onClose={() => setAsk(null)}><p>{ask.title}. A manager or owner types their PIN to allow it.</p><PinPad people={ask.people} onOk={(p) => { setAsk(null); ask.then(p) }} /></Sheet>}<div ref={toast} popover="manual" className="toast" role="status">{msg}</div></>
}
const slug = /^\/([a-z0-9-]+)\/?$/i.exec(location.pathname)?.[1].toLowerCase()
const token = /^#reset-([\w-]{43})$/.exec(location.hash)?.[1]
addEventListener('hashchange', () => { if (/^#reset-/.test(location.hash)) location.reload() })
createRoot(document.getElementById('root')).render(slug === 'install' ? <Install /> : slug ? <Shop slug={slug} /> : token ? <Reset token={token} /> : <App />)
