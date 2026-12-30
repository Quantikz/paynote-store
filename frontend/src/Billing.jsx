// The subscription: what the shop pays, when it is due, and what the till shows when it was not paid.
import { useEffect, useState } from 'react'
import * as c from './core.js'
import { api, recall, remember, sync, useStore } from './store.js'
import { Liquid, Logo, Sheet } from './ui.jsx'

const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' })
export const planLine = (p) => {
  const k = c.planState(p)
  if (k === 'late') return `Payment was due on ${day(p.until)}. Selling stops on ${day(p.lock)}.`
  if (k === 'off') return 'Paynote is not paid, so this till cannot sell.'
  return k === 'soon' ? `${p.trial ? 'Your free days end' : 'Your subscription ends'} on ${day(p.until)}.` : ''
}

// The price, known even before there is an account. Null while subscriptions are off.
export function useOffer() {
  const [o, set] = useState(() => recall('offer', null))
  useEffect(() => { api('health').then((r) => { const v = r.plan ? { ...r.plan, since: recall('offer', null)?.since ?? Date.now() } : null; remember('offer', v); set(v) }, () => {}) }, [])
  return o
}

function PayButtons({ plan, say }) {
  const { meta } = useStore(), [busy, setBusy] = useState(false)
  const pay = async (renew) => {
    setBusy(true)
    try { location.assign((await api('plan/pay', { renew }, meta.token)).url) } catch (e) { say(e.message) }
    setBusy(false)
  }
  return <div className="stack"><button className="btn full tall" disabled={busy} onClick={() => pay(true)}>Pay by card, renew every month</button><button className="btn white full tall line" disabled={busy} onClick={() => pay(false)}>Pay for one month only</button><small>One month can be paid by card, bank transfer or USSD. Paystack takes the payment, so Paynote never sees your card. {plan.until > Date.now() && 'A month you pay for now is added after the days you still have.'}</small></div>
}

export function Plan({ s, say, gate }) {
  const { meta } = useStore(), [more, setMore] = useState([]), [ask, setAsk] = useState(false), p = meta?.plan, k = c.planState(p)
  useEffect(() => {
    if (!meta) return
    // A payment made a moment ago, perhaps in another window, shows up here without a refresh.
    const look = () => { if (document.visibilityState === 'visible') api('plan/check', {}, meta.token).then((r) => { setMore(r.history); if (r.plan?.until !== meta.plan?.until || r.plan?.renew !== meta.plan?.renew) sync() }, () => {}) }
    look(); document.addEventListener('visibilitychange', look); const t = setInterval(look, 8000)
    return () => { document.removeEventListener('visibilitychange', look); clearInterval(t) }
  }, [meta?.token, meta?.plan?.until, meta?.plan?.renew])
  if (!p) return <header className="head"><div><h1>Subscription</h1><p>There is nothing to pay.</p></div></header>
  const left = Math.max(0, Math.ceil((p.until - Date.now()) / 864e5))
  return <>
    {!gate && <header className="head"><div><h1>Subscription</h1><p>For {s.shop.name}, on as many phones and computers as you like</p></div></header>}
    <section className="tank big"><Liquid level={k === 'off' ? 0 : Math.max(0.06, Math.min(1, left / 30) * 0.62)} color={k === 'late' ? '#ff9f8f' : undefined} h={34} /><div><span>{k === 'off' ? 'Ended on' : k === 'late' ? 'Was due on' : p.trial ? 'Free until' : 'Paid until'}</span><span>{c.naira(p.price)} a month</span></div><div><strong>{day(p.until)}</strong><span>{k === 'off' ? 'Pay to start selling again. Everything in your shop is still here.' : k === 'late' ? `Selling stops on ${day(p.lock)}` : p.renew ? `Then ${c.naira(p.price)} each month from ${p.card}` : `${left} ${left === 1 ? 'day' : 'days'} left`}</span></div></section>
    {p.renew ? <section className="card row between"><p><b>Renews by itself.</b> {p.card} pays every month.</p><button className="btn grey" onClick={() => setAsk(true)}>Stop renewal</button></section> : null}
    {(!p.renew || k !== 'ok') && <section className="card"><h2>{k === 'ok' ? 'Pay ahead' : `Pay ${c.naira(p.price)}`}</h2><PayButtons plan={p} say={say} /></section>}
    {more.length > 0 && <section className="card"><h2>Payments</h2>{more.map((x) => <p className="kv" key={x.at}><span>{day(x.at)}<small>Paid until {day(x.until)}</small></span><b>{c.naira(x.amount)}</b></p>)}</section>}
    {ask && <Sheet title="Stop monthly renewal?" onClose={() => setAsk(false)}><p>Your shop stays open until <b>{day(p.until)}</b>. After that you pay each month yourself. We also forget the card.</p><div className="stack"><button className="btn full tall" onClick={async () => { try { await api('plan/stop', {}, meta.token); await sync(); setAsk(false); say('Renewal stopped') } catch (e) { say(e.message) } }}>Stop renewal</button><button className="btn grey full" onClick={() => setAsk(false)}>Keep it</button></div></Sheet>}
  </>
}

