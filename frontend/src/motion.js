// Paynote's motion. Plain browser animations, no library. Everything here is decoration:
// with "reduce motion" switched on, or in an old browser, nothing moves and nothing is lost.
export const still = () => !Element.prototype.animate || matchMedia('(prefers-reduced-motion: reduce)').matches
const SPRING = 'cubic-bezier(.3,1.45,.5,1)', SMOOTH = 'cubic-bezier(.22,.9,.25,1)'

// What was pressed last, so a sheet can grow out of it.
let last = null
const note = (e) => { const el = e.target.closest?.('button,a,label.upload'); if (el) last = { el, r: el.getBoundingClientRect(), t: Date.now() } }
addEventListener('pointerdown', note, true)
addEventListener('click', (e) => { if (!e.detail || !last || Date.now() - last.t > 900) note(e) }, true)

// One layer above everything, sheets too, for coins, drops and flying goods.
let layer = null
function top() {
  layer ??= Object.assign(document.createElement('div'), { className: 'motion', ariaHidden: 'true', popover: 'manual' })
  if (!layer.isConnected) document.body.append(layer)
  if (layer.showPopover) { if (layer.childElementCount === 0 && layer.matches(':popover-open')) layer.hidePopover(); if (!layer.matches(':popover-open')) layer.showPopover() }
  return layer
}
const add = (cls, x, y) => { const n = document.createElement('span'); n.className = cls; n.style.left = x + 'px'; n.style.top = y + 'px'; top().append(n); return n }
const gone = (n, a) => { const end = () => n.remove(); a.finished.then(end, end) }
const mid = (r) => [r.left + r.width / 2, r.top + r.height / 2]

