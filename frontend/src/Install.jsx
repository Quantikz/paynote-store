import { useEffect, useState } from 'react'
import { load, useStore } from './store.js'
import { apart, device, install, useInstall } from './install.js'
import { Icon, Liquid, Logo, Tabs } from './ui.jsx'
import { Qr } from './Qr.jsx'

const G = {
  dots: 'M12 5h.01M12 12h.01M12 19h.01', wide: 'M5 12h.01M12 12h.01M19 12h.01', share: 'M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2',
  plus: 'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1M12 8v8M8 12h8', tick: 'M5 12.500l4.500 4.500L19 7.500',
  screen: 'M4 4h16v12H4zM8 20h8M12 7v6M9.500 10.500L12 13l2.500-2.500', globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18', file: 'M4 5h16M4 5v14h16V5M4 9h16',
}
const site = location.host.replace(/^www\./, '')
const STEPS = {
  android: [[G.globe, <>Open <b>{site}/install</b> in <b>Chrome</b></>], [G.dots, <>Tap the three dots at the top right</>], [G.plus, <>Tap <b>Add to Home screen</b>, then <b>Install</b></>]],
  ios: [[G.globe, <>Open <b>{site}/install</b> in <b>Safari</b></>], [G.share, <>Tap <b>Share</b>. If you don’t see it, tap the three dots <Icon d={G.wide} s={18} /> first</>], [G.plus, <>Scroll down and tap <b>Add to Home Screen</b></>], [G.tick, <>Keep <b>Open as Web App</b> on if you see it, then tap <b>Add</b></>]],
  mac: [[G.file, <>In Safari’s menu at the top, click <b>File</b></>], [G.screen, <>Click <b>Add to Dock</b>, then <b>Add</b></>]],
  computer: [[G.globe, <>Open <b>{site}/install</b> in <b>Chrome</b> or <b>Edge</b></>], [G.screen, <>Click the install icon at the right end of the address bar</>], [G.tick, <>Click <b>Install</b></>]],
}
const NAMES = { android: 'Android', ios: 'iPhone, iPad', computer: 'Computer' }
const Steps = ({ of }) => <ol className="steps">{STEPS[of].map(([d, t], i) => <li key={i}><i><Icon d={d} /></i><span>{t}</span></li>)}</ol>

export function Install() {
  const { shop, ready, meta } = useStore(), { prompt, installed } = useInstall()
  const [tab, setTab] = useState(device.kind), [done, setDone] = useState(false)
  useEffect(() => { load().catch(() => {}) }, [])
  const here = tab === device.kind, has = ready && shop, finished = here && (installed || done)
  const go = async () => { if (await install()) setDone(true) }
  return <div className="setup"><Liquid level={finished ? 0.45 : 0.3} h={60} /><main className="get">
    <p className="brand"><Logo />Paynote</p>
    <h1>{finished ? 'Paynote is installed' : 'Install Paynote'}</h1>
    <p>{finished ? 'Open it from its own icon, like any other app.' : 'It opens from its own icon, fills the screen and keeps selling with no internet. No app store needed.'}</p>
    <Tabs label="Your device" value={NAMES[tab]} onChange={(t) => setTab(Object.keys(NAMES).find((k) => NAMES[k] === t))} items={Object.values(NAMES)} />
    {here && device.inside && <p className="heads-up"><b>You are inside another app.</b> Open {site}/install in {tab === 'ios' ? 'Safari' : 'Chrome'} first, because installing does not work from here.</p>}
    {here && apart && !installed && (has
      ? <p className="heads-up"><b>Your installed app will start empty.</b> {meta ? <>Your shop is online, so it is safe. In the app, choose “I already have a shop” and sign in.</> : <>Apple keeps it apart from this browser, and {shop.shop.name} is saved only here. <a href="/#settings">Put the shop online</a> first, then sign in inside the app.</>}</p>
      : <p className="heads-up"><b>Install first, then set up your shop inside the app.</b> Apple keeps the app and the browser apart, so a shop made here will not show there.</p>)}
    {!finished && here && prompt && <button className="btn full tall" onClick={go}>Install now</button>}
    {!finished && !(here && prompt) && (tab === 'computer' ? <>{here && device.macSafari ? <Steps of="mac" /> : <Steps of="computer" />}{!(here && device.macSafari) && <p className="aside">On a Mac you can also use Safari: File, then Add to Dock.</p>}</> : <Steps of={tab} />)}
    {!here && tab !== 'computer' && <div className="get-qr"><Qr text={`${location.origin}/install`} label="QR code for the install page" /><p><b>Scan with that phone’s camera</b> to open this page there.</p></div>}
    <a className="btn white full" href="/">{has ? 'Back to the till' : 'Open Paynote in the browser'}</a>
  </main></div>
}
