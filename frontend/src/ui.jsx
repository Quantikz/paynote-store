import { useEffect, useId, useRef, useState } from 'react'
import { hashPin } from './store.js'

export const Icon = ({ d, s = 22 }) => (
  <svg aria-hidden="true" width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
)
export const I = {
  scan: 'M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M8 8v8M12 8v8M16 8v8',
  x: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.500 4.500L19 7.500', lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
}

// The Paynote cart. The same drawing is in public/icon.svg and the icon PNGs.
export const Logo = () => {
  const id = useId()
  return <svg className="logo" aria-hidden="true" viewBox="0 0 100 100"><clipPath id={id}><path d="M29 24H88a7 7 0 0 1 6.800 8.700L89 55a9 9 0 0 1-8.700 7H36Z" /></clipPath>
    <g clipPath={`url(#${id})`}><path fill="#ffc91f" d="M0 0H100V100H0Z" /><path fill="currentColor" d="M0 46Q14 54 28 46T56 46T84 46T112 46V100H0Z" /></g>
    <path fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" d="M7 12H14a6 6 0 0 1 5.900 4.900L28.500 65a9 9 0 0 0 8.900 7.500H82" /><circle cx="42" cy="88" r="7.500" fill="currentColor" /><circle cx="74" cy="88" r="7.500" fill="currentColor" /></svg>
}

// Liquid that sits at a level from 0 (empty) to 1 (full).
export function Liquid({ level, color = 'var(--yellow)', h = 30, moving = true }) {
  const l = Math.max(0, Math.min(1, level || 0))
  return (
    <span aria-hidden="true" className="liquid" style={{ transform: `translateY(${100 - l * 100}%)`, color }}>
      {l > 0 && l < 1 && (
        <svg className={moving ? 'wave' : ''} width="200%" height={h} viewBox="0 0 200 10" preserveAspectRatio="none" style={{ top: 1 - h }} fill="currentColor"><path d="M0 5Q25-3 50 5T100 5T150 5T200 5V10H0Z" /></svg>
      )}
      <i />
    </span>
  )
}

