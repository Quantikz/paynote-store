import { createPortal } from 'react-dom'
import * as c from './core.js'

const intl = (p) => { const d = String(p ?? '').replace(/\D/g, ''); return d.startsWith('0') ? '234' + d.slice(1) : d }

export function Receipt({ shop, sale, customer }) {
  const text = encodeURIComponent(c.receiptText(shop, sale))
  return <>
    <div className="trio">
      <button className="btn grey" onClick={() => window.print()}>Print</button>
      <a className="btn grey" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${intl(customer?.phone)}?text=${text}`}>WhatsApp</a>
      <a className="btn grey" href={`sms:${customer?.phone ?? ''}?body=${text}`}>SMS</a>
    </div>
    {createPortal(<div className="paper"><h1>{shop.name}</h1><p className="mid">{shop.address}{shop.address && <br />}{shop.phone}{shop.tin && <><br />TIN {shop.tin}</>}</p>
      <p><span>Receipt {sale.no}</span><span>{new Date(sale.at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}</span></p><p><span>Served by</span><span>{sale.staff}</span></p><hr />
      {sale.lines.map((l) => <p key={l.pid}><span>{l.name}{l.vat ? ' *' : ''}<br /><small>{l.qty}{l.unit === 'kg' ? ' kg' : ''} at {c.naira(l.price)}</small></span><b>{c.naira(l.sum)}</b></p>)}<hr />
      {sale.disc > 0 && <p><span>Discount</span><span>{c.naira(-sale.disc)}</span></p>}<p className="big"><b>Total</b><b>{c.naira(sale.total)}</b></p>
      {sale.vat > 0 && <p><span>* VAT included</span><span>{c.naira(sale.vat)}</span></p>}{sale.pays.map((p, i) => <p key={i}><span>{c.payName(p.m)}</span><span>{c.naira(p.a)}</span></p>)}{sale.change > 0 && <p><b>Change</b><b>{c.naira(sale.change)}</b></p>}
      {sale.edits && <p><span>Corrected</span><span>{new Date(sale.edits.at(-1).at).toLocaleString('en-GB', { dateStyle: 'short', timeStyle: 'short' })}</span></p>}{sale.refundedAt && <p className="big"><b>REFUNDED</b></p>}<p className="mid">{shop.footer}</p></div>, document.body)}
  </>
}