export function PlanCard({ go }) {
  const { meta } = useStore(), p = meta?.plan, k = c.planState(p)
  if (!p) return null
  return <section className={'card' + (k === 'late' || k === 'off' ? ' dark' : '')}><h2>Subscription</h2><p className="pad">{planLine(p) || (p.renew ? `Renews on ${day(p.until)} from ${p.card}.` : `${p.trial ? 'Free' : 'Paid'} until ${day(p.until)}.`)} {c.naira(p.price)} a month.</p><button className={'btn ' + (k === 'ok' ? 'grey' : 'yellow')} onClick={() => go('plan')}>{k === 'ok' ? 'Open' : `Pay ${c.naira(p.price)}`}</button></section>
}

// Shown in place of the till. The rest of the shop stays open, so nobody is cut off from their own records.
export function Gate({ s, say, go, lock, owner, offer }) {
  const { meta } = useStore()
  return <div className="gate"><header className="bar"><h1><Logo />Paynote</h1><button className="pill" onClick={() => go('today')}>Office</button><button className="pill" onClick={lock}>Lock</button></header>
    {!meta ? <section className="card"><h1>Create your account to keep selling</h1><p>You have used Paynote on this device for {offer.trial} days. With an account your shop is safe if this device is lost, and the first {offer.trial} days are free. After that it is {c.naira(offer.price)} a month.</p><button className="btn full tall" onClick={() => go('settings')}>Create account</button></section>
      : owner ? <><h1>Pay to keep selling</h1><Plan s={s} say={say} gate /></>
        : <section className="card"><h1>This till is waiting for payment</h1><p>Ask the owner to log in here and pay for Paynote. Selling starts again straight away, and nothing in the shop was lost.</p></section>}</div>
}

// Where Paystack sends people back. On an iPhone this can open outside the installed app, so it does not need the shop.
export function Paid() {
  const ref = new URLSearchParams(location.search).get('reference') ?? '', [st, setSt] = useState('wait')
  useEffect(() => {
    let n = 0, t, off = false
    const look = () => api('paid/' + encodeURIComponent(ref)).then((r) => r.status, (e) => (e.code === 404 ? 'none' : 'pending')).then((x) => { if (off) return; if (x !== 'pending') setSt(x); else if (++n < 20) t = setTimeout(look, 3000); else setSt('slow') })
    look(); return () => { off = true; clearTimeout(t) }
  }, [])
  const [h, p] = { wait: ['Checking your payment…', 'This takes a few seconds.'], paid: ['Payment received', 'Thank you. Your shop is paid for another month.'], slow: ['Not confirmed yet', 'A transfer can take a few minutes. Paynote keeps checking and opens your till by itself, so there is no need to pay again.'], failed: ['The payment did not go through', 'No month was added. Go back and try again.'], none: ['No payment found', 'Open Paynote and try again from Subscription.'] }[st]
  return <div className="setup"><Liquid level={st === 'paid' ? 0.85 : 0.34} h={60} /><form onSubmit={(e) => { e.preventDefault(); location.assign('/#plan') }}><p className="brand"><Logo />Paynote</p><h1 role="status">{h}</h1><p>{p}</p><button className="btn full tall">Back to Paynote</button></form></div>
}
