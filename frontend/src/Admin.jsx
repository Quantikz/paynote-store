// For whoever runs Paynote. It never shows a shop's money, customers or products.
import { useEffect, useState } from 'react'
import { naira, planState } from './core.js'
import { api } from './store.js'
import { Field, Liquid, Logo, Password, Sheet, Tabs } from './ui.jsx'

const DAY = 864e5
// On its own address, links to the till and to shops must go back to the main site.
const MAIN = location.hostname.startsWith('admin.') ? location.origin.replace('//admin.', '//www.') : ''
// Kept for this tab only, and the server ends it after 12 hours.
const keep = { get: () => { try { return sessionStorage.getItem('paynote-admin') } catch { return null } }, set: (t) => { try { t ? sessionStorage.setItem('paynote-admin', t) : sessionStorage.removeItem('paynote-admin') } catch { /* private mode */ } } }
const many = (n, one) => `${n.toLocaleString('en-NG')} ${one}${n === 1 ? '' : 's'}`
const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
const ago = (t) => { if (!t) return 'Never'; const m = (Date.now() - t) / 6e4; return m < 5 ? 'Just now' : m < 60 ? `${Math.round(m)} min ago` : m < 1440 ? `${many(Math.round(m / 60), 'hour')} ago` : m < 43200 ? `${many(Math.round(m / 1440), 'day')} ago` : day(t) }
const active = (s) => !s.paused && s.seen > Date.now() - 7 * DAY
const TABS = { All: () => true, Active: active, Quiet: (s) => !s.paused && !active(s), Blocked: (s) => !!s.paused }
const PLAN = { ok: 'Paid', soon: 'Paid', late: 'Payment late', off: 'Not paid' }
const planOf = (s) => (s.plan.trial && s.plan.until > Date.now() ? 'Free days' : PLAN[planState(s.plan)])
const owes = (s) => s.plan && ['late', 'off'].includes(planState(s.plan))

function Door({ onIn, note }) {
  const [f, setF] = useState({ email: '', password: '' }), [token, setToken] = useState(null), [code, setCode] = useState(''), [err, setErr] = useState(note), [busy, setBusy] = useState(false)
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setErr('')
    try {
      if (!token) { setToken((await api('admin/login', { ...f, email: f.email.trim() })).token); setF({ ...f, password: '' }) } else { await api('admin/code', { code }, token); return onIn(token) }
    } catch (x) { setErr(x.message); if (x.code === 401 && token) { setToken(null); setCode('') } }
    setBusy(false)
  }
  return <div className="setup"><Liquid level={token ? 0.45 : 0.34} h={60} /><form onSubmit={go}><p className="brand"><Logo />Paynote</p>
    {token ? <><h1>Check your email</h1><p>We sent a 6-digit code to <b>{f.email.trim()}</b>. It works for 10 minutes.</p><Field label="Code" id="ac" className="big-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required /></>
      : <><h1>Admin</h1><p>Only for the people who run Paynote.</p><Field label="Email" id="ae" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /><Password id="ap" value={f.password} onChange={(password) => setF({ ...f, password })} /></>}
    {err && <p className="err" role="alert">{err}</p>}<button className="btn full tall" disabled={busy || (token && code.length < 6)}>{token ? 'Open admin' : 'Continue'}</button>
    {token ? <button type="button" className="plain" onClick={() => { setToken(null); setCode(''); setErr('') }}>Start again</button> : <a className="plain" href={MAIN + '/'}>Go to the till</a>}</form></div>
}

function Detail({ s, call, close }) {
  const [mode, setMode] = useState(''), [why, setWhy] = useState(''), [err, setErr] = useState(''), [ok, setOk] = useState(''), [busy, setBusy] = useState(false)
  const run = async (path, data, done) => { setBusy(true); setErr(''); setOk(''); try { await call(path, { shop: s.id, ...data }); setMode(''); setWhy(''); setOk(done) } catch (e) { setErr(e.message) } setBusy(false) }
  const row = (k, v) => <p className="kv"><span>{k}</span><b>{v}</b></p>
  return <Sheet title={s.name} onClose={close}>
    {s.paused && <p className="heads-up"><b>Blocked on {day(s.paused)}</b>{s.why}</p>}
    {row('Owner', <a href={`mailto:${s.email}`}>{s.email}</a>)}{row('Email confirmed', s.confirmed ? 'Yes' : 'No')}{row('Kind', s.kind)}{row('Joined', day(s.since))}{s.plan && row('Subscription', `${planOf(s)}, until ${day(s.plan.until)}`)}{s.plan?.renew && row('Renews', s.plan.card)}{row('Last online', ago(s.seen))}{row('Devices', s.devices)}{row('Products', s.products)}{row('Sales in 30 days', s.sales.toLocaleString('en-NG'))}{s.link && row('Shop link', <a href={`${MAIN}/${s.link}`} target="_blank" rel="noreferrer">/{s.link}</a>)}
    {err && <p className="alarm" role="alert">{err}</p>}{ok && <p role="status"><b>{ok}</b></p>}
    {mode === 'block' ? <form onSubmit={(e) => { e.preventDefault(); run('admin/pause', { on: true, why }, 'Shop blocked') }}><p>Its tills stop sending sales and its customer link closes. Nothing is deleted, and unsent sales go through when you unblock it.</p><Field label="Why? Only admins see this" id="aw" maxLength={200} value={why} onChange={(e) => setWhy(e.target.value)} required /><button className="btn red full" disabled={busy}>Block {s.name}</button><button type="button" className="btn grey full" onClick={() => setMode('')}>Cancel</button></form>
      : mode === 'reset' ? <div className="stack"><p>We will email <b>{s.email}</b> a link to choose a new password. It works for 30 minutes.</p><button className="btn full" disabled={busy} onClick={() => run('admin/reset', {}, 'Reset link sent')}>Send the link</button><button className="btn grey full" onClick={() => setMode('')}>Cancel</button></div>
        : <div className="stack"><button className="btn full" disabled={!s.confirmed} onClick={() => { setOk(''); setMode('reset') }}>Send password reset link</button>{!s.confirmed && <small>Not possible until the owner confirms their email.</small>}{s.plan && <button className="btn grey full" disabled={busy} onClick={() => run('admin/give', { days: 30 }, 'Added 30 free days')}>Give 30 free days</button>}{s.paused ? <button className="btn yellow full" disabled={busy} onClick={() => run('admin/pause', { on: false, why: '' }, 'Shop unblocked')}>Unblock shop</button> : <button className="btn grey full" onClick={() => { setOk(''); setMode('block') }}>Block shop</button>}</div>}
  </Sheet>
}

