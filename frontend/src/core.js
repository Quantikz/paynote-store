// All shop rules live here as pure functions on one state object. The till and the server both run this file, so they
// can never disagree. Every change is an operation { id, type, at, by, till, ok, data } passed to apply().
// Money is whole naira. Quantities may be fractional for goods sold by the kilo.

export const VERSION = 3
export const METHODS = ['Cash', 'Transfer', 'Card', 'Credit']
export const payName = (m) => (m === 'Credit' ? 'Pay later' : m) // what people read
export const ROLES = ['Cashier', 'Manager', 'Stock keeper', 'Owner']

// yes = allowed, ask = needs a manager or owner PIN, no = not allowed
export const RULES = [
  ['sell', 'Sell and take payment', { Cashier: 'yes', Manager: 'yes', 'Stock keeper': 'no', Owner: 'yes' }],
  ['discount', 'Give a discount', { Cashier: 'ask', Manager: 'yes', 'Stock keeper': 'no', Owner: 'yes' }],
  ['refund', 'Refund a sale', { Cashier: 'ask', Manager: 'yes', 'Stock keeper': 'no', Owner: 'yes' }],
  ['edit', 'Edit a finished receipt', { Cashier: 'no', Manager: 'no', 'Stock keeper': 'no', Owner: 'yes' }],
  ['products', 'Add products and change prices', { Cashier: 'no', Manager: 'yes', 'Stock keeper': 'no', Owner: 'yes' }],
  ['receive', 'Receive deliveries', { Cashier: 'no', Manager: 'yes', 'Stock keeper': 'yes', Owner: 'yes' }],
  ['customers', 'Manage customers and credit', { Cashier: 'yes', Manager: 'yes', 'Stock keeper': 'no', Owner: 'yes' }],
  ['cashup', 'Cash up the till', { Cashier: 'yes', Manager: 'yes', 'Stock keeper': 'no', Owner: 'yes' }],
  ['reports', 'See profit and reports', { Cashier: 'no', Manager: 'yes', 'Stock keeper': 'no', Owner: 'yes' }],
  ['staff', 'Manage staff and settings', { Cashier: 'no', Manager: 'no', 'Stock keeper': 'no', Owner: 'yes' }],
]
export const can = (role, action) => RULES.find((r) => r[0] === action)?.[2][role] ?? 'no'

