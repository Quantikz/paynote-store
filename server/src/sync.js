import { apply, LISTS } from '../../frontend/src/core.js'

// Table names come only from this fixed list, never from a request.
const TABLES = LISTS
const PAGE = 1500

const toRow = (t, x) => { if (t !== 'products') return { data: x, img: null }; const { img, ...data } = x; return { data, img: img ?? '' } }
const fromRow = (t, r) => (t === 'products' ? { ...r.data, img: r.img } : r.data)

export async function some(c, shop, t, where, args) {
  const r = await c.query(`select * from ${t} where shop_id = $1 and not deleted and (${where})`, [shop, ...args])
  return r.rows.map((x) => fromRow(t, x))
}

// Loads just the records an operation can touch, so a sale costs the same on day one and after 100,000 sales.
async function loadFor(c, shop, op) {
  const d = op.data ?? {}, str = (v) => (typeof v === 'string' ? v : '')
  const pids = Array.isArray(d.lines) ? d.lines.slice(0, 500).map((l) => str(l?.pid)) : []
  const s = { shop: shop.data, staff: await some(c, shop.id, 'staff', 'true', []), products: [], customers: [], sales: [], held: [], repayments: [], orders: [], shifts: await some(c, shop.id, 'shifts', 'open and till = $2', [Number.isInteger(op.till) ? op.till : 0]), deliveries: [], log: [] }
  let cid = str(d.customerId), oldCid = ''
  if (op.type === 'refund' || op.type === 'editSale') {
    s.sales = await some(c, shop.id, 'sales', 'id = $2', [str(d.id)])
    if (s.sales[0]) { pids.push(...s.sales[0].lines.map((l) => l.pid)); oldCid = s.sales[0].customerId ?? '' }
  }
  // An edit may reach back into a drawer that was already counted, or one on another till.
  if (op.type === 'editSale' && s.sales[0]) s.shifts = await some(c, shop.id, 'shifts', 'id = $2', [s.sales[0].shift])
  if (op.type === 'customer') cid = str(d.id)
  if (op.type === 'product' || op.type === 'removeProduct') s.products = await some(c, shop.id, 'products', 'id = $2 or barcode = $3', [str(d.id), str(d.set?.barcode)])
  else if (pids.length) s.products = await some(c, shop.id, 'products', 'id = any($2)', [pids])
  if (cid || oldCid) s.customers = await some(c, shop.id, 'customers', 'id = any($2)', [[cid, oldCid]])
  if (op.type === 'order' || d.orderId) s.orders = await some(c, shop.id, 'orders', 'id = $2', [str(op.type === 'order' ? d.id : d.orderId)])
  if (op.type === 'unhold') s.held = await some(c, shop.id, 'held', 'id = $2', [str(d.id)])
  if (op.type === 'shiftClose' && s.shifts[0]) {
    s.sales = await some(c, shop.id, 'sales', 'shift_id = $2 or refund_shift_id = $2', [s.shifts[0].id])
    s.repayments = await some(c, shop.id, 'repayments', 'shift_id = $2', [s.shifts[0].id])
  }
  return s
}

export async function write(c, shop, t, x) {
  const rev = ++shop.rev, { data, img } = toRow(t, x)
  if (t === 'products') {
    await c.query(`insert into products (shop_id, id, rev, data, img, img_rev) values ($1,$2,$3,$4,$5,$3)
      on conflict (shop_id, id) do update set rev = $3, deleted = false, data = $4, img = $5, img_rev = case when products.img = $5 then products.img_rev else $3 end`, [shop.id, x.id, rev, data, img])
  } else {
    await c.query(`insert into ${t} (shop_id, id, rev, data) values ($1,$2,$3,$4) on conflict (shop_id, id) do update set rev = $3, deleted = false, data = $4`, [shop.id, x.id, rev, data])
  }
}

