// All shop rules live here as pure functions on one state object, so they can be tested without a browser.
// Money is whole naira. Quantities may be fractional for goods sold by the kilo.

export const VERSION = 1
export const METHODS = ['Cash', 'Transfer', 'Card', 'Credit']
export const ROLES = ['Cashier', 'Manager', 'Stock keeper', 'Owner']

// yes = allowed, ask = needs a manager or owner PIN, no = not allowed
export const RULES = [
  ['sell', 'Sell and take payment', { Cashier: 'yes', Manager: 'yes', 'Stock keeper': 'no', Owner: 'yes' }],
  ['discount', 'Give a discount', { Cashier: 'ask', Manager: 'yes', 'Stock keeper': 'no', Owner: 'yes' }],
  ['refund', 'Refund a sale', { Cashier: 'ask', Manager: 'yes', 'Stock keeper': 'no', Owner: 'yes' }],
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
  // Prices already include VAT, so it is taken out of the discounted price.
  const rate = state.shop.vatRate || 0
  const vat = sub ? Math.round(((vatable * (total / sub)) * rate) / (100 + rate)) : 0
  return { lines, sub, member, disc, total, vat }
}

export const paidSum = (pays) => pays.reduce((a, p) => a + p.a, 0)

// Only cash may exceed what is owed, because only cash can give change.
export function addPay(pays, method, amount, total) {
  const left = total - paidSum(pays)
  const a = method === 'Cash' ? whole(amount) : Math.min(whole(amount), left)
  return a > 0 && left > 0 ? [...pays, { m: method, a }] : pays
}

const log = (s, who, what) => ({ ...s, log: [{ at: Date.now(), who, what }, ...s.log].slice(0, 2000) })
export const openShift = (s) => s.shifts.find((x) => !x.closedAt)
function withShift(s, staff) {
  return openShift(s) ? s : { ...s, shifts: [{ id: uid(), openedAt: Date.now(), by: staff, float: 0, outs: [] }, ...s.shifts] }
}

export function completeSale(s0, { cart, pays, customerId = null, discount = 0, staff }) {
  let s = withShift(s0, staff)
  const t = totals(s, cart, { customerId, discount })
  if (!t.lines.length) throw new Error('The basket is empty')
  if (paidSum(pays) < t.total) throw new Error('The sale is not fully paid')
  const credit = pays.filter((p) => p.m === 'Credit').reduce((a, p) => a + p.a, 0)
  const cust = s.customers.find((c) => c.id === customerId)
  if (credit) {
    if (!cust) throw new Error('Choose a customer before selling on credit')
    if (cust.owe + credit > cust.limit) throw new Error(`${cust.name} would go over the ${naira(cust.limit)} credit limit`)
  }
  const at = Date.now()
  const sale = {
    id: uid(), no: s.nextNo, at, staff, shift: openShift(s).id, customerId, customer: cust?.name ?? '',
    lines: t.lines, sub: t.sub, disc: t.disc, total: t.total, vat: t.vat, pays, change: paidSum(pays) - t.total,
  }
  s = {
    ...s, nextNo: s.nextNo + 1, sales: [sale, ...s.sales],
    products: s.products.map((p) => {
      const l = t.lines.find((x) => x.pid === p.id)
      return l ? { ...p, stock: r3(p.stock - l.qty) } : p
    }),
    customers: s.customers.map((c) => (c.id === customerId
      ? { ...c, spent: (c.spent || 0) + t.total, owe: c.owe + credit, dueAt: credit && !c.owe ? at + 14 * 864e5 : c.dueAt }
      : c)),
  }
  return { state: s, sale }
}

export const cashIn = (sale) => sale.pays.filter((p) => p.m === 'Cash').reduce((a, p) => a + p.a, 0) - sale.change

