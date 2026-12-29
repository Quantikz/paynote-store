import { readdir, readFile } from 'node:fs/promises'
import pg from 'pg'

pg.types.setTypeParser(20, Number) // bigint; our counters and naira stay far below 2^53

export const makePool = (url) => new pg.Pool({ connectionString: url, max: 10, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000 })

export async function tx(pool, fn) {
  const c = await pool.connect()
  try {
    await c.query('begin')
    const out = await fn(c)
    await c.query('commit')
    return out
  } catch (e) {
    await c.query('rollback').catch(() => {})
    throw e
  } finally { c.release() }
}

export async function migrate(pool) {
  const dir = new URL('../migrations/', import.meta.url)
  await tx(pool, async (c) => {
    await c.query('select pg_advisory_xact_lock(7291)')
    await c.query('create table if not exists migrations (name text primary key, at timestamptz not null default now())')
    const done = new Set((await c.query('select name from migrations')).rows.map((r) => r.name))
    for (const f of (await readdir(dir)).filter((x) => x.endsWith('.sql')).sort()) {
      if (done.has(f)) continue
      await c.query(await readFile(new URL(f, dir), 'utf8'))
      await c.query('insert into migrations (name) values ($1)', [f])
    }
  })
}
