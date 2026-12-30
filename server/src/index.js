import { fileURLToPath } from 'node:url'
import { buildApp } from './app.js'
import { makePool, migrate } from './db.js'
import { makeMailer } from './mail.js'

const { DATABASE_URL, PORT = 8080, HOST = '127.0.0.1', TRUST_PROXY = '', RESEND_API_KEY, MAIL_FROM, RESEND_API_URL, ADMIN_EMAIL = '', ADMIN_URL = '', PUBLIC_URL = 'https://www.paynote.site' } = process.env
if (!DATABASE_URL) { console.error('Set DATABASE_URL first. See server/.env.example.'); process.exit(1) }
const pool = makePool(DATABASE_URL)
pool.on('error', (e) => console.error('Database connection lost:', e.message))
await migrate(pool)
const site = PUBLIC_URL.replace(/\/+$/, '')
const mail = makeMailer({ key: RESEND_API_KEY, from: MAIL_FROM, site, api: RESEND_API_URL })
if (!mail) console.log('Password emails are off. Set RESEND_API_KEY and MAIL_FROM to turn them on.')
const app = buildApp({ pool, mail, site, adminUrl: ADMIN_URL.replace(/\/+$/, ''), admins: ADMIN_EMAIL.toLowerCase().split(',').map((x) => x.trim()).filter(Boolean), dist: fileURLToPath(new URL('../../frontend/dist', import.meta.url)), trustProxy: TRUST_PROXY ? TRUST_PROXY.split(',') : false, logger: { level: 'warn' } })
await app.listen({ port: Number(PORT), host: HOST })
console.log(`Paynote is running on ${HOST}:${PORT}`)
for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, async () => { await app.close(); await pool.end(); process.exit(0) })