export const uid = () => (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2))
export const naira = (n) => (n < 0 ? '−' : '') + '₦' + Math.abs(Math.round(n || 0)).toLocaleString('en-NG')
export const whole = (v) => Math.max(0, Math.round(Number(String(v ?? '').replace(/[^0-9.]/g, '')) || 0))
export const qtyOf = (v) => Math.max(0, Math.round((Number(String(v ?? '').replace(/[^0-9.]/g, '')) || 0) * 1000) / 1000)
const r3 = (n) => Math.round(n * 1000) / 1000
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` }
export const sameDay = (a, b) => dayKey(a) === dayKey(b)

export const step = (p) => (p.unit === 'kg' ? 0.5 : 1)
export const lineTotal = (price, qty) => Math.round(price * qty)

// Prices already include VAT, so it is taken out of the discounted price.
const vatIn = (state, vatable, sub, total) => { const rate = state.shop.vatRate || 0; return sub ? Math.round(((vatable * (total / sub)) * rate) / (100 + rate)) : 0 }

export function totals(state, cart, { customerId, discount = 0 } = {}) {
  let sub = 0
  let vatable = 0
  const lines = []
  for (const [id, qty] of cart) {
    const p = state.products.find((x) => x.id === id)
    if (!p) continue
    const sum = lineTotal(p.price, qty)
    sub += sum
    if (p.vat) vatable += sum
    lines.push({ pid: p.id, name: p.name, unit: p.unit, qty, price: p.price, cost: p.cost, vat: !!p.vat, sum })
  }
  const member = customerId ? Math.round((sub * (state.shop.memberPct || 0)) / 100) : 0
  const disc = Math.min(sub, member + whole(discount))
  const total = sub - disc
  const vat = vatIn(state, vatable, sub, total)
  return { lines, sub, member, manual: disc - member > 0 ? disc - member : 0, disc, total, vat }
}

export const paidSum = (pays) => pays.reduce((a, p) => a + p.a, 0)

// Only cash may exceed what is owed, because only cash can give change.
export function addPay(pays, method, amount, total) {
  const left = total - paidSum(pays)
  const a = method === 'Cash' ? whole(amount) : Math.min(whole(amount), left)
  return a > 0 && left > 0 ? [...pays, { m: method, a }] : pays
}

// Several ways to pay one bill, as typed: { Cash: '2000', Transfer: '1700' }. ok means it can be saved.
export function splitPays(amounts, total) {
  const pays = METHODS.map((m) => ({ m, a: whole(amounts[m]) })).filter((p) => p.a > 0)
  const over = paidSum(pays.filter((p) => p.m !== 'Cash')) - total, rest = total - paidSum(pays)
  return { pays, left: Math.max(0, rest), change: over > 0 ? 0 : Math.max(0, -rest), over: Math.max(0, over), ok: rest <= 0 && over <= 0 }
}

// What the goods in the shop are worth now. Oversold goods count as none. noCost: how many have no cost price yet.
export function stockValue(s) {
  const has = s.products.filter((p) => p.stock > 0), sum = (k) => has.reduce((a, p) => a + lineTotal(p[k], p.stock), 0)
  return { sell: sum('price'), cost: sum('cost'), noCost: has.filter((p) => !p.cost).length }
}


// ---- operations ----
const fail = (m) => { throw new Error(m) }
const isNum = (v, max = 1e12) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max
const isInt = (v) => isNum(v) && Number.isInteger(v)
const isStr = (v, max = 200) => typeof v === 'string' && v.length <= max
const isId = (v) => typeof v === 'string' && /^[\w-]{1,80}$/.test(v)
const need = (ok, what) => ok || fail(`This record is damaged (${what})`)

const PERMIT = {
  sale: 'sell', order: 'sell', hold: 'sell', unhold: 'sell', refund: 'refund', editSale: 'edit', repay: 'customers', customer: 'customers', shiftOpen: 'cashup', shiftClose: 'cashup',
  payOut: 'cashup', receive: 'receive', product: 'products', removeProduct: 'products', staff: 'staff', shop: 'staff',
}
export const TYPES = Object.keys(PERMIT)
export const makeOp = (type, data, { by, till = 1, ok = null }) => ({ id: uid(), type, at: Date.now(), by, till, ok, data })

export function checkOp(op) {
  need(op && typeof op === 'object' && isId(op.id), 'id')
  need(TYPES.includes(op.type), 'type')
  need(Number.isInteger(op.at) && op.at > 1.7e12 && op.at < Date.now() + 864e5, 'time')
  need(isId(op.by), 'staff'); need(isInt(op.till) && op.till > 0, 'till'); need(op.ok == null || isId(op.ok), 'approval')
  need(op.data && typeof op.data === 'object', 'details')
  return op
}

const put = (list, item) => (list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list])
const patch = (list, id, fn) => list.map((x) => (x.id === id ? fn(x) : x))
export const openShift = (s, till = 1) => s.shifts.find((x) => !x.closedAt && x.till === till)
export const nextSeq = (s, till = 1) => 1 + s.sales.reduce((a, x) => (x.till === till && x.seq > a ? x.seq : a), 1000)
export const saleNo = (till, seq) => (till === 1 ? String(seq) : `${till}-${seq}`)
export const cashIn = (sale) => sale.pays.filter((p) => p.m === 'Cash').reduce((a, p) => a + p.a, 0) - sale.change
const creditOf = (sale) => sale.pays.filter((p) => p.m === 'Credit').reduce((a, p) => a + p.a, 0)

// Works out a sale on the till. The result is a finished fact: goods have left and money has changed hands,
// so the server records it as it happened even if prices have changed since.
export function makeSale(s, { cart, pays, customerId = null, discount = 0, till = 1, orderId = null }) {
  const t = totals(s, cart, { customerId, discount })
  if (!t.lines.length) fail('The basket is empty')
  // Checked here, on the till, and not again by the server: two tills that sold the last one while offline both really sold it.
  for (const [id, n] of cart) { const p = s.products.find((x) => x.id === id); if (p && n > canSell(p)) fail(tooMany(p)) }
  if (paidSum(pays) < t.total) fail('The sale is not fully paid')
  const credit = creditOf({ pays })
  const cust = s.customers.find((c) => c.id === customerId)
  if (credit) {
    if (!cust) fail('Choose a customer before selling on credit')
    if (cust.owe + credit > cust.limit) fail(`${cust.name} would go over the ${naira(cust.limit)} credit limit`)
  }
  const seq = nextSeq(s, till)
  return { ...(orderId ? { orderId } : {}), seq, no: saleNo(till, seq), customerId, customer: cust?.name ?? '', lines: t.lines, sub: t.sub, member: t.member, disc: t.disc, vat: t.vat, total: t.total, pays, change: paidSum(pays) - t.total }
}

// Corrects a finished sale. items: [{ pid, qty, price }]. Goods already on the receipt keep their name and cost.
export function makeEdit(s, sale, { items, pays, disc = 0, customerId = null, why = '' }) {
  const lines = items.filter((i) => i.qty > 0).map((i) => {
    const old = sale.lines.find((l) => l.pid === i.pid), p = s.products.find((x) => x.id === i.pid)
    const l = old ?? (p ? { pid: p.id, name: p.name, unit: p.unit, cost: p.cost, vat: !!p.vat } : fail('That product was removed'))
    if (p && i.qty - (old?.qty ?? 0) > canSell(p)) fail(tooMany(p))
    return { ...l, qty: i.qty, price: i.price, sum: lineTotal(i.price, i.qty) }
  })
  if (!lines.length) fail('A receipt needs at least one item. To cancel it, return the goods instead.')
  const t = editTotals(s, lines, disc), cust = s.customers.find((c) => c.id === customerId)
  if (paidSum(pays) < t.total) fail('The payment is less than the total')
  const more = creditOf({ pays }) - (sale.customerId === customerId ? creditOf(sale) : 0)
  if (creditOf({ pays }) && !cust) fail('Choose the customer who will pay later')
  if (more > 0 && cust.owe + more > cust.limit) fail(`${cust.name} may owe ${naira(cust.limit)} at most. You can raise it in Customers.`)
  return { id: sale.id, edit: sale.edits?.length ?? 0, lines, ...t, pays, change: paidSum(pays) - t.total, customerId: cust?.id ?? null, customer: cust?.name ?? '', why }
}
export function editTotals(s, lines, disc) {
  const sub = lines.reduce((a, l) => a + l.sum, 0), d = Math.min(sub, whole(disc)), total = sub - d
  return { sub, disc: d, total, vat: vatIn(s, lines.reduce((a, l) => a + (l.vat ? l.sum : 0), 0), sub, total) }
}

function checkSale(d, till) {
  need(isInt(d.seq) && d.no === saleNo(till, d.seq), 'sale number')
  need(d.customerId === null || isId(d.customerId), 'customer'); need(isStr(d.customer), 'customer'); need(d.orderId === undefined || isId(d.orderId), 'order')
  need(Array.isArray(d.lines) && d.lines.length > 0 && d.lines.length <= 500, 'items')
  for (const l of d.lines) need(isId(l.pid) && isStr(l.name) && isStr(l.unit, 20) && isNum(l.qty, 1e6) && l.qty > 0 && isInt(l.price) && isInt(l.cost) && typeof l.vat === 'boolean' && l.sum === lineTotal(l.price, l.qty), 'item')
  need(d.sub === d.lines.reduce((a, l) => a + l.sum, 0), 'subtotal')
  need(isInt(d.disc) && isInt(d.member) && d.member <= d.disc && d.disc <= d.sub && d.total === d.sub - d.disc && isInt(d.vat) && d.vat <= d.total, 'total')
  need(Array.isArray(d.pays) && d.pays.length <= 50 && d.pays.every((p) => METHODS.includes(p.m) && isInt(p.a) && p.a > 0), 'payment')
  const cash = d.pays.filter((p) => p.m === 'Cash').reduce((a, p) => a + p.a, 0)
  need(d.change === paidSum(d.pays) - d.total && d.change >= 0 && d.change <= cash, 'change')
  need(!creditOf(d) || d.customerId, 'credit')
}

const fields = {
  shop: { name: 60, kind: 40, address: 200, phone: 40, tin: 40, footer: 200, bank: 60, accountName: 80, accountNo: 40 },
  product: { name: 60, unit: 20, cat: 24, barcode: 60, expiry: 10, tint: 9 },
}

const DO = {
  sale(s, op, me, log) {
    const d = op.data
    checkSale(d, op.till)
    if (d.disc > d.member && !op.ok && can(me.role, 'discount') !== 'yes') fail('A discount needs a manager')
    const shift = openShift(s, op.till) ?? { id: 'shift-' + op.id, till: op.till, openedAt: op.at, by: me.name, float: 0, outs: [] }
    const credit = creditOf(d)
    const cust = s.customers.find((c) => c.id === d.customerId)
    if (credit && !cust) fail('The customer for this credit sale no longer exists')
    if (credit && cust.owe + credit > cust.limit) log(`${cust.name} went over the credit limit on sale ${d.no}`)
    const sale = { id: op.id, seq: d.seq, no: d.no, at: op.at, till: op.till, staff: me.name, shift: shift.id, customerId: d.customerId, customer: d.customer, lines: d.lines, sub: d.sub, disc: d.disc, total: d.total, vat: d.vat, pays: d.pays, change: d.change }
    return {
      ...s, sales: put(s.sales, sale), shifts: put(s.shifts, shift),
      orders: d.orderId ? patch(s.orders, d.orderId, (o) => ({ ...o, status: 'done', saleNo: d.no })) : s.orders,
      products: s.products.map((p) => { const q = d.lines.filter((l) => l.pid === p.id).reduce((a, l) => a + l.qty, 0); return q ? { ...p, stock: r3(p.stock - q) } : p }),
      customers: d.customerId ? patch(s.customers, d.customerId, (c) => ({ ...c, spent: (c.spent || 0) + d.total, owe: c.owe + credit, dueAt: credit && !c.owe ? op.at + 14 * 864e5 : c.dueAt ?? null })) : s.customers,
    }
  },
  // Orders arrive from the shop's customer link. Staff mark them packed or cancel them; a sale finishes them.
  order(s, op) {
    const o = s.orders.find((x) => x.id === op.data.id) ?? fail('That order was not found')
    need(['new', 'ready', 'cancelled'].includes(op.data.status), 'order')
    if (o.status === 'done') fail(`Order ${o.code} was already paid`)
    if (o.status === 'cancelled') fail(`Order ${o.code} was already cancelled`)
    return { ...s, orders: patch(s.orders, o.id, (x) => ({ ...x, status: op.data.status })) }
  },
  refund(s, op, me, log) {
    const sale = s.sales.find((x) => x.id === op.data.id) ?? fail('That sale was not found')
    if (sale.refundedAt) fail(`Sale ${sale.no} was already refunded`)
    const shift = openShift(s, op.till) ?? { id: 'shift-' + op.id, till: op.till, openedAt: op.at, by: me.name, float: 0, outs: [] }
    const credit = creditOf(sale)
    // Credit the customer already paid back returns to them as cash.
    const creditBack = Math.min(credit, s.customers.find((c) => c.id === sale.customerId)?.owe ?? 0)
    log(`Refunded sale ${sale.no}, ${naira(sale.total)}`)
    return {
      ...s, shifts: put(s.shifts, shift),
      sales: patch(s.sales, sale.id, (x) => ({ ...x, refundedAt: op.at, refundedBy: s.staff.find((y) => y.id === op.ok)?.name ?? me.name, refundShift: shift.id, refundCash: cashIn(x) + credit - creditBack })),
      products: s.products.map((p) => { const q = sale.lines.filter((l) => l.pid === p.id).reduce((a, l) => a + l.qty, 0); return q ? { ...p, stock: r3(p.stock + q) } : p }),
      customers: sale.customerId ? patch(s.customers, sale.customerId, (c) => ({ ...c, spent: Math.max(0, (c.spent || 0) - sale.total), owe: c.owe - creditBack })) : s.customers,
    }
  },
  // The owner corrects a finished sale. Stock, the customer's debt and the drawer move by the difference only,
  // and what the receipt said before is kept on it.
  editSale(s, op, me, log) {
    const d = op.data, sale = s.sales.find((x) => x.id === d.id) ?? fail('That receipt was not found')
    if (sale.refundedAt) fail(`Receipt ${sale.no} was refunded, so it cannot be changed`)
    need(isInt(d.edit) && isStr(d.why), 'change')
    if (d.edit !== (sale.edits?.length ?? 0)) fail(`Receipt ${sale.no} was just changed on another device. Open it again.`)
    checkSale({ ...d, seq: sale.seq, no: sale.no, member: 0 }, sale.till)
    need(new Set(d.lines.map((l) => l.pid)).size === d.lines.length, 'items')
    const now = { lines: d.lines, sub: d.sub, disc: d.disc, total: d.total, vat: d.vat, pays: d.pays, change: d.change, customerId: d.customerId, customer: d.customer }
    const before = Object.fromEntries(Object.keys(now).map((k) => [k, sale[k]]))
    if (d.customerId && !s.customers.some((c) => c.id === d.customerId)) fail('That customer was not found')
    const was = (c, v) => (c.id === sale.customerId ? v : 0), is = (c, v) => (c.id === d.customerId ? v : 0)
    const qty = (lines, id) => lines.filter((l) => l.pid === id).reduce((a, l) => a + l.qty, 0)
    log(`Edited receipt ${sale.no}: ${sale.total === d.total ? `total still ${naira(d.total)}` : `${naira(sale.total)} to ${naira(d.total)}`}${d.why.trim() ? `. ${d.why.trim()}` : ''}`)
    return {
      ...s,
      sales: patch(s.sales, sale.id, (x) => ({ ...x, ...now, edits: [...(x.edits ?? []), { at: op.at, by: me.name, why: d.why.trim(), before }] })),
      products: s.products.map((p) => { const q = r3(qty(sale.lines, p.id) - qty(d.lines, p.id)); return q ? { ...p, stock: r3(p.stock + q), full: Math.max(p.full, r3(p.stock + q)) } : p }),
      customers: s.customers.map((c) => {
        if (c.id !== sale.customerId && c.id !== d.customerId) return c
        const owe = c.owe - was(c, creditOf(sale)) + is(c, creditOf(d))
        if (owe < 0) fail(`${c.name} has already paid back part of this receipt. Return the goods instead.`)
        return { ...c, owe, spent: Math.max(0, (c.spent || 0) - was(c, sale.total) + is(c, d.total)), dueAt: owe && !c.owe ? op.at + 14 * 864e5 : c.dueAt ?? null }
      }),
      // An open drawer adds itself up. A finished count is corrected, so a wrongly typed payment stops showing as missing cash.
      shifts: patch(s.shifts, sale.shift, (x) => (x.closedAt && cashIn(d) !== cashIn(sale) ? { ...x, expected: x.expected + cashIn(d) - cashIn(sale) } : x)),
    }
  },
  repay(s, op, me, log) {
    const c = s.customers.find((x) => x.id === op.data.customerId) ?? fail('That customer was not found')
    need(['Cash', 'Transfer', 'Card'].includes(op.data.m), 'payment')
    const a = Math.min(whole(op.data.a), c.owe)
    if (a <= 0) fail('Enter an amount they owe')
    const shift = openShift(s, op.till) ?? { id: 'shift-' + op.id, till: op.till, openedAt: op.at, by: me.name, float: 0, outs: [] }
    log(`${c.name} paid back ${naira(a)} by ${op.data.m.toLowerCase()}`)
    return { ...s, shifts: put(s.shifts, shift), customers: patch(s.customers, c.id, (x) => ({ ...x, owe: x.owe - a })), repayments: put(s.repayments, { id: op.id, at: op.at, customerId: c.id, name: c.name, a, m: op.data.m, staff: me.name, shift: shift.id }) }
  },
  customer(s, op, me) {
    const d = op.data
    need(isId(d.id) && isStr(d.name, 60) && isStr(d.phone, 40) && isInt(d.limit), 'customer')
    if (!d.name.trim()) fail('Give the customer a name')
    const old = s.customers.find((x) => x.id === d.id)
    const limit = can(me.role, 'reports') === 'yes' ? d.limit : old?.limit ?? 0
    return { ...s, customers: put(s.customers, { owe: 0, spent: 0, dueAt: null, ...old, id: d.id, name: d.name.trim(), phone: d.phone, limit }) }
  },
  shiftOpen(s, op, me) {
    need(isInt(op.data.float), 'opening cash')
    const open = openShift(s, op.till)
    return { ...s, shifts: put(s.shifts, open ? { ...open, float: op.data.float } : { id: op.id, till: op.till, openedAt: op.at, by: me.name, float: op.data.float, outs: [] }) }
  },
  payOut(s, op, me, log) {
    need(isInt(op.data.a) && isStr(op.data.why), 'amount')
    if (!op.data.a) fail('Enter an amount')
    const shift = openShift(s, op.till) ?? { id: 'shift-' + op.id, till: op.till, openedAt: op.at, by: me.name, float: 0, outs: [] }
    log(`Took ${naira(op.data.a)} from till ${op.till}: ${op.data.why || 'no reason given'}`)
    return { ...s, shifts: put(s.shifts, { ...shift, outs: [...shift.outs, { a: op.data.a, why: op.data.why, at: op.at }] }) }
  },
  shiftClose(s, op, me, log) {
    need(isInt(op.data.counted), 'count')
    const open = openShift(s, op.till) ?? fail('This till is already closed')
    const { expected } = drawer(s, open)
    log(`Closed till ${op.till}: counted ${naira(op.data.counted)}, expected ${naira(expected)}`)
    return { ...s, shifts: put(s.shifts, { ...open, closedAt: op.at, closedBy: me.name, counted: op.data.counted, expected }) }
  },
  receive(s, op, me, log) {
    const d = op.data
    need(isStr(d.supplier, 80) && Array.isArray(d.lines) && d.lines.length <= 500 && d.lines.every((l) => isId(l.pid) && isStr(l.name) && isNum(l.qty, 1e6) && isInt(l.cost) && (l.expiry === '' || /^\d{4}-\d\d-\d\d$/.test(l.expiry))), 'delivery')
    const good = d.lines.filter((l) => l.qty > 0)
    if (!good.length) fail('Add at least one product')
    const value = good.reduce((a, l) => a + lineTotal(l.cost, l.qty), 0)
    log(`Received ${naira(value)} of stock from ${d.supplier || 'a supplier'}`)
    return {
      ...s, deliveries: put(s.deliveries, { id: op.id, at: op.at, supplier: d.supplier, lines: good, value, staff: me.name }),
      products: s.products.map((p) => { const l = good.find((x) => x.pid === p.id); if (!l) return p; const stock = r3(p.stock + l.qty); return { ...p, stock, cost: l.cost, full: Math.max(p.full, stock), expiry: l.expiry || p.expiry } }),
    }
  },
  // Only the fields that changed are sent, and stock as a difference, so an edit never undoes a sale made elsewhere.
  product(s, op, me, log) {
    const d = op.data, set = d.set ?? {}
    need(isId(d.id) && typeof d.add === 'number' && Number.isFinite(d.add), 'product')
    for (const [k, v] of Object.entries(set)) {
      if (fields.product[k]) need(isStr(v, fields.product[k]), k)
      else if (k === 'price' || k === 'cost') need(isInt(v), k)
      else if (k === 'low') need(isNum(v), k)
      else if (k === 'vat') need(typeof v === 'boolean', k)
      else if (k === 'img') need(isStr(v, 200000) && /^$|^\/products\/[\w-]+\.webp$|^data:image\/(webp|jpeg|png);base64,[\w+/=]+$/.test(v), k)
      else fail('This record is damaged (product)')
    }
    const old = s.products.find((x) => x.id === d.id)
    if (!old && !d.isNew) fail('That product was removed on another device')
    const p = { unit: 'each', cat: '', barcode: '', expiry: '', tint: '#fff0b8', img: '', cost: 0, price: 0, low: 0, vat: false, stock: 0, full: 1, name: '', ...old, ...set, id: d.id }
    p.name = p.name.trim(); p.stock = r3(p.stock + d.add); p.full = Math.max(old?.full ?? 0, p.stock, 1)
    if (!p.name) fail('Give the product a name')
    if (!p.price) fail('Set a selling price')
    if (p.barcode && s.products.some((x) => x.id !== p.id && x.barcode === p.barcode)) fail('Another product already uses that barcode')
    if (!old) log(`Added ${p.name}`)
    else {
      const diff = []
      if (old.price !== p.price) diff.push(`price ${naira(old.price)} to ${naira(p.price)}`)
      if (d.add) diff.push(`stock ${old.stock} to ${p.stock}`)
      if (diff.length) log(`${p.name}: ${diff.join(', ')}`)
    }
    return { ...s, products: put(s.products, p) }
  },
  removeProduct(s, op, me, log) {
    const p = s.products.find((x) => x.id === op.data.id)
    if (!p) return s
    log(`Removed ${p.name}`)
    return { ...s, products: s.products.filter((x) => x.id !== p.id) }
  },
  hold(s, op, me) {
    const d = op.data
    need(Array.isArray(d.cart) && d.cart.length > 0 && d.cart.length <= 500 && d.cart.every((l) => Array.isArray(l) && isId(l[0]) && isNum(l[1], 1e6)) && (d.customerId === null || isId(d.customerId)) && isInt(d.discount) && (d.orderId === undefined || isId(d.orderId)), 'held sale')
    return { ...s, held: put(s.held, { id: op.id, at: op.at, by: me.name, cart: d.cart, customerId: d.customerId, discount: d.discount, ...(d.orderId ? { orderId: d.orderId } : {}) }) }
  },
  unhold(s, op) {
    if (!s.held.some((x) => x.id === op.data.id)) fail('Another till already brought that sale back')
    return { ...s, held: s.held.filter((x) => x.id !== op.data.id) }
  },
  staff(s, op, me, log) {
    const d = op.data
    need(isId(d.id) && isStr(d.name, 40) && ROLES.includes(d.role) && typeof d.active === 'boolean', 'staff')
    need(d.hash === undefined || (/^[0-9a-f]{64}$/.test(d.hash) && /^[0-9a-f]{32}$/.test(d.salt)), 'PIN')
    const old = s.staff.find((x) => x.id === d.id), name = d.name.trim()
    if (!name) fail('Give them a name')
    if (!old && !d.hash) fail('Choose a 4 digit PIN')
    if (s.staff.some((x) => x.id !== d.id && x.name.toLowerCase() === name.toLowerCase())) fail('Someone already has that name')
    const one = { ...old, id: d.id, name, role: d.role, active: d.active, ...(d.hash ? { hash: d.hash, salt: d.salt } : {}) }
    const staff = old ? patch(s.staff, d.id, () => one) : [...s.staff, one]
    if (!staff.some((x) => x.role === 'Owner' && x.active)) fail('Keep at least one active owner')
    log(`${old ? 'Changed' : 'Added'} staff: ${name}, ${d.role}`)
    return { ...s, staff }
  },
  shop(s, op) {
    const d = op.data
    for (const [k, v] of Object.entries(d)) {
      if (fields.shop[k]) need(isStr(v, fields.shop[k]), k)
      else if (k === 'vatRate' || k === 'memberPct') need(isNum(v, 100), k)
      else if (k === 'target') need(isInt(v), k)
      else if (k === 'addCat' || k === 'dropCat') need(isStr(v, 24) && v.trim() && v !== 'All', k)
      else fail('This record is damaged (settings)')
    }
    if (d.name !== undefined && !d.name.trim()) fail('Your shop needs a name')
    const { addCat, dropCat, ...rest } = d
    let cats = s.shop.cats
    if (addCat && !cats.includes(addCat)) cats = [...cats, addCat]
    if (dropCat) cats = cats.filter((x) => x !== dropCat)
    return { ...s, shop: { ...s.shop, ...rest, cats } }
  },
}

export function apply(s, op) {
  checkOp(op)
  const me = s.staff.find((x) => x.id === op.by) ?? fail('That staff member was not found')
  // A sale already happened, so it is kept even if the person was switched off while their till was offline.
  if (!me.active && op.type !== 'sale') fail(`${me.name} can no longer sign in`)
  const action = PERMIT[op.type], rule = can(me.role, action)
  const bossOk = (a) => { const b = s.staff.find((x) => x.id === op.ok); return !!b && b.active && can(b.role, a) === 'yes' }
  if (rule === 'no') fail(`A ${me.role.toLowerCase()} cannot do that`)
  if (rule === 'ask' && !bossOk(action)) fail('A manager has to allow that')
  if (op.type === 'sale' && op.ok && !bossOk('discount')) fail('A manager has to allow that discount')
  const lines = []
  const out = DO[op.type](s, op, me, (what) => lines.push(what))
  return lines.length ? { ...out, log: [...lines.map((what, i) => ({ id: `${op.id}-${i}`, at: op.at, who: me.name, what })), ...out.log.filter((l) => !l.id?.startsWith(op.id))] } : out
}

export function drawer(s, shift) {
  if (!shift) return { float: 0, sales: 0, repaid: 0, refunds: 0, outs: 0, expected: 0 }
  const sales = s.sales.filter((x) => x.shift === shift.id).reduce((a, x) => a + cashIn(x), 0)
  const repaid = s.repayments.filter((x) => x.shift === shift.id && x.m === 'Cash').reduce((a, x) => a + x.a, 0)
  const refunds = s.sales.filter((x) => x.refundShift === shift.id).reduce((a, x) => a + x.refundCash, 0)
  const outs = shift.outs.reduce((a, x) => a + x.a, 0)
  return { float: shift.float, sales, repaid, refunds, outs, expected: shift.float + sales + repaid - refunds - outs }
}

// How much of a product can still be sold, and what to say when someone wants more.
export const canSell = (p) => Math.max(0, p.unit === 'kg' ? p.stock : Math.floor(p.stock))
export const tooMany = (p) => { const n = canSell(p); return n ? `Only ${n}${p.unit === 'kg' ? ' kg' : ''} of ${p.name} left` : `${p.name} is finished` }
export const isLow = (p) => p.stock <= p.low
export const expiresSoon = (p, now = Date.now()) => {
  if (!p.expiry) return false
  const [y, m, d] = p.expiry.split('-').map(Number)
  return new Date(y, m - 1, d).getTime() - now < 7 * 864e5
}

export function daily(s, day = Date.now()) {
  const sales = s.sales.filter((x) => sameDay(x.at, day) && !x.refundedAt)
  const total = sales.reduce((a, x) => a + x.total, 0)
  const cost = sales.reduce((a, x) => a + x.lines.reduce((b, l) => b + lineTotal(l.cost, l.qty), 0), 0)
  const vat = sales.reduce((a, x) => a + x.vat, 0)
  const hours = Array(24).fill(0)
  const mix = Object.fromEntries(METHODS.map((m) => [m, 0]))
  const items = {}
  for (const x of sales) {
    hours[new Date(x.at).getHours()] += x.total
    for (const p of x.pays) mix[p.m] += p.a
    mix.Cash -= x.change
    for (const l of x.lines) {
      items[l.pid] ??= { pid: l.pid, name: l.name, unit: l.unit, qty: 0, sum: 0 }
      items[l.pid].qty = r3(items[l.pid].qty + l.qty)
      items[l.pid].sum += l.sum
    }
  }
  return { count: sales.length, total, vat, profit: total - vat - cost, hours, mix, best: Object.values(items).sort((a, b) => b.sum - a.sum).slice(0, 5) }
}

const TINT = ['#fff0b8', '#ffdcd6', '#ffe3b3', '#d8efc6', '#cdebf8', '#f6e6c8', '#ffdcc2', '#d9e6ee']
export const tintFor = (name) => TINT[[...String(name)].reduce((a, c) => a + c.charCodeAt(0), 0) % TINT.length]

// name, price, cost, unit, category, photo, tint, stock, full, low
const SAMPLE = [
  ['Bananas', 1500, 1100, 'bunch', 'Fruit', 'banana', '#fff0b8', 34, 47, 8], ['Tomatoes', 1800, 1350, 'kg', 'Vegetables', 'regular-tomato', '#ffd9d2', 26, 45, 8],
  ['Royal Gala apple', 600, 430, 'each', 'Fruit', 'royal-gala', '#ffdcd6', 120, 136, 20], ['Onions', 1300, 950, 'kg', 'Vegetables', 'yellow-onion', '#f6e6c8', 61, 76, 10],
  ['Orange', 200, 130, 'each', 'Fruit', 'orange', '#ffe3b3', 210, 330, 40], ['Mango', 500, 340, 'each', 'Fruit', 'mango', '#ffdcc2', 58, 126, 15],
  ['Red pepper', 600, 420, 'each', 'Vegetables', 'red-bell-pepper', '#ffd5cf', 64, 83, 12], ['Irish potatoes', 2200, 1700, 'kg', 'Vegetables', 'floury-potato', '#f5e7bd', 48, 79, 10],
  ['Watermelon', 2500, 1800, 'each', 'Fruit', 'watermelon', '#d8efc6', 15, 38, 5], ['Pineapple', 1500, 1050, 'each', 'Fruit', 'pineapple', '#f3ecb6', 29, 42, 6],
  ['Avocado', 500, 330, 'each', 'Fruit', 'avocado', '#dfe9c9', 37, 74, 10], ['Carrots', 1400, 1000, 'kg', 'Vegetables', 'carrots', '#ffdfc4', 40, 48, 8],
  ['Pawpaw', 1800, 1300, 'each', 'Fruit', 'papaya', '#ffe0bd', 5, 28, 6], ['Cabbage', 1200, 850, 'each', 'Vegetables', 'cabbage', '#e0f0cc', 22, 40, 6],
  ['Cucumber', 400, 260, 'each', 'Vegetables', 'cucumber', '#d3ebd6', 53, 80, 12], ['Sweet potatoes', 900, 640, 'kg', 'Vegetables', 'sweet-potato', '#f7dccb', 57, 80, 10],
  ['Ginger', 3500, 2700, 'kg', 'Vegetables', 'ginger', '#f3e4cb', 3, 20, 4], ['Lemon', 350, 220, 'each', 'Fruit', 'lemon', '#fff2a8', 46, 78, 10],
]
export const KINDS = {
  Supermarket: ['Fruit', 'Vegetables', 'Drinks', 'Dairy', 'Household'],
  Pharmacy: ['Medicine', 'Vitamins', 'Baby', 'Personal care'],
  Boutique: ['Women', 'Men', 'Children', 'Shoes', 'Bags'],
  Electronics: ['Phones', 'Accessories', 'TV and audio', 'Computers'],
  'Corner shop': ['Food', 'Drinks', 'Household'],
}

export function newState({ shopName, kind, owner, sample }) {
  return {
    v: VERSION,
    shop: { name: shopName, kind, address: '', phone: '', tin: '', footer: 'Thank you for shopping with us', vatRate: 7.5, memberPct: sample ? 5 : 0, target: sample ? 100000 : 0, bank: '', accountName: '', accountNo: '', cats: sample ? ['Fruit', 'Vegetables'] : KINDS[kind] ?? [] },
    staff: [{ id: uid(), role: 'Owner', active: true, ...owner }],
    products: sample ? SAMPLE.map(([name, price, cost, unit, cat, img, tint, stock, full, low]) => ({ id: uid(), name, price, cost, unit, cat, img: `/products/${img}.webp`, tint, stock, full, low, vat: false, barcode: '', expiry: '' })) : [],
    customers: sample ? [{ id: uid(), name: 'Hauwa Bello (sample)', phone: '', limit: 50000, owe: 0, spent: 0, dueAt: null }] : [],
    sales: [], held: [], repayments: [], shifts: [], deliveries: [], orders: [], log: [],
  }
}

export const LISTS = ['staff', 'products', 'customers', 'sales', 'held', 'repayments', 'shifts', 'deliveries', 'orders', 'log']

// Version 1 had one till per device and plain sale numbers. Version 2 had no customer orders.
export function upgrade(d) {
  if (d?.v === 2) return { ...d, v: 3, orders: [] }
  if (!d || d.v !== 1) return d
  const { nextNo, ...rest } = d
  return {
    ...rest, v: 3, orders: [],
    sales: d.sales.map((x) => ({ ...x, till: 1, seq: x.no, no: String(x.no) })),
    shifts: d.shifts.map((x) => ({ ...x, till: 1 })),
    held: d.held.map((x) => ({ id: x.id, at: x.at, by: x.by, cart: x.cart, customerId: x.customerId ?? null, discount: x.discount ?? 0 })),
    log: d.log.map((x, i) => ({ id: `old-${x.at}-${i}`, ...x })),
  }
}

export function checkBackup(raw) {
  const d = upgrade(raw)
  if (!d || d.v !== VERSION || !d.shop || typeof d.shop.name !== 'string' || !Array.isArray(d.shop.cats) || !LISTS.every((k) => Array.isArray(d[k]))) fail('That file is not a Paynote backup')
  if (!LISTS.every((k) => d[k].every((x) => x && isId(x.id)) && new Set(d[k].map((x) => x.id)).size === d[k].length)) fail('That backup has a damaged record in it')
  if (!d.staff.some((x) => x.role === 'Owner' && x.active && x.hash && x.salt) || !d.staff.every((x) => ROLES.includes(x.role) && isStr(x.name))) fail('That backup has no owner to sign in with')
  const num = (v) => typeof v === 'number' && Number.isFinite(v)
  if (!d.products.every((p) => isStr(p.name) && num(p.price) && num(p.stock) && (!p.img || (isStr(p.img, 200000) && /^(\/products\/[\w-]+\.webp$|data:image\/)/.test(p.img))))) fail('That backup has a damaged product in it')
  if (!d.sales.every((x) => num(x.total) && num(x.at) && num(x.seq) && Array.isArray(x.lines) && Array.isArray(x.pays)) || !d.customers.every((x) => isStr(x.name) && num(x.owe)) || !d.shifts.every((x) => num(x.float) && Array.isArray(x.outs))) fail('That backup has a damaged record in it')
  return d
}

export function salesCsv(s) {
  // A leading = + - or @ would run as a formula in Excel, so it gets a quote in front.
  const q = (v) => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"` }
  const rows = [['Sale', 'Date', 'Staff', 'Customer', 'Items', 'Discount', 'VAT', 'Total', 'Cash', 'Transfer', 'Card', 'Pay later', 'Status']]
  for (const x of s.sales) {
    const by = (m) => x.pays.filter((p) => p.m === m).reduce((a, p) => a + p.a, 0)
    rows.push([x.no, new Date(x.at).toLocaleString('en-GB'), x.staff, x.customer, x.lines.map((l) => `${l.qty} ${l.name}`).join('; '), x.disc, x.vat, x.total, by('Cash') - x.change, by('Transfer'), by('Card'), by('Credit'), x.refundedAt ? 'Refunded' : x.edits ? 'Paid, edited' : 'Paid'])
  }
  return '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n')
}

