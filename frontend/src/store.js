// The device keeps its own copy of the shop in IndexedDB, so it sells with no internet.
//   main  the shop as the server last confirmed it (or simply the shop, when there is no online account)
//   ops   changes made here that the server has not confirmed yet
//   meta  this device's link to the online account
// Every change runs inside one transaction, so two open tabs cannot overwrite each other.
import { useSyncExternalStore } from 'react'
import { apply, checkBackup, LISTS, makeOp, upgrade, VERSION } from './core.js'

const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('paynote') : null
const EMPTY = { main: null, ops: [], meta: null }
let db, snap = { ready: false, shop: null, meta: null, waiting: 0, online: null }
const subs = new Set()
const set = (o) => { snap = { ...snap, ...o }; subs.forEach((f) => f()) }
export const useStore = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => snap)
export const getMeta = () => snap.meta

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('paynote-pos', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('shop')
  r.onsuccess = () => ok(r.result)
  r.onerror = () => no(r.error)
})

// What the staff see: the confirmed shop with this device's waiting changes on top.
const view = (main, ops) => ops.reduce((s, op) => { try { return apply(s, op) } catch { return s } }, main)

function change(fn) {
  return new Promise((ok, no) => {
    const tx = db.transaction('shop', 'readwrite'), st = tx.objectStore('shop'), now = { ...EMPTY }
    let out, failed, left = 3
    for (const k of ['main', 'ops', 'meta']) {
      const r = st.get(k)
      r.onsuccess = () => {
        if (r.result !== undefined) now[k] = r.result
        if (--left) return
        try {
          now.main = upgrade(now.main)
          out = fn(now)
          for (const key of ['main', 'ops', 'meta']) if (key in out && out[key] !== now[key]) st.put(out[key], key)
        } catch (e) { failed = e; tx.abort() }
      }
    }
    tx.oncomplete = () => { const n = { ...now, ...out }; set({ ready: true, shop: out.shown ?? view(n.main, n.ops), meta: n.meta, waiting: n.ops.length }); if (out.tell !== false) channel?.postMessage(1); ok(n) }
    tx.onabort = tx.onerror = () => no(failed ?? new Error('Could not save. The phone or computer may be out of space.'))
  })
}
const refresh = () => change(() => ({ tell: false }))
channel?.addEventListener('message', () => { if (db) refresh() })

export async function load() { db = await open(); await refresh(); startSync() }

// Runs one shop rule. build() may look at the newest shop to prepare the details, such as the next sale number.
export async function act(type, build, { by, ok = null }) {
  let op
  await change((n) => {
    const s = view(n.main, n.ops), till = n.meta?.till ?? 1
    op = makeOp(type, typeof build === 'function' ? build(s, till) : build, { by, till, ok })
    const shown = apply(s, op)
    return n.meta ? { ops: [...n.ops, op], shown } : { main: shown, shown }
  })
  syncSoon()
  return op
}
export const startShop = (s) => change((n) => { if (n.main) throw new Error('A shop is already open on this device'); return { main: s } })
export const replaceShop = (s) => change((n) => { if (n.meta) throw new Error('This shop is online, so a file cannot replace it'); return { main: checkBackup(s) } })

// ---- online account ----
export class Refused extends Error { constructor(m, code) { super(m); this.code = code } }
export async function api(path, body, token, ms = 60000) {
  let r
  try {
    r = await fetch('/api/' + path, { method: body ? 'POST' : 'GET', headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(ms) })
  } catch { throw new Refused('No connection to the Paynote server. Check the internet and try again.', 0) }
  const j = await r.json().catch(() => null)
  if (!j) throw new Refused('The Paynote server did not answer properly', r.status === 200 ? 404 : r.status)
  if (!r.ok) throw new Refused(j.error ?? 'The server refused that', r.status)
  return j
}
// Opens a new shop with its account in one go. Nothing is kept on the device unless the server said yes.
export async function register({ email, password, device, state }) {
  if (snap.shop) throw new Error('A shop is already open on this device')
  const r = await api('signup', { email: email.trim(), password, device, state })
  await change((n) => { if (n.main) throw new Error('A shop is already open on this device'); return { main: state, ops: [], meta: { token: r.token, till: r.till, shopId: r.shop.id, email: r.email, rev: r.rev, confirmed: r.confirmed } } })
  sync()
}
export const hasServer = () => api('health').then((r) => r.app === 'paynote', () => false)
export const sendReset = (email) => api('password/forgot', { email: email.trim() })

