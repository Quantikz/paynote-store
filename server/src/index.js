import { fileURLToPath } from 'node:url'
import { buildApp } from './app.js'
import { makePool, migrate } from './db.js'

const { DATABASE_URL, PORT = 8080, HOST = '127.0.0.1', TRUST_PROXY = '' } = process.env
if (!DATABASE_URL) { console.error('Set DATABASE_URL first. See server/.env.example.'); process.exit(1) }
const pool = makePool(DATABASE_URL)
pool.on('error', (e) => console.error('Database connection lost:', e.message))
await migrate(pool)
const app = buildApp({ pool, dist: fileURLToPath(new URL('../../frontend/dist', import.meta.url)), trustProxy: TRUST_PROXY ? TRUST_PROXY.split(',') : false, logger: { level: 'warn' } })
await app.listen({ port: Number(PORT), host: HOST })
console.log(`Paynote is running on ${HOST}:${PORT}`)
for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, async () => { await app.close(); await pool.end(); process.exit(0) })
