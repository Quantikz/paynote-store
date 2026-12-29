import '@fontsource-variable/plus-jakarta-sans'
import './styles.css'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import * as c from './core.js'
import { commit, hashPin, load, newSalt, useReady, useShop } from './store.js'
import { Field, Liquid, PinPad, Sheet, Tabs } from './ui.jsx'
import { Till } from './Till.jsx'
import { Display } from './Display.jsx'
import * as O from './Office.jsx'

const PAGES = [['today', 'Today', O.Today], ['sales', 'Sales', O.Sales, 'sell'], ['stock', 'Stock', O.Stock], ['deliveries', 'Deliveries', O.Deliveries, 'receive'], ['customers', 'Customers', O.Customers, 'customers'], ['cashup', 'Cash-up', O.CashUp, 'cashup'], ['staff', 'Staff', O.Staff, 'staff'], ['settings', 'Settings', O.Settings, 'staff']]
const useHash = () => { const [h, set] = useState(location.hash.slice(1)); useEffect(() => { const f = () => set(location.hash.slice(1)); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, []); return h }

function Setup({ say }) {
  const [step, setStep] = useState(0), [f, setF] = useState({ shopName: '', kind: 'Supermarket', name: '', pin: '', pin2: '' })
  const set = (k) => (e) => setF({ ...f, [k]: k.startsWith('pin') ? e.target.value.replace(/\D/g, '') : e.target.value })
  async function finish(sample) {
    const salt = newSalt()
    const owner = { name: f.name.trim(), salt, hash: await hashPin(f.pin, salt) }
    navigator.storage?.persist?.()
    try { await commit((x) => x ?? c.newState({ shopName: f.shopName.trim(), kind: f.kind, owner, sample })) } catch (e) { say(e.message) }
  }
  const next = (e) => {
    e.preventDefault()
    if (step === 1 && !/^\d{4}$/.test(f.pin)) return say('Choose 4 digits')
    if (step === 1 && f.pin !== f.pin2) return say('The two PINs are different')
    setStep(step + 1)
  }
  return <div className="setup"><Liquid level={0.3 + step * 0.22} h={60} /><form onSubmit={next}>
    <p className="brand">Paynote</p>
    {step === 0 && <><h1>The till for your shop</h1><p>Sell, track stock, give receipts and cash up. It works with no internet.</p><Field label="Shop name" id="u1" value={f.shopName} onChange={set('shopName')} required maxLength={60} /><div className="kinds" role="group" aria-label="Kind of shop">{Object.keys(c.KINDS).map((k) => <button type="button" key={k} aria-pressed={f.kind === k} onClick={() => setF({ ...f, kind: k })}>{k}</button>)}</div><button className="btn full tall">Continue</button></>}
    {step === 1 && <><h1>Who owns {f.shopName}?</h1><p>You will use this PIN to open the till. There is no way to recover it, so write it down.</p><Field label="Your name" id="u2" value={f.name} onChange={set('name')} required maxLength={40} /><div className="two"><Field label="PIN, 4 digits" id="u3" type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={f.pin} onChange={set('pin')} /><Field label="PIN again" id="u4" type="password" inputMode="numeric" maxLength={4} autoComplete="off" value={f.pin2} onChange={set('pin2')} /></div><button className="btn full tall">Continue</button></>}
    {step === 2 && <><h1>What is on your shelves?</h1><p>Sample fruit and vegetables let you try everything first. You can remove them later.</p><button type="button" className="btn full tall" onClick={() => finish(true)}>Try it with samples</button><button type="button" className="btn white full tall" onClick={() => finish(false)}>Start with an empty shop</button></>}
  </form></div>
}

function Lock({ s, onIn }) {
  const people = s.staff.filter((x) => x.active)
  const [who, setWho] = useState(people.length === 1 ? people[0].id : null)
  const p = people.find((x) => x.id === who)
  return <div className="lock"><h1>{p ? `Hello, ${p.name.split(' ')[0]}` : s.shop.name}</h1><p>{p ? 'Enter your PIN' : 'Who is working?'}</p>
    {p ? <><PinPad key={p.id} big people={[p]} onOk={onIn} />{people.length > 1 && <button className="btn grey" onClick={() => setWho(null)}>Someone else</button>}</> : <div className="faces">{people.map((x) => <button key={x.id} onClick={() => setWho(x.id)}><b>{x.name[0].toUpperCase()}</b>{x.name}</button>)}</div>}</div>
}

function App() {
  const s = useShop(), ready = useReady(), hash = useHash()
  const [meId, setMe] = useState(null), [ask, setAsk] = useState(null), [msg, setMsg] = useState(''), [bad, setBad] = useState('')
  const toast = useRef(null), timer = useRef(0)
  useEffect(() => { load().catch(() => setBad('Paynote could not open its storage. Private browsing blocks it, so open paynote.site in a normal window.')) }, [])
  const say = (t) => {
    setMsg(t); clearTimeout(timer.current)
    const n = toast.current
    try { n.hidePopover() } catch { /* not open */ }
    try { n.showPopover() } catch { /* old browser */ }
    timer.current = setTimeout(() => { try { n.hidePopover() } catch { /* closed */ } setMsg('') }, 3200)
  }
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
  else if (!me) view = <Lock s={s} onIn={(p) => setMe(p.id)} />
  else {
    const allowed = PAGES.filter((p) => !p[3] || c.can(me.role, p[3]) !== 'no')
    const page = allowed.find((p) => p[0] === hash)
    const Page = page?.[2]
    const props = { s, me, say, approve, go, lock: () => setMe(null) }
    view = Page ? <div className="office"><nav aria-label="Office"><b>Paynote</b><button className="open" onClick={() => go('')}>Till</button>{allowed.map(([k, t]) => <button key={k} aria-current={k === hash ? 'page' : undefined} ref={k === hash ? (n) => { const v = n?.parentNode; if (v && v.scrollWidth > v.clientWidth) v.scrollLeft = n.offsetLeft - v.clientWidth / 2 + n.offsetWidth / 2 } : null} onClick={() => go(k)}>{t}</button>)}<button onClick={() => setMe(null)}>Lock</button></nav><main><Page {...props} /></main></div> : <Till {...props} />
  }
  return <>{view}{ask && <Sheet title="Manager PIN" onClose={() => setAsk(null)}><p>{ask.title}. A manager or owner types their PIN to allow it.</p><PinPad people={ask.people} onOk={(p) => { setAsk(null); ask.then(p) }} /></Sheet>}<div ref={toast} popover="manual" className="toast" role="status">{msg}</div></>
}
createRoot(document.getElementById('root')).render(<App />)