export function receiptText(shop, x) {
  return [`*${shop.name}*`, `Receipt ${x.no}, ${new Date(x.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`, '',
    ...x.lines.map((l) => `${l.name} x ${l.qty}${l.unit === 'kg' ? ' kg' : ''}: ${naira(l.sum)}`), '',
    ...(x.disc ? [`Discount: ${naira(-x.disc)}`] : []), `*Total: ${naira(x.total)}*`,
    ...x.pays.map((p) => `${payName(p.m)}: ${naira(p.a)}`), ...(x.change ? [`Change: ${naira(x.change)}`] : []), '', shop.footer].join('\n')
}

// ---- the shop's customer link ----
const SLUG = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/
// A shop's link sits right after the site name, so words the site may need itself are kept back.
const KEPT = new Set('about account accounts admin api app apps assets auth billing blog careers contact dashboard display docs download downloads faq features help home images index install invoice invoices jobs legal login logout market media new news office official order orders paid partners pay payment payments paynote press pricing privacy products register reset sales search security settings shop shops signin signup static status store stores support team terms test till tills verify welcome www'.split(' '))
// ok, soon (5 days left and nothing set to pay it), late (due but still selling) or off (the till waits for payment).
export const planState = (p, now = Date.now()) => (!p ? 'ok' : now >= p.lock ? 'off' : now >= p.until ? 'late' : !p.renew && p.until - now < 5 * 864e5 ? 'soon' : 'ok')
export const slugOk = (v) => typeof v === 'string' && SLUG.test(v) && !KEPT.has(v)
const tidy = (name) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '')
export const slugFor = (name) => { const v = tidy(name); return slugOk(v) ? v : tidy(`${v.slice(0, 34) || 'my'}-shop`) }
// Only what a customer needs. Cost, exact stock and staff never leave the server.
export const publicProduct = (p) => ({ id: p.id, name: p.name, price: p.price, unit: p.unit, cat: p.cat, tint: p.tint, inStock: p.stock > 0 })
export function priceOrder(products, lines) {
  const seen = new Set(), out = []
  for (const l of lines) {
    const p = products.find((x) => x.id === l.pid)
    if (!p) fail('Something in the basket is no longer sold. Refresh the page and check it.')
    if (seen.has(p.id)) fail('The basket has the same product twice')
    seen.add(p.id)
    const qty = p.unit === 'kg' ? Math.round(l.qty * 100) / 100 : l.qty
    if (!(qty > 0 && qty <= 1000) || (p.unit !== 'kg' && !Number.isInteger(qty))) fail(`Check the amount for ${p.name}`)
    if (p.stock <= 0) fail(`${p.name} has just sold out`)
    if (qty > canSell(p)) fail(`The shop does not have that much ${p.name}. Choose less.`)
    out.push({ pid: p.id, name: p.name, unit: p.unit, qty, price: p.price, sum: lineTotal(p.price, qty) })
  }
  return { lines: out, total: out.reduce((a, l) => a + l.sum, 0) }
}
