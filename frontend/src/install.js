// What this device is, and the browser's own install prompt when it offers one.
import { useSyncExternalStore } from 'react'

let state = { prompt: null, installed: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true }
const subs = new Set(), set = (p) => { state = { ...state, ...p }; subs.forEach((f) => f()) }
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); set({ prompt: e }) })
addEventListener('appinstalled', () => set({ prompt: null, installed: true }))
export const useInstall = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => state)

// Resolves to true when the person said yes. A prompt can only be used once.
export async function install() {
  const e = state.prompt
  if (!e) return false
  set({ prompt: null })
  await e.prompt()
  return (await e.userChoice).outcome === 'accepted'
}

export function deviceOf(ua, touch = 0) {
  const ipad = /Macintosh/.test(ua) && touch > 1
  const kind = /iPhone|iPad|iPod/.test(ua) || ipad ? 'ios' : /Android/.test(ua) ? 'android' : 'computer'
  const mac = kind === 'computer' && /Macintosh/.test(ua)
  return {
    kind,
    // Pages opened inside another app cannot install anything.
    inside: kind !== 'computer' && /FBAN|FBAV|FB_IAB|Instagram|WhatsApp|Line\/|TikTok|musical_ly|Snapchat|; wv\)/.test(ua),
    macSafari: mac && /Version\/[\d.]+ Safari/.test(ua),
  }
}
export const device = deviceOf(navigator.userAgent, navigator.maxTouchPoints)
export const deviceName = { android: 'Android', ios: 'iPhone or iPad', computer: 'Computer' }[device.kind]
// Apple keeps an installed web app and the Safari browser apart, so nothing saved in one shows in the other.
export const apart = device.kind === 'ios' || device.macSafari
