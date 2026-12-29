import qrcode from 'qrcode-generator'

export function Qr({ text, label }) {
  const q = qrcode(0, 'M')
  q.addData(text); q.make()
  const n = q.getModuleCount()
  let d = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 2} ${y + 2}h1v1h-1z`
  return <svg className="qr" role="img" aria-label={label} viewBox={`0 0 ${n + 4} ${n + 4}`} shapeRendering="crispEdges"><path fill="#fff" d={`M0 0h${n + 4}v${n + 4}H0z`} /><path fill="#14181a" d={d} /></svg>
}