async function save(c, shop, before, after) {
  for (const t of TABLES) {
    if (before[t] === after[t]) continue
    const old = new Map(before[t].map((x) => [x.id, x]))
    const now = new Set(after[t].map((x) => x.id))
    // Removals first, so a barcode or an open till is free before it is used again.
    for (const id of old.keys()) if (!now.has(id)) await c.query(`update ${t} set deleted = true, rev = $3 where shop_id = $1 and id = $2`, [shop.id, id, ++shop.rev])
    for (const x of after[t]) if (old.get(x.id) !== x) await write(c, shop, t, x)
  }
  if (before.shop !== after.shop) { shop.data = after.shop; shop.dataRev = ++shop.rev }
}

export async function lockShop(c, id) {
  const r = (await c.query('select id, data, rev, data_rev from shops where id = $1 for update', [id])).rows[0]
  return r && { id: r.id, data: r.data, rev: r.rev, dataRev: r.data_rev }
}
export const saveShop = (c, s) => c.query('update shops set data = $2, rev = $3, data_rev = $4 where id = $1', [s.id, s.data, s.rev, s.dataRev])

export async function importShop(c, shop, state) {
  for (const t of TABLES) for (const x of [...state[t]].reverse()) await write(c, shop, t, x)
  shop.data = state.shop; shop.dataRev = ++shop.rev
}

export async function runOps(c, shop, device, ops) {
  const results = []
  for (const op of ops) {
    const id = typeof op.id === 'string' ? op.id : ''
    // PostgreSQL cannot store a null character, so such a record is turned away before it reaches the database.
    if (!/^[\w-]{1,80}$/.test(id) || JSON.stringify(op).includes('\\u0000')) { results.push({ id, error: 'This record is damaged' }); continue }
    const seen = (await c.query('select error from operations where shop_id = $1 and id = $2', [shop.id, id])).rows[0]
    if (seen) { results.push({ id, error: seen.error }); continue }
    await c.query('savepoint one')
    const rev = shop.rev, data = shop.data, dataRev = shop.dataRev
    let error = null
    try {
      if (op.till !== device.till) throw new Error('This record belongs to another till')
      const before = await loadFor(c, shop, op)
      await save(c, shop, before, apply(before, op))
      // The sale has now taken its goods off the stock, so they no longer need keeping.
      if (op.type === 'sale') await c.query('delete from reservations where device_id = $1', [device.id])
      await c.query('release savepoint one')
    } catch (e) {
      await c.query('rollback to savepoint one')
      Object.assign(shop, { rev, data, dataRev })
      // Connection and disk faults must be retried by the till, not recorded as a refusal.
      if (e.code && !/^2[23]/.test(e.code)) throw e
      error = e.code === '23505' ? 'That clashes with a change made on another device' : e.code ? 'This record is damaged' : e.message
    }
    await c.query('insert into operations (shop_id, id, device_id, type, op, error) values ($1,$2,$3,$4,$5,$6)', [shop.id, id, device.id, String(op.type).slice(0, 40), slim(op), error])
    results.push({ id, error })
  }
  return results
}
// The photo is already in products, so the history does not need a second copy.
const slim = (op) => (op.data?.set?.img ? { ...op, data: { ...op.data, set: { ...op.data.set, img: '(photo)' } } } : op)

// Everything newer than "since", oldest first, one page at a time.
export async function changes(c, shop, since) {
  const parts = TABLES.map((t) => `(select '${t}' as t, id, rev, deleted, data, ${t === 'products' ? "case when img_rev > $2 then img end as img, img_rev <= $2 as same_img" : 'null::text as img, false as same_img'} from ${t} where shop_id = $1 and rev > $2 order by rev limit ${PAGE + 1})`)
  let rows = (await c.query(`select * from (${parts.join(' union all ')}) x order by rev limit ${PAGE + 1}`, [shop.id, since])).rows
  const more = rows.length > PAGE
  if (more) rows = rows.slice(0, PAGE)
  const rev = more ? rows.at(-1).rev : shop.rev
  const out = {}
  for (const r of rows) {
    out[r.t] ??= { up: [], del: [] }
    if (r.deleted) out[r.t].del.push(r.id)
    else out[r.t].up.push(r.t === 'products' ? { ...r.data, ...(r.same_img ? { sameImg: true } : { img: r.img }) } : r.data)
  }
  return { rev, more, changes: out, shop: shop.dataRev > since && shop.dataRev <= rev ? shop.data : null }
}