// Drops thrown up from a point. They stretch as they fall.
export function splash(x, y, color = '#ffc91f', n = 9, power = 1) {
  if (still()) return
  for (let i = 0; i < n; i++) {
    const d = add('drip', x, y), s = 5 + Math.random() * 8, dx = (Math.random() - 0.5) * 130 * power, up = (24 + Math.random() * 54) * power
    d.style.width = d.style.height = s + 'px'; d.style.background = Array.isArray(color) ? color[i % color.length] : color
    gone(d, d.animate([
      { transform: 'translate(-50%,-50%) scale(.5)', easing: 'cubic-bezier(.1,.7,.4,1)' },
      { transform: `translate(calc(-50% + ${dx * 0.55}px),calc(-50% - ${up}px)) scale(1)`, offset: 0.42, easing: 'cubic-bezier(.6,0,.9,.6)' },
      { transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${36 * power}px)) scale(.35,.8)`, opacity: 0.2 },
    ], { duration: 520 + Math.random() * 260 }))
  }
}
// The surface of a liquid rocks and settles.
export const slosh = (el, big = 1) => {
  const w = el?.matches?.('svg') ? el : el?.querySelector?.('.liquid svg')
  if (w && !still()) w.animate({ scale: ['1 1', `1 ${1 + 1.8 * big}`, '1 .5', `1 ${1 + 0.8 * big}`, '1 1'] }, { duration: 1300, easing: 'ease-out' })
}
export const jelly = (el) => { if (el && !still()) el.animate({ scale: ['1 1', '1.05 .91', '.97 1.05', '1.015 .985', '1 1'] }, { duration: 560, easing: 'ease-out' }) }

// Throws a picture in a curve and splashes where it lands.
export function toss(img, from, to, land) {
  if (still() || !from?.width || !to?.width || !img) return
  const [x, y] = mid(from), tx = to.left + Math.min(60, to.width / 2), ty = Math.max(0, to.top) + Math.min(44, to.height / 2)
  curve(add('goods', x, y), Object.assign(new Image(), { src: img }), tx - x, ty - y, { ms: 600, end: 0.34, turn: 20 }, () => { splash(tx, ty, ['#ffc91f', '#14181a', '#ffe07a'], 7, 0.8); land?.() })
}
function curve(outer, inner, dx, dy, { ms, end = 0.7, delay = 0, turn = 0, spin }, land) {
  outer.append(inner)
  const o = { duration: ms, delay, fill: 'both' }
  const a = outer.animate({ transform: ['translate(-50%,-50%)', `translate(calc(-50% + ${dx}px),-50%)`] }, { ...o, easing: 'cubic-bezier(.45,0,.75,.65)' })
  inner.animate({ transform: ['translateY(0) scale(.6)', `translateY(${dy}px) scale(${end}) rotate(${turn}deg)`] }, { ...o, easing: `cubic-bezier(.35,${dy < 0 ? '.9,.6,1.05' : '-.55,.8,.6'})` })
  if (spin) outer.animate({ opacity: [0, 1, 1, 0.9] }, { ...o, fill: 'both' })
  a.finished.then(() => { outer.remove(); land?.() }, () => outer.remove())
}
// Naira coins that pour from one place into another. `land` runs as each one drops in.
export function coins(from, to, n = 7, land) {
  if (still() || !from?.width || !to?.width) return land?.(n - 1, n)
  const [x, y] = mid(from), [tx, ty] = mid(to)
  for (let i = 0; i < n; i++) {
    const c = document.createElement('i'); c.className = 'coin'; c.textContent = '₦'
    c.style.animationDelay = -Math.random() + 's'
    const wrap = document.createElement('span'); wrap.append(c)
    const jx = (Math.random() - 0.5) * Math.min(90, to.width * 0.4)
    curve(add('goods', x + (Math.random() - 0.5) * 40, y), wrap, tx + jx - x, ty - y, { ms: 640 + Math.random() * 120, delay: i * 75, end: 0.75, spin: true }, () => { splash(tx + jx, ty, ['#ffc91f', '#ffe07a', '#e0a800'], 5, 0.7); land?.(i, n) })
  }
}

const inView = (r) => r && r.width && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth
// Shows the box only where the pressed thing was, then lets it grow. Text and photos found in both travel across.
const small = (F, O) => ({ clipPath: `inset(0px ${Math.max(0, F.width - O.width)}px ${Math.max(0, F.height - O.height)}px 0px round 24px)`, transform: `translate(${O.left - F.left}px,${O.top - F.top}px)` })
export function growIn(box, inner) {
  const from = last && Date.now() - last.t < 1500 && last.el.isConnected && !box.contains(last.el) ? last : null
  if (still()) return null
  const parts = [...inner.children].flatMap((n) => (n.matches('form') ? [...n.children] : [n])), kept = new Set()
  if (from && inView(from.r)) {
    const F = box.getBoundingClientRect(), O = from.r, o = { duration: 520, easing: SMOOTH }
    box.style.animation = 'none'
    box.animate([small(F, O), { clipPath: `inset(0px 0px 0px 0px round ${getComputedStyle(box).borderTopLeftRadius})`, transform: 'none' }], o)
    const now = from.el.getBoundingClientRect(), sx = O.left - now.left, sy = O.top - now.top
    const pair = (a, b) => {
      if (!a || !b || kept.has(b)) return
      const A = a.getBoundingClientRect(), B = b.getBoundingClientRect(); if (!A.width || !B.width || B.top > innerHeight) return
      const k = b.matches('.photo') ? A.width / B.width : parseFloat(getComputedStyle(a).fontSize) / parseFloat(getComputedStyle(b).fontSize)
      kept.add(b); b.style.transformOrigin = '0 0'; if (getComputedStyle(b).display === 'inline') b.style.display = 'inline-block'
      b.animate([{ transform: `translate(${A.left + sx - B.left - (O.left - F.left)}px,${A.top + sy - B.top - (O.top - F.top)}px) scale(${k})` }, { transform: 'none' }], o)
    }
    pair(from.el.querySelector('.photo'), inner.querySelector('.photo'))
    const words = [...inner.querySelectorAll('h2,b,strong')]
    for (const a of from.el.querySelectorAll('b,strong')) { const t = a.textContent.trim(); if (t.length > 2) pair(a, words.find((w) => !kept.has(w) && w.textContent.trim() === t)) }
  }
  const whole = [...kept]
  parts.slice(0, 14).forEach((n, i) => { if (!whole.some((k) => n.contains(k))) n.animate([{ opacity: 0, transform: 'translateY(22px)' }, { opacity: 1, transform: 'none' }], { duration: 440, delay: (from ? 130 : 60) + i * 38, easing: SMOOTH, fill: 'backwards' }) })
  return from
}
// The sheet is already closing, so a picture of it goes back to where it came from.
export function shrinkOut(box, from) {
  if (still() || !box.isConnected) return
  const F = box.getBoundingClientRect(); if (!F.width) return
  const g = document.createElement('div'); g.className = box.className + ' ghost'; g.inert = true; g.ariaHidden = 'true'
  for (const n of box.childNodes) g.append(n.cloneNode(true))
  g.querySelectorAll('[id],[name]').forEach((n) => { n.removeAttribute('id'); n.removeAttribute('name') })
  Object.assign(g.style, { left: F.left + 'px', top: F.top + 'px', width: F.width + 'px', height: F.height + 'px' })
  document.body.append(g); g.scrollTop = box.scrollTop
  const O = from?.el.isConnected && from.el.getBoundingClientRect()
  gone(g, inView(O)
    ? g.animate([{ clipPath: 'inset(0px 0px 0px 0px round 36px)', transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.7 }, { ...small(F, O), opacity: 0 }], { duration: 340, easing: 'cubic-bezier(.4,0,.2,1)' })
    : g.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(70px) scale(.96)', opacity: 0 }], { duration: 240, easing: 'ease-in' }))
}

// A highlight that stretches to its new place and lets its tail catch up.
export function droplet(el, a, b) {
  const box = (r) => ({ left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' })
  Object.assign(el.style, box(b))
  if (!a || still() || (a.x === b.x && a.y === b.y)) return
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y)
  el.animate([{ ...box(a), easing: 'ease-in' }, { ...box({ x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }), offset: 0.38, easing: SPRING }, box(b)], 560)
}

// A drop falls into each column, and the column springs up out of it.
export function pour(box) {
  if (still() || !box) return
  ;[...box.querySelectorAll('.col')].forEach((n, i) => {
    const bar = n.querySelector('i'), v = Number(n.dataset.v); if (!bar || !v) return
    const h = bar.offsetHeight, delay = i * 55
    const d = document.createElement('u'); d.style.background = getComputedStyle(bar).backgroundColor; bar.parentNode.append(d)
    gone(d, d.animate([{ transform: `translate(-50%,-${150 + Math.random() * 40}px)`, opacity: 1 }, { transform: 'translate(-50%,-6px)', opacity: 1 }], { duration: 300, delay, easing: 'cubic-bezier(.5,0,.9,.6)', fill: 'backwards' }))
    bar.animate([{ height: '6px' }, { height: '6px', offset: 0.3, easing: SPRING }, { height: h + 'px' }], { duration: 960, delay, fill: 'backwards' })
  })
}
// Counts to a number. `show` gets every step; the last call always has the exact value.
export function count(from, to, show, ms = 480) {
  if (still() || from === to || document.hidden) { show(to); return () => {} }
  let raf, over = false
  const t0 = performance.now(), whole = Number.isInteger(from) && Number.isInteger(to)
  const end = () => { if (over) return; over = true; cancelAnimationFrame(raf); clearTimeout(late); show(to) }
  const late = setTimeout(end, ms + 120)
  const step = (t) => { const k = Math.min(1, Math.max(0, (t - t0) / ms)); if (k >= 1) return end(); const v = from + (to - from) * (1 - (1 - k) ** 3); show(whole ? Math.round(v) : Math.round(v * 100) / 100); raf = requestAnimationFrame(step) }
  raf = requestAnimationFrame(step)
  return () => { over = true; cancelAnimationFrame(raf); clearTimeout(late) }
}
