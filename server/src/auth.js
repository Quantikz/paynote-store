import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'

const kdf = promisify(scrypt)
const OPT = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }
export async function hashPassword(pw) {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('base64')}$${(await kdf(pw, salt, 32, OPT)).toString('base64')}`
}
const NOBODY = `scrypt$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(32).toString('base64')}`
// Does the same work when the account does not exist, so timing gives nothing away.
export async function checkPassword(pw, stored) {
  const [, salt, hash] = (stored ?? NOBODY).split('$')
  const ok = timingSafeEqual(await kdf(pw, Buffer.from(salt, 'base64'), 32, OPT), Buffer.from(hash, 'base64'))
  return ok && !!stored
}
export const newToken = () => randomBytes(32).toString('base64url')
export const hashToken = (t) => createHash('sha256').update(t).digest('hex')

// Counts tries in memory. That is enough for the single server this is built for.
export function limiter(max, ms) {
  const m = new Map()
  setInterval(() => { const t = Date.now(); for (const [k, v] of m) if (v.until < t) m.delete(k) }, ms).unref()
  return {
    blocked: (k) => { const v = m.get(k); return !!v && v.until > Date.now() && v.n >= max },
    hit: (k) => { const t = Date.now(), v = m.get(k); if (!v || v.until < t) m.set(k, { n: 1, until: t + ms }); else v.n++ },
    clear: (k) => m.delete(k),
  }
}