// The selected pill's leading edge moves first and its tail catches up, like a droplet.
export function Tabs({ items, value, onChange, dark, label }) {
  const at = Math.max(0, items.indexOf(value))
  const prev = useRef(at)
  const right = at >= prev.current
  useEffect(() => { prev.current = at }, [at])
  const box = useRef(null)
  useEffect(() => { box.current?.children[at + 1]?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [at])
  const n = items.length
  const fast = '.28s cubic-bezier(.4,0,.2,1)', slow = '.62s cubic-bezier(.3,1.35,.5,1)'
  return (
    <div className={'tabs' + (dark ? ' dark' : '')}>
      <div ref={box} role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`, minWidth: n > 4 ? n * 108 : 0 }}>
        <b style={{ left: `calc(5px + (100% - 10px) * ${at / n})`, right: `calc(5px + (100% - 10px) * ${(n - 1 - at) / n})`, transition: right ? `right ${fast}, left ${slow}` : `left ${fast}, right ${slow}` }} />
        {items.map((t) => <button key={t} type="button" aria-pressed={t === value} onClick={() => onChange(t)}>{t}</button>)}
      </div>
    </div>
  )
}

export function Sheet({ title, onClose, children, wide }) {
  const ref = useRef(null)
  useEffect(() => {
    const before = document.activeElement
    const d = ref.current
    d.showModal()
    return () => { d.close(); before?.focus?.() }
  }, [])
  return (
    <dialog ref={ref} className={'sheet' + (wide ? ' wide' : '')} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => e.target === ref.current && onClose()}>
      <div className="sheet-in">
        <header><h2>{title}</h2><button type="button" className="round" aria-label="Close" onClick={onClose}><Icon d={I.x} /></button></header>
        {children}
      </div>
    </dialog>
  )
}

export const Field = ({ label, hint, ...p }) => (
  <label className="field"><span>{label}</span>{p.children ?? <input {...p} />}{hint && <small>{hint}</small>}</label>
)
export const Stepper = ({ value, onDec, onInc, name }) => (
  <span className="stepper"><button type="button" aria-label={`Less ${name}`} onClick={onDec}>−</button><b>{value}</b><button type="button" aria-label={`More ${name}`} onClick={onInc}>+</button></span>
)
export const Photo = ({ p, size = 50 }) => (
  <span className="photo" style={{ width: size, height: size, background: p.tint }}>{p.img ? <img src={p.img} alt="" /> : <b style={{ fontSize: size * 0.4 }}>{p.name?.[0]?.toUpperCase()}</b>}</span>
)

export function Keypad({ onKey }) {
  return <div className="keypad">{['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', '⌫'].map((k) => <button type="button" key={k} aria-label={k === '⌫' ? 'Delete digit' : k} onClick={() => onKey(k)}>{k}</button>)}</div>
}

let wrong = 0, until = 0
export function PinPad({ people, onOk, big }) {
  const [pin, setPin] = useState('')
  const [msg, setMsg] = useState('')
  const busy = useRef(false)
  async function key(k) {
    if (busy.current) return
    if (k === '⌫') return setPin(pin.slice(0, -1))
    if (Date.now() < until) return setMsg(`Too many tries. Wait ${Math.ceil((until - Date.now()) / 1000)} seconds.`)
    const next = (pin + k).slice(0, 4)
    setPin(next); setMsg('')
    if (next.length < 4) return
    busy.current = true
    for (const p of people) {
      if ((await hashPin(next, p.salt)) === p.hash) { wrong = 0; busy.current = false; return onOk(p) }
    }
    busy.current = false
    if (++wrong % 5 === 0) until = Date.now() + 30000
    setPin(''); setMsg('Wrong PIN. Try again.')
  }
  useEffect(() => {
    const f = (e) => { if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('⌫') }
    addEventListener('keydown', f)
    return () => removeEventListener('keydown', f)
  })
  return (
    <div className={'pin' + (big ? ' big' : '')}>
      {big && <div className="pin-fill"><Liquid level={pin.length / 4} color="#fff" h={60} /></div>}
      <div className="dots" role="status" aria-label={`${pin.length} of 4 digits entered`}>{[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}</div>
      <p role="alert">{msg}</p>
      <Keypad onKey={key} />
    </div>
  )
}

export function download(name, text, type) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

// Shrinks a photo before it is stored, so hundreds of products still fit on a phone.
export async function shrink(file) {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, 320 / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/webp', 0.82)
}

export function Scanner({ onCode, onClose }) {
  const v = useRef(null)
  const cb = useRef(onCode); cb.current = onCode
  const [msg, setMsg] = useState('Point the camera at the barcode')
  useEffect(() => {
    let stream, timer, off = false
    ;(async () => {
      if (!('BarcodeDetector' in window)) return setMsg('This browser cannot read barcodes with the camera. Use Chrome on Android, a USB or Bluetooth scanner, or type the number.')
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (off) return stream.getTracks().forEach((t) => t.stop())
        v.current.srcObject = stream
        await v.current.play()
        const det = new BarcodeDetector()
        const look = async () => {
          if (off) return
          const hit = await det.detect(v.current).catch(() => [])
          if (off) return
          if (hit[0]) return cb.current(hit[0].rawValue)
          timer = setTimeout(look, 180)
        }
        look()
      } catch { setMsg('Paynote could not open the camera. Allow camera access in your browser, then try again.') }
    })()
    return () => { off = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()) }
  }, [])
  return <Sheet title="Scan a barcode" onClose={onClose}><video ref={v} className="cam" playsInline muted /><p>{msg}</p></Sheet>
}

export function Password({ label = 'Password', id, value, onChange, fresh, hint }) {
  const [show, setShow] = useState(false)
  return <div className="field secret"><label htmlFor={id}>{label}</label><div><input id={id} type={show ? 'text' : 'password'} autoComplete={fresh ? 'new-password' : 'current-password'} minLength={fresh ? 10 : undefined} value={value} onChange={(e) => onChange(e.target.value)} required /><button type="button" aria-pressed={show} aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button></div>{hint && <small>{hint}</small>}</div>
}