export async function goOnline({ email, password, device }) {
  if (snap.meta) throw new Error('This shop is already online')
  await locked(async () => {
    const sent = snap.shop
    const r = await api('signup', { email, password, device, state: sent })
    // Anything sold while the shop was uploading is found by comparing with what was sent.
    await change((n) => {
      if (n.main !== null && JSON.stringify(n.main) !== JSON.stringify(sent)) throw new Error('The shop changed while it was uploading. Remove the new online copy and try again with the till idle.')
      return { ops: [], meta: { token: r.token, till: r.till, shopId: r.shop.id, email: r.email, rev: r.rev, confirmed: r.confirmed } }
    })
  })
  sync()
}
export async function joinShop({ email, password, device, shopId }) {
  if (snap.shop) throw new Error('A shop is already open on this device')
  const r = await api('login', { email, password, device, ...(shopId ? { shopId } : {}) })
  if (r.shops) return r.shops
  let main = { v: VERSION, shop: null, ...Object.fromEntries(LISTS.map((k) => [k, []])) }, rev = 0
  for (;;) { const p = await api('sync', { since: rev, ops: [] }, r.token); main = merge(main, p); rev = p.rev; if (!p.more) break }
  await change((n) => { if (n.main) throw new Error('A shop is already open on this device'); return { main, ops: [], meta: { token: r.token, till: r.till, shopId: r.shop.id, email: r.email, rev } } })
  return null
}

// Only when everything has been sent, so no sale can be lost.
export async function logOut() {
  await sync()
  if (snap.waiting) throw new Error('Some changes are not sent yet. Connect to the internet and try again.')
  await api('logout', {}, snap.meta.token)
  await forget()
}

// Wipes this device's copy so it can sign in again. The shop on the server is not touched.
export const forget = () => change(() => EMPTY)

const ORDER = { sales: 'at', log: 'at', deliveries: 'at', repayments: 'at', shifts: 'openedAt' }
export function merge(s, r) {
  const out = { ...s }
  for (const k of LISTS) {
    const ch = r.changes[k]
    if (!ch) continue
    const m = new Map(s[k].map((x) => [x.id, x]))
    ch.del.forEach((id) => m.delete(id))
    ch.up.forEach(({ sameImg, ...x }) => m.set(x.id, sameImg ? { ...x, img: m.get(x.id)?.img ?? '' } : x))
    out[k] = [...m.values()]
    if (ORDER[k]) out[k].sort((a, b) => b[ORDER[k]] - a[ORDER[k]])
  }
  if (r.shop) out.shop = r.shop
  return out
}

let onProblem = () => {}
export const listenForProblems = (f) => { onProblem = f }
const locked = (fn) => (navigator.locks ? navigator.locks.request('paynote-sync', fn) : fn())
let running = null, again = false, soon = 0
export function sync() {
  if (running) { again = true; return running }
  running = locked(cycle).catch((e) => {
    set({ online: false })
    if (e.code === 423 && snap.meta && !snap.meta.paused) change((n) => ({ meta: { ...n.meta, paused: true } }))
    if (e.code === 401) change((n) => ({ meta: { ...n.meta, removed: true } }))
  }).finally(() => { running = null; if (again) { again = false; sync() } })
  return running
}
async function cycle() {
  for (;;) {
    const { ops, meta } = await change(() => ({ tell: false }))
    if (!meta || meta.removed) return
    const batch = ops.slice(0, 50)
    const r = await api('sync', { since: meta.rev, ops: batch }, meta.token)
    const done = new Set(r.results.map((x) => x.id))
    const n = await change((x) => ({ main: merge(x.main, r), ops: x.ops.filter((o) => !done.has(o.id)), meta: { ...x.meta, rev: r.rev, paused: false, ...r.account } }))
    set({ online: true })
    const no = r.results.filter((x) => x.error)
    if (no.length) onProblem(no.map((x) => x.error))
    if (!r.more && !n.ops.length) return
  }
}
// Asks the server to keep these goods for this till while it takes payment. Throws only when another till has them.
// With no connection, or a slow one, selling goes on: a shop must never stop because the internet did.
let lastClaim = Promise.resolve() // one after the other, so letting go can never overtake the next request
export function claim(cart) { const p = lastClaim.then(() => keep(cart)); lastClaim = p.catch(() => {}); return p }
async function keep(cart) {
  if (!snap.meta || snap.meta.removed || !navigator.onLine) return
  // Sales made a moment ago must reach the server first, or it would count their goods as still here.
  if (snap.waiting) await Promise.race([sync(), new Promise((f) => setTimeout(f, 3000))])
  try { await api('reserve', { lines: cart.map(([pid, qty]) => ({ pid, qty })) }, snap.meta.token, 4000) } catch (e) { if (e.code === 409) { sync(); throw e } }
}
const syncSoon = () => { if (!snap.meta) return; clearTimeout(soon); soon = setTimeout(sync, 150) }
function startSync() {
  sync()
  setInterval(() => { if (document.visibilityState === 'visible') sync() }, 10000)
  addEventListener('online', sync)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync() })
}
export const newSalt = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
export async function hashPin(pin, salt) {
  const e = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', e.encode(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: e.encode(salt), iterations: 150000 }, key, 256)
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const remember = (k, v) => { try { localStorage.setItem('paynote-' + k, JSON.stringify(v)) } catch { /* private mode */ } }
export const recall = (k, d) => { try { return JSON.parse(localStorage.getItem('paynote-' + k)) ?? d } catch { return d } }
