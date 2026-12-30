import * as c from './core.js'
import { I, Icon, Logo } from './ui.jsx'

const ALL = [['', 'Sell', I.sell, 'sell'], ['today', 'Today', I.today, 'reports'], ['stock', 'Stock', I.stock], ['customers', 'Customers', I.people, 'customers'], ['cashup', 'Cash-up', I.cash, 'cashup', 'wide'], ['more', 'More', I.more]]
// The same few places on every screen: along the bottom on a phone, down the left on a computer.
export function Nav({ me, at, go, lock }) {
  const list = ALL.filter((x) => !x[3] || c.can(me.role, x[3]) === 'yes'), main = list.some((x) => x[0] === at)
  return <nav className="nav" aria-label="Main"><span className="mark"><Logo /></span>{list.map(([k, t, d, , only]) => { const on = main ? k === at : k === 'more'; return <button key={t} className={only} aria-current={on ? 'page' : undefined} onClick={() => go(k)}><Icon d={d} s={24} fill={on && ['', 'stock', 'customers', 'cashup'].includes(k) ? 'var(--yellow)' : 'none'} />{t}</button> })}<button className="me" onClick={lock} aria-label={`${me.name}, lock the till`}>{me.name[0].toUpperCase()}</button></nav>
}
