// Keeps an installed Paynote up to date by itself. The service worker downloads a new version in the background,
// and the page moves to it as soon as that cannot disturb anyone.
import { useSyncExternalStore } from 'react'

/* global __BUILT__ */
export const built = new Date(__BUILT__)
const sw = navigator.serviceWorker, subs = new Set()
let ready = false, reg = null, typed = false, touched = 0, last = 0
export const useUpdate = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => ready)
export const applyUpdate = () => { try { sessionStorage.setItem('paynote-updated', '1') } catch { /* private mode */ } location.reload() }
// True once, on the first page after an update.
export const justUpdated = () => { try { const x = sessionStorage.getItem('paynote-updated'); sessionStorage.removeItem('paynote-updated'); return !!x } catch { return false } }

// Never during a sale, a payment, a cash count or a half-filled form.
export function calm({ sheet, typed, idle, locked, till, basket, hidden }) {
  if (sheet || typed || idle < 3000) return false
  return locked || (hidden && till && !basket)
}
function look() {
  const has = (q) => !!document.querySelector(q)
  // A PIN is tapped, not typed, so only the sign-up forms and the search box count as half-filled.
  const busy = has('.setup') ? typed : !!document.querySelector('#find')?.value
  if (ready && calm({ sheet: has('dialog[open]'), typed: busy, idle: Date.now() - touched, locked: has('.lock') || has('.setup') || has('.display'), till: has('.till'), basket: has('.basket .line'), hidden: document.visibilityState === 'hidden' })) applyUpdate()
}

// Asks the server whether there is a newer version. Resolves to true when one is on its way.
export async function check(now) {
  if (!reg || (!now && Date.now() - last < 6e4)) return false
  if (!navigator.onLine) throw new Error('offline')
  last = Date.now()
  await reg.update()
  return ready || !!(reg.installing || reg.waiting)
}

export async function keepUpdated() {
  if (!sw || !import.meta.env.PROD) return
  let had = !!sw.controller // the very first install is not an update
  sw.addEventListener('controllerchange', () => { if (had) { ready = true; subs.forEach((f) => f()); look() } had = true })
  addEventListener('input', () => { typed = true }, true)
  addEventListener('hashchange', () => { typed = false })
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { touched = Date.now() }, true)
  const quiet = () => check().catch(() => { /* offline, or the server is restarting */ })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') quiet(); else look() })
  addEventListener('online', quiet)
  setInterval(() => { if (document.visibilityState === 'visible') quiet() }, 5 * 6e4)
  setInterval(look, 2000)
  try { reg = await sw.register('/sw.js', { scope: '/' }); quiet() } catch { /* private mode */ }
}
