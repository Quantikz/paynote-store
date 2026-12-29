// One IndexedDB record holds the shop. Each change reads the newest record, applies a function and saves, inside one
// transaction, so two open tabs cannot overwrite each other's sales.
import { useSyncExternalStore } from 'react'

const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('paynote') : null
let db, state, ready = false
const subs = new Set()
const emit = () => subs.forEach((f) => f())

const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('paynote-pos', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('shop')
  r.onsuccess = () => ok(r.result)
  r.onerror = () => no(r.error)
})
const read = () => new Promise((ok, no) => {
  const r = db.transaction('shop').objectStore('shop').get('main')
  r.onsuccess = () => ok(r.result ?? null)
  r.onerror = () => no(r.error)
})

export async function load() {
  db = await open()
  state = await read()
  ready = true
  emit()
}
channel?.addEventListener('message', async () => { if (db) { state = await read(); emit() } })

// fn gets the newest state and returns the next one, or { state, ...extra }. Errors it throws cancel the save.
export function commit(fn) {
  return new Promise((ok, no) => {
    const tx = db.transaction('shop', 'readwrite')
    const st = tx.objectStore('shop')
    let out, failed
    const r = st.get('main')
    r.onsuccess = () => {
      try {
        out = fn(r.result ?? null)
        st.put(out.state ?? out, 'main')
      } catch (e) { failed = e; tx.abort() }
    }
    tx.oncomplete = () => { state = out.state ?? out; emit(); channel?.postMessage(1); ok(out) }
    tx.onabort = tx.onerror = () => no(failed ?? new Error('Could not save. The phone or computer may be out of space.'))
  })
}
export const useShop = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => state)
export const useReady = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => ready)

export const newSalt = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
export async function hashPin(pin, salt) {
  const e = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', e.encode(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: e.encode(salt), iterations: 150000 }, key, 256)
  return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export const remember = (k, v) => { try { localStorage.setItem('paynote-' + k, JSON.stringify(v)) } catch { /* private mode */ } }
export const recall = (k, d) => { try { return JSON.parse(localStorage.getItem('paynote-' + k)) ?? d } catch { return d } }
