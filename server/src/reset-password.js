// npm run reset-password -- owner@example.com     prints a new temporary password
import { randomBytes } from 'node:crypto'
import { hashPassword, hashRecovery, newRecovery } from './auth.js'
import { makePool } from './db.js'

const email = process.argv[2]?.trim().toLowerCase()
if (!email) { console.error('Give the account email'); process.exit(1) }
const pool = makePool(process.env.DATABASE_URL)
const pw = randomBytes(12).toString('base64url')
const recovery = newRecovery()
const r = await pool.query('update accounts set password = $2, recovery = $3 where email = $1', [email, await hashPassword(pw), hashRecovery(recovery)])
console.log(r.rowCount ? `New password for ${email}: ${pw}\nNew recovery code: ${recovery}\nCheck you are really talking to the owner before you share these.` : 'No account has that email')
await pool.end()
