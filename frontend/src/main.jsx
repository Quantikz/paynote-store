import '@fontsource-variable/plus-jakarta-sans'
import './styles.css'
import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import * as c from './core.js'
import { api, getMeta, hashPin, joinShop, listenForProblems, load, newSalt, register, sendReset, startShop, sync, useStore } from './store.js'
import { Field, I, Icon, Liquid, Password, PinPad, Sheet, Tabs, Logo, Blob } from './ui.jsx'
import { Till } from './Till.jsx'
import { Display } from './Display.jsx'
import { Shop } from './Shop.jsx'
import { Install } from './Install.jsx'
import { apart, deviceName, useInstall } from './install.js'
import * as O from './Office.jsx'
import { Gate, Paid, Plan, planLine, useOffer } from './Billing.jsx'
import { applyUpdate, justUpdated, keepUpdated, useUpdate } from './update.js'

// address, name, screen, who may open it, picture, what it is for
const PAGES = [['today', 'Home', O.Today, null, I.home], ['sales', 'Receipts', O.Sales, 'sell', I.receipt, 'Find or print one'], ['stock', 'Products', O.Stock, null, I.goods, 'Prices and what is left'], ['deliveries', 'New stock', O.Deliveries, 'receive', I.van, 'Add goods that arrived'], ['customers', 'Customers', O.Customers, 'customers', I.people, 'And who owes you'], ['cashup', 'Count cash', O.CashUp, 'cashup', I.cash, 'Check the cash drawer'], ['staff', 'Staff', O.Staff, 'staff', I.staff, 'Add workers and PINs'], ['settings', 'Settings', O.Settings, 'staff', I.gear, 'Shop name, bank, link'], ['plan', '', Plan, 'staff']]
const useHash = () => { const [h, set] = useState(location.hash.slice(1)); useEffect(() => { const f = () => set(location.hash.slice(1)); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, []); return h }

function Setup({ say, start, onNew }) {
  const [at, setAt] = useState(start), [own, setOwn] = useState(true) // own: with an account
  const [f, setF] = useState({ email: '', password: '', shopName: '', kind: 'Supermarket', name: '', pin: '', pin2: '' }), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [cut, setCut] = useState(false)
  const { installed } = useInstall(), offer = useOffer()
  const price = offer && <p>Free for {offer.trial} days, then <b>{c.naira(offer.price)} a month</b> for each shop.</p>
  const put = (k) => (v) => setF({ ...f, [k]: v }), set = (k) => (e) => setF({ ...f, [k]: k.startsWith('pin') ? e.target.value.replace(/\D/g, '') : e.target.value })
  const to = (x) => { setErr(''); setCut(false); setAt(x); scrollTo(0, 0) }
  const steps = own ? ['account', 'shop', 'owner', 'shelves'] : ['shop', 'owner', 'shelves'], n = steps.indexOf(at)
  async function finish(sample, account = own) {
    setBusy(true); setErr(''); setCut(false)
    const salt = newSalt(), owner = { name: f.name.trim(), salt, hash: await hashPin(f.pin, salt) }
    const state = c.newState({ shopName: f.shopName.trim(), kind: f.kind, owner, sample })
    navigator.storage?.persist?.()
    try {
      if (account) { onNew(); await register({ email: f.email, password: f.password, device: deviceName, state }) } else await startShop(state)
    } catch (e) {
      setBusy(false)
      if (e.code === 401) { setAt('account'); setErr('That email already has an account, and this is not its password. Log in instead, or type the right password to add another shop to it.') } else { setErr(e.message); setCut(e.code === 0) }
    }
  }
  const next = (e) => {
    e.preventDefault()
    if (at === 'owner' && !/^\d{4}$/.test(f.pin)) return setErr('Choose 4 digits for the PIN')
    if (at === 'owner' && f.pin !== f.pin2) return setErr('The two PINs are different')
    to(steps[n + 1])
  }
  if (at === 'forgot') return <Forgot back={() => to('login')} />
  if (at === 'login') return <Join forgot={() => to('forgot')} create={() => { setOwn(true); to('account') }} say={say} back={() => to('welcome')} />
  const oops = err && <p className="err" role="alert">{err}</p>
  return <div className="setup"><Liquid level={0.32 + Math.max(0, n) * 0.05} h={60} /><form onSubmit={next}>
    <p className="brand"><Logo />Paynote</p>
    {n >= 0 && <p className="stepof">Step {n + 1} of {steps.length}</p>}
    {at === 'welcome' && <><h1>The till for your shop</h1><p>Sell, track stock, give receipts and cash up. It works with no internet.</p>{price}
      <button type="button" className="btn full tall" onClick={() => { setOwn(true); to('account') }}>Create account</button><button type="button" className="btn white full tall" onClick={() => to('login')}>Log in</button>
      <button type="button" className="plain" onClick={() => { setOwn(false); to('shop') }}>Try it without an account</button>
      {!installed && <a className="plain" href="/install">{apart ? 'Install the app first, then set up inside it' : 'Install Paynote on this device'}</a>}</>}
    {at === 'account' && <><h1>Create your account</h1><p>It keeps your shop safe and lets you open it on any phone or computer.</p>{price}<Field label="Email" id="re" type="email" autoComplete="email" value={f.email} onChange={set('email')} required /><Password id="rp" fresh value={f.password} onChange={put('password')} hint="10 characters or more" />{oops}<button className="btn full tall">Continue</button><button type="button" className="plain" onClick={() => to('login')}>I already have an account</button></>}
    {at === 'shop' && <><h1>Your shop</h1>{!own && <p>Without an account, this shop stays on this device only. If the device is lost, so is the shop. {offer ? `You can sell for ${offer.trial} days this way, then you need an account.` : 'You can create an account later.'}</p>}<Field label="Shop name" id="u1" value={f.shopName} onChange={set('shopName')} required maxLength={60} /><div className="kinds" role="group" aria-label="Kind of shop">{Object.keys(c.KINDS).map((k) => <button type="button" key={k} aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{k}</button>)}</div>{oops}<button className="btn full tall">Continue</button></>}
    {at === 'owner' && <><h1>Who owns {f.shopName}?</h1><p>The PIN opens the till every day, so choose one your staff do not know.{own ? '' : ' Write it down. Without an account, a lost PIN cannot be replaced.'}</p><Field label="Your name" id="u2" value={f.name} onChange={set('name')} required maxLength={40} /><div className="two"><Field label="PIN, 4 digits" id="u3" type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={f.pin} onChange={set('pin')} /><Field label="PIN again" id="u4" type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={f.pin2} onChange={set('pin2')} /></div>{oops}<button className="btn full tall">Continue</button></>}
    {at === 'shelves' && <><h1>What is on your shelves?</h1><p>Sample fruit and vegetables let you try everything first. You can remove them later.</p>{oops}{cut && <button type="button" className="btn yellow full tall" disabled={busy} onClick={() => finish(true, false)}>Start now, create the account later</button>}<button type="button" className="btn full tall" disabled={busy} onClick={() => finish(true)}>{busy ? 'Opening your shop…' : 'Try it with samples'}</button><button type="button" className="btn white full tall" disabled={busy} onClick={() => finish(false)}>Start with an empty shop</button></>}
    {n >= 0 && <button type="button" className="btn white full hold" disabled={busy} onClick={() => to(steps[n - 1] ?? 'welcome')}>Back</button>}
  </form></div>
}

// Straight after registering. The same box waits in Settings for anyone who does it later.
function Confirm({ email, done }) {
  const [code, setCode] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [note, setNote] = useState('')
  const go = async (e) => { e.preventDefault(); setBusy(true); setErr(''); try { await api('email/confirm', { code }, getMeta().token); await sync(); done() } catch (x) { setErr(x.message); setBusy(false) } }
  const again = () => { setErr(''); setNote(''); api('email/send', {}, getMeta().token).then(() => setNote('New code sent'), (x) => setErr(x.message)) }
  return <div className="setup"><Liquid level={0.45} h={60} /><form onSubmit={go}><p className="brand"><Logo />Paynote</p><h1>Check your email</h1><p>We sent a 6-digit code to <b>{email}</b>. Look in spam too. It lets us reset your password if you ever forget it.</p>
    <Field label="Code" id="cc" className="big-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required />{err && <p className="err" role="alert">{err}</p>}{note && <p role="status"><b>{note}</b></p>}
    <button className="btn full tall" disabled={busy || code.length < 6}>Confirm email</button><button type="button" className="btn white full" onClick={again}>Send a new code</button><button type="button" className="plain" onClick={done}>Do this later</button></form></div>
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

function Join({ back, forgot, create }) {
  const [f, setF] = useState({ email: '', password: '' }), [shops, setShops] = useState(null), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const go = async (shopId) => { setBusy(true); setErr(''); try { setShops(await joinShop({ ...f, email: f.email.trim(), device: deviceName, shopId })); navigator.storage?.persist?.() } catch (e) { setErr(e.message) } setBusy(false) }
  const oops = err && <p className="err" role="alert">{err}</p>
  return <div className="setup"><Liquid level={busy ? 0.5 : 0.34} h={60} /><form onSubmit={(e) => { e.preventDefault(); go() }}><p className="brand"><Logo />Paynote</p>
    {shops ? <><h1>Which shop?</h1>{oops}{shops.map((x) => <button type="button" key={x.id} className="btn full tall" disabled={busy} onClick={() => go(x.id)}>{x.name}</button>)}</> : <><h1>Log in</h1><p>Use the owner’s account. After that, staff use their own PINs.</p><Field label="Email" id="je" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /><Password id="jp" value={f.password} onChange={(password) => setF({ ...f, password })} />{oops}<button className="btn full tall" disabled={busy}>{busy ? 'Bringing in your shop…' : 'Log in'}</button><button type="button" className="plain" onClick={forgot}>Forgot password?</button><button type="button" className="btn white full" onClick={create}>Create account</button></>}
    <button type="button" className={shops ? 'btn white full' : 'plain'} onClick={back}>Back</button></form></div>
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
    {p ? <>{!lost && <PinPad key={p.id + p.hash} big people={[p]} onOk={onIn} />}<button className="plain" onClick={() => (p.role !== 'Owner' ? say('Ask the owner to give you a new PIN in Staff') : online ? setLost(true) : say('This shop has no account, so a lost PIN cannot be replaced'))}>Forgot PIN?</button>{lost && <NewPin p={p} say={say} onClose={() => setLost(false)} />}{people.length > 1 && <button className="btn grey" onClick={() => setWho(null)}>Someone else</button>}</> : <div className="faces">{people.map((x) => <button key={x.id} onClick={() => setWho(x.id)}><b>{x.name[0].toUpperCase()}</b>{x.name}</button>)}</div>}</div>
}

function App({ start }) {
  const { shop: s, ready, meta, waiting, online } = useStore(), hash = useHash()
  const [meId, setMe] = useState(null), [ask, setAsk] = useState(null), [msg, setMsg] = useState(''), [bad, setBad] = useState(''), [greet, setGreet] = useState(false)
  const toast = useRef(null), timer = useRef(0), newer = useUpdate(), offer = useOffer()
  useEffect(() => { if (justUpdated()) say('Paynote is up to date') }, [])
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
  else if (!s) view = <Setup say={say} start={start} onNew={() => setGreet(true)} />
  else if (greet && meta?.confirmed === false && !meta.removed) view = <Confirm email={meta.email} done={() => setGreet(false)} />
  else if (!me) view = <Lock s={s} say={say} online={!!meta && !meta.removed} onIn={(p) => { setMe(p.id); if (!location.hash && c.can(p.role, 'sell') === 'yes' && c.can(p.role, 'reports') !== 'yes') return; if (!location.hash && !(meta && c.planState(meta.plan) === 'off')) go('today') }} />
  else {
    const allowed = PAGES.filter((p) => !p[3] || c.can(me.role, p[3]) !== 'no')
    const page = allowed.find((p) => p[0] === hash)
    const Page = page?.[2]
    const props = { s, me, say, approve, go, lock: () => setMe(null), pages: allowed.filter((p) => p[5]) }, owner = c.can(me.role, 'staff') === 'yes'
    // Without an account a shop can be tried for the free days, counted from when this device first saw the price.
    const shut = meta ? c.planState(meta.plan) === 'off' : !!offer && Date.now() > offer.since + offer.trial * 864e5
    view = Page ? <div className="office"><nav aria-label="Office"><Blob at={hash} /><b><Logo />Paynote</b>{c.can(me.role, 'sell') === 'yes' && <button className="open" onClick={() => go('')}><Icon d={I.sell} s={20} />Sell</button>}{allowed.filter((x) => x[1]).map(([k, t, , , pic]) => <button key={k} className={k === 'today' ? 'keep' : ''} aria-current={k === hash ? 'page' : undefined} ref={k === hash ? (n) => { const v = n?.parentNode; if (v && v.scrollWidth > v.clientWidth) v.scrollLeft = n.offsetLeft - v.clientWidth / 2 + n.offsetWidth / 2 } : null} onClick={() => go(k)}><Icon d={pic} s={20} />{t}</button>)}<button className="lockup" onClick={() => setMe(null)}><Icon d={I.lock} s={20} />Lock</button></nav><main key={hash}><Page {...props} /></main></div> : shut ? <Gate {...props} owner={owner} offer={offer} /> : <Till {...props} />
  }
  const net = meta && me && (meta.removed ? 'This device was removed from the shop' : meta.paused ? 'This shop is blocked. Contact Paynote. Sales stay saved on this device.' : online === false ? (waiting ? `Offline, ${waiting} to send` : 'Offline, selling still works') : '')
  const due = meta && me && hash !== 'plan' && ['soon', 'late'].includes(c.planState(meta.plan)) && c.can(me.role, 'staff') === 'yes' && planLine(meta.plan)
  return <>{net ? <p className="net" role="status">{net}</p> : newer && me && <button className="net newer" onClick={applyUpdate}>New version ready. <u>Update now</u></button>}{!net && !(newer && me) && due && <button className="net newer" onClick={() => go('plan')}>{due} <u>Pay</u></button>}{view}{ask && <Sheet title="Manager PIN" onClose={() => setAsk(null)}><p>{ask.title}. A manager or owner types their PIN to allow it.</p><PinPad people={ask.people} onOk={(p) => { setAsk(null); ask.then(p) }} /></Sheet>}<div ref={toast} popover="manual" className="toast" role="status">{msg}</div></>
}
const slug = /^\/([a-z0-9-]+)\/?$/i.exec(location.pathname)?.[1].toLowerCase()
const Admin = lazy(() => import('./Admin.jsx'))
const onAdmin = location.hostname.startsWith('admin.')
const START = { login: 'login', signin: 'login', register: 'account', signup: 'account' }
if (START[slug]) history.replaceState(null, '', '/' + location.hash)
const token = /^#reset-([\w-]{43})$/.exec(location.hash)?.[1]
addEventListener('hashchange', () => { if (/^#reset-/.test(location.hash)) location.reload() })
keepUpdated()
createRoot(document.getElementById('root')).render(slug === 'admin' || onAdmin ? <Suspense><Admin /></Suspense> : slug === 'install' ? <Install /> : slug === 'paid' ? <Paid /> : slug && !START[slug] ? <Shop slug={slug} /> : token ? <Reset token={token} /> : <App start={START[slug] ?? 'welcome'} />)