export function refundSale(s, id, staff) {
  const sale = s.sales.find((x) => x.id === id)
  if (!sale || sale.refundedAt) throw new Error('This sale was already refunded')
  s = withShift(s, staff)
  const credit = sale.pays.filter((p) => p.m === 'Credit').reduce((a, p) => a + p.a, 0)
  const cust = s.customers.find((c) => c.id === sale.customerId)
  // Credit already repaid by the customer comes back to them as cash.
  const creditBack = Math.min(credit, cust?.owe ?? 0)
  return log({
    ...s,
    sales: s.sales.map((x) => (x.id === id
      ? { ...x, refundedAt: Date.now(), refundedBy: staff, refundShift: openShift(s).id, refundCash: cashIn(x) + credit - creditBack } : x)),
    products: s.products.map((p) => {
      const l = sale.lines.find((x) => x.pid === p.id)
      return l ? { ...p, stock: r3(p.stock + l.qty) } : p
    }),
    customers: s.customers.map((c) => (c.id === sale.customerId
      ? { ...c, spent: Math.max(0, (c.spent || 0) - sale.total), owe: c.owe - creditBack } : c)),
  }, staff, `Refunded sale ${sale.no}, ${naira(sale.total)}`)
}

export function repay(s, customerId, amount, method, staff) {
  s = withShift(s, staff)
  const c = s.customers.find((x) => x.id === customerId)
  const a = Math.min(whole(amount), c.owe)
  if (a <= 0) throw new Error('Enter an amount they owe')
  return log({
    ...s,
    customers: s.customers.map((x) => (x.id === customerId ? { ...x, owe: x.owe - a } : x)),
    repayments: [{ id: uid(), at: Date.now(), customerId, name: c.name, a, m: method, staff, shift: openShift(s).id }, ...s.repayments],
  }, staff, `${c.name} paid back ${naira(a)} by ${method.toLowerCase()}`)
}

export function startShift(s, float, staff) {
  const open = openShift(s)
  if (open) return { ...s, shifts: s.shifts.map((x) => (x.id === open.id ? { ...x, float: whole(float) } : x)) }
  return { ...s, shifts: [{ id: uid(), openedAt: Date.now(), by: staff, float: whole(float), outs: [] }, ...s.shifts] }
}
export function payOut(s, amount, why, staff) {
  s = withShift(s, staff)
  const open = openShift(s)
  const a = whole(amount)
  if (!a) throw new Error('Enter an amount')
  return log({ ...s, shifts: s.shifts.map((x) => (x.id === open.id ? { ...x, outs: [...x.outs, { a, why, at: Date.now() }] } : x)) }, staff, `Took ${naira(a)} from the till: ${why || 'no reason given'}`)
}
export function drawer(s, shift) {
  if (!shift) return { float: 0, sales: 0, repaid: 0, refunds: 0, outs: 0, expected: 0 }
  const sales = s.sales.filter((x) => x.shift === shift.id).reduce((a, x) => a + cashIn(x), 0)
  const repaid = s.repayments.filter((x) => x.shift === shift.id && x.m === 'Cash').reduce((a, x) => a + x.a, 0)
  const refunds = s.sales.filter((x) => x.refundShift === shift.id).reduce((a, x) => a + x.refundCash, 0)
  const outs = shift.outs.reduce((a, x) => a + x.a, 0)
  return { float: shift.float, sales, repaid, refunds, outs, expected: shift.float + sales + repaid - refunds - outs }
}
export function closeShift(s, counted, staff) {
  const open = openShift(s)
  if (!open) throw new Error('No till is open')
  const { expected } = drawer(s, open)
  return log({ ...s, shifts: s.shifts.map((x) => (x.id === open.id ? { ...x, closedAt: Date.now(), closedBy: staff, counted, expected } : x)) },
    staff, `Closed the till: counted ${naira(counted)}, expected ${naira(expected)}`)
}

export function receive(s, { supplier, lines }, staff) {
  const good = lines.filter((l) => l.qty > 0)
  if (!good.length) throw new Error('Add at least one product')
  const value = good.reduce((a, l) => a + lineTotal(l.cost, l.qty), 0)
  return log({
    ...s,
    deliveries: [{ id: uid(), at: Date.now(), supplier, lines: good, value, staff }, ...s.deliveries],
    products: s.products.map((p) => {
      const l = good.find((x) => x.pid === p.id)
      if (!l) return p
      const stock = r3(p.stock + l.qty)
      return { ...p, stock, cost: l.cost, full: Math.max(p.full, stock), expiry: l.expiry || p.expiry }
    }),
  }, staff, `Received ${naira(value)} of stock from ${supplier || 'a supplier'}`)
}

