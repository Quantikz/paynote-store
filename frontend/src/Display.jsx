import { useEffect, useState } from 'react'
import { recall } from './store.js'
import { naira } from './core.js'
import { Money } from './ui.jsx'

// A second window for the customer. It follows the till through localStorage.
export function Display() {
  const [d, set] = useState(() => recall('display', null))
  useEffect(() => { const f = () => set(recall('display', null)); addEventListener('storage', f); return () => removeEventListener('storage', f) }, [])
  const last = d?.lines[0]
  return <div className="display"><section style={{ background: last?.tint ?? 'var(--yellow)' }} key={last?.pid}>{last?.img && <img src={last.img} alt="" />}<div><span>{last ? last.name : `Welcome to ${d?.shop ?? 'our shop'}`}</span>{last && <strong>{naira(last.sum)}</strong>}</div></section>
    <aside><h1>Your basket</h1><div>{d?.lines.map((l) => <p key={l.pid}><span>{l.name} × {l.qty}</span><b>{naira(l.sum)}</b></p>)}</div>{d?.disc > 0 && <p><span>You save</span><b>{naira(d.disc)}</b></p>}<footer><span>Total</span><strong><Money v={d?.total ?? 0} /></strong></footer></aside></div>
}