export default function Admin() {
  const [token, setToken] = useState(keep.get), [d, setD] = useState(null), [q, setQ] = useState(''), [tab, setTab] = useState('All'), [open, setOpen] = useState(null), [n, setN] = useState(50), [err, setErr] = useState('')
  const out = (why = '') => { keep.set(null); setToken(null); setD(null); setOpen(null); setErr(why) }
  const guard = async (f) => { try { return await f() } catch (e) { if (e.code === 401) out(e.message); throw e } }
  const fetchAll = (t = token) => guard(async () => { setD(await api('admin/shops', null, t)); setErr('') })
  useEffect(() => { document.title = 'Paynote admin'; if (token) fetchAll().catch((e) => setErr(e.message)) }, [token])
  if (!token) return <Door key={err} note={err} onIn={(t) => { keep.set(t); setErr(''); setToken(t) }} />
  if (!d) return <main className="page"><h1>Admin</h1><p role="status">{err || 'Loading shops…'}</p>{err && <button className="btn" onClick={() => fetchAll().catch((e) => setErr(e.message))}>Try again</button>}</main>
  const w = q.trim().toLowerCase(), billed = d.income != null, tabs = billed ? { ...TABS, 'Not paid': owes } : TABS, list = d.shops.filter((s) => tabs[tab](s) && (!w || s.name.toLowerCase().includes(w) || s.email.includes(w)))
  const on = d.shops.filter(active).length, fresh = d.shops.filter((s) => s.since > Date.now() - 30 * DAY).length, off = d.shops.filter((s) => s.paused).length, one = d.shops.find((s) => s.id === open)
  const call = (path, data) => guard(async () => { await api(path, data, token); await fetchAll() })
  return <main className="admin">
    <header className="head"><h1><Logo />Admin</h1><div className="trio fit"><button className="btn white" onClick={() => fetchAll().catch((e) => setErr(e.message))}>Refresh</button><button className="btn white" onClick={() => { api('admin/logout', {}, token).catch(() => {}); out() }}>Log out</button></div></header>
    {err && <p className="heads-up" role="alert">{err}</p>}
    <div className="hero"><section className="tank big"><Liquid level={d.shops.length ? 0.1 + (on / d.shops.length) * 0.65 : 0} h={34} /><div><span>Active this week</span></div><div><strong>{on} of {d.total}</strong><span>{d.total === 1 ? 'shop' : 'shops'}</span></div></section>
      <div>{billed && <section className="card"><span>Received this month</span><strong className="fig">{naira(d.income)}</strong></section>}<section className="card"><span>Joined in 30 days</span><strong className="fig">{many(fresh, 'shop')}</strong></section><section className="card dark"><span>Blocked</span><strong className="fig">{off ? many(off, 'shop') : 'None'}</strong></section></div></div>
    <label className="search"><input id="afind" type="search" aria-label="Find a shop" placeholder="Shop name or owner’s email" value={q} onChange={(e) => { setQ(e.target.value); setN(50) }} /></label>
    <Tabs label="Show" value={tab} onChange={(t) => { setTab(t); setN(50) }} items={Object.keys(tabs)} />
    <section className="card list">{!list.length && <div className="blank"><h2>{d.shops.length ? 'No shop matches that' : 'No shops yet'}</h2><p>{d.shops.length ? 'Try another name or tab.' : 'They show up here when an owner creates an account.'}</p></div>}
      {list.slice(0, n).map((s) => <button className="pick" key={s.id} onClick={() => setOpen(s.id)}><span><b>{s.name}</b><small>{s.email}</small></span><span className="state"><b className={s.paused ? 'tag off' : active(s) ? 'tag on' : 'tag'}>{s.paused ? 'Blocked' : active(s) ? 'Active' : 'Quiet'}</b><small>{s.plan ? planOf(s) : ago(s.seen)}</small></span></button>)}
      {list.length > n && <button className="btn grey full" onClick={() => setN(n + 50)}>Show more</button>}</section>
    {d.total > d.shops.length && <p>Showing the newest {d.shops.length} shops.</p>}
    {d.log.length > 0 && <section className="card"><h2>What admins did</h2>{d.log.map((x) => <p className="kv" key={x.id}><span>{x.shop}<small>{x.what}</small></span><b><small>{ago(x.at)}<br />{x.admin}</small></b></p>)}</section>}
    {one && <Detail key={one.id} s={one} call={call} close={() => setOpen(null)} />}
  </main>
}