export function saveProduct(s, p, staff) {
  const old = s.products.find((x) => x.id === p.id)
  if (!p.name?.trim()) throw new Error('Give the product a name')
  if (!p.price) throw new Error('Set a selling price')
  if (p.barcode && s.products.some((x) => x.id !== p.id && x.barcode === p.barcode)) throw new Error('Another product already uses that barcode')
  const next = { ...p, name: p.name.trim(), full: Math.max(p.full || 0, p.stock, 1) }
  const out = { ...s, products: old ? s.products.map((x) => (x.id === p.id ? next : x)) : [{ ...next, id: p.id || uid() }, ...s.products] }
  if (!old) return log(out, staff, `Added ${next.name}`)
  const diff = []
  if (old.price !== next.price) diff.push(`price ${naira(old.price)} to ${naira(next.price)}`)
  if (old.stock !== next.stock) diff.push(`stock ${old.stock} to ${next.stock}`)
  return diff.length ? log(out, staff, `${next.name}: ${diff.join(', ')}`) : out
}
export const removeProduct = (s, id, staff) => log({ ...s, products: s.products.filter((p) => p.id !== id) }, staff, `Removed ${s.products.find((p) => p.id === id)?.name}`)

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
    v: VERSION, nextNo: 1001,
    shop: { name: shopName, kind, address: '', phone: '', tin: '', footer: 'Thank you for shopping with us', vatRate: 7.5, memberPct: sample ? 5 : 0, target: sample ? 100000 : 0, bank: '', accountName: '', accountNo: '', cats: sample ? ['Fruit', 'Vegetables'] : KINDS[kind] ?? [] },
    staff: [{ id: uid(), role: 'Owner', active: true, ...owner }],
    products: sample ? SAMPLE.map(([name, price, cost, unit, cat, img, tint, stock, full, low]) => ({ id: uid(), name, price, cost, unit, cat, img: `/products/${img}.webp`, tint, stock, full, low, vat: false, barcode: '', expiry: '' })) : [],
    customers: sample ? [{ id: uid(), name: 'Hauwa Bello (sample)', phone: '', limit: 50000, owe: 0, spent: 0 }] : [],
    sales: [], held: [], repayments: [], shifts: [], deliveries: [], log: [],
  }
}

export function checkBackup(d) {
  const lists = ['staff', 'products', 'customers', 'sales', 'held', 'repayments', 'shifts', 'deliveries', 'log']
  if (!d || d.v !== VERSION || !d.shop || typeof d.shop.name !== 'string' || !lists.every((k) => Array.isArray(d[k]))) throw new Error('That file is not a Paynote backup')
  if (!d.staff.some((x) => x.role === 'Owner' && x.active && x.hash && x.salt)) throw new Error('That backup has no owner to sign in with')
  const num = (v) => typeof v === 'number' && Number.isFinite(v)
  if (!d.products.every((p) => typeof p.name === 'string' && num(p.price) && num(p.stock) && (!p.img || /^(\/products\/|data:image\/)/.test(p.img)))) throw new Error('That backup has a damaged product in it')
  return d
}

export function salesCsv(s) {
  // A leading = + - or @ would run as a formula in Excel, so it gets a quote in front.
  const q = (v) => { let t = String(v ?? ''); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"` }
  const rows = [['Sale', 'Date', 'Staff', 'Customer', 'Items', 'Discount', 'VAT', 'Total', 'Cash', 'Transfer', 'Card', 'Credit', 'Status']]
  for (const x of s.sales) {
    const by = (m) => x.pays.filter((p) => p.m === m).reduce((a, p) => a + p.a, 0)
    rows.push([x.no, new Date(x.at).toLocaleString('en-GB'), x.staff, x.customer, x.lines.map((l) => `${l.qty} ${l.name}`).join('; '), x.disc, x.vat, x.total, by('Cash') - x.change, by('Transfer'), by('Card'), by('Credit'), x.refundedAt ? 'Refunded' : 'Paid'])
  }
  return '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n')
}

export function receiptText(shop, x) {
  return [`*${shop.name}*`, `Sale ${x.no}, ${new Date(x.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`, '',
    ...x.lines.map((l) => `${l.name} x ${l.qty}${l.unit === 'kg' ? ' kg' : ''}: ${naira(l.sum)}`), '',
    ...(x.disc ? [`Discount: ${naira(-x.disc)}`] : []), `*Total: ${naira(x.total)}*`,
    ...x.pays.map((p) => `${p.m}: ${naira(p.a)}`), ...(x.change ? [`Change: ${naira(x.change)}`] : []), '', shop.footer].join('\n')
}
