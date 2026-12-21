import { DISASTER_LABEL, SEVERITY_LABEL, SEVERITY_MEANS, type AlertContent, type AlertSeverity, type DisasterType } from '@safesos/shared/broadcast'
import type { Lang } from '@safesos/shared'
import { BadgeCheck, Check, Navigation, Phone, ShieldAlert, ShieldQuestion, TriangleAlert, WifiOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useUi } from '../../app/ui.ts'
import { Button, Empty, SimTag, Tag } from '../../components/ui/core.tsx'
import { useNet } from '../../lib/api.ts'
import { ago, cx, km, stamp } from '../../lib/format.ts'
import { useLiveEvent } from '../../lib/live.ts'
import type { Check as SignatureCheck, Warning } from './store.ts'
import { byUrgency, isActive, markSeen, startWarnings, syncWarnings, useWarnings } from './sync.ts'

export const SEVERITY_COLOR: Record<AlertSeverity, string> = { emergency: '#e65c55', warning: '#f07848', watch: '#e5c66b', advisory: '#6fb6d6' }

/** Labels only. The alert itself is shown exactly as the officer wrote and signed it. */
const W = {
  en: { official: 'Official emergency alert', drill: 'DRILL. This is a practice alert, not a real emergency.', todo: 'What to do', area: 'Affected area', issued: 'Issued', until: 'In force until', source: 'Source', verified: 'Signature checked on this device', unchecked: 'This browser could not check the signature', offline: 'You are offline. This is the copy saved on your phone.', read: 'I have read this', call: 'Call 112', way: 'Find a way out', view: 'View', active: 'Active alerts' },
  hi: { official: 'आधिकारिक आपातकालीन चेतावनी', drill: 'अभ्यास। यह असली आपात स्थिति नहीं है।', todo: 'क्या करें', area: 'प्रभावित क्षेत्र', issued: 'जारी', until: 'कब तक लागू', source: 'स्रोत', verified: 'हस्ताक्षर की जाँच इस फ़ोन पर हुई', unchecked: 'यह ब्राउज़र हस्ताक्षर नहीं जाँच सका', offline: 'आप ऑफ़लाइन हैं। यह आपके फ़ोन पर सहेजी गई प्रति है।', read: 'मैंने पढ़ लिया', call: '112 पर कॉल करें', way: 'बाहर निकलने का रास्ता', view: 'देखें', active: 'सक्रिय चेतावनियाँ' },
  mr: { official: 'अधिकृत आपत्कालीन इशारा', drill: 'सराव. ही खरी आणीबाणी नाही.', todo: 'काय करावे', area: 'प्रभावित भाग', issued: 'जारी', until: 'कधीपर्यंत लागू', source: 'स्रोत', verified: 'स्वाक्षरी या फोनवर तपासली', unchecked: 'हा ब्राउझर स्वाक्षरी तपासू शकला नाही', offline: 'तुम्ही ऑफलाइन आहात. ही तुमच्या फोनवर जतन केलेली प्रत आहे.', read: 'मी वाचले', call: '112 वर कॉल करा', way: 'बाहेर पडण्याचा मार्ग', view: 'पाहा', active: 'सक्रिय इशारे' },
} satisfies Record<Lang, Record<string, string>>
const TYPE: Record<DisasterType, [string, string]> = { flood: ['बाढ़', 'पूर'], cyclone: ['चक्रवात', 'चक्रीवादळ'], earthquake: ['भूकंप', 'भूकंप'], landslide: ['भूस्खलन', 'दरड कोसळणे'], fire: ['आग', 'आग'], tsunami: ['सुनामी', 'त्सुनामी'], heatwave: ['लू', 'उष्णतेची लाट'], chemical: ['रासायनिक रिसाव', 'रासायनिक गळती'], collapse: ['इमारत गिरना', 'इमारत कोसळणे'], other: ['आपात स्थिति', 'आणीबाणी'] }
const LEVEL: Record<AlertSeverity, [string, string, string, string]> = { emergency: ['आपातकाल', 'जान को तुरंत ख़तरा', 'आणीबाणी', 'जीवाला तात्काळ धोका'], warning: ['चेतावनी', 'सुरक्षित रहने के लिए अभी कदम उठाएँ', 'इशारा', 'सुरक्षित राहण्यासाठी आत्ता कृती करा'], watch: ['सतर्क रहें', 'तैयार रहें', 'सतर्क राहा', 'तयार राहा'], advisory: ['सूचना', 'ध्यान रखें', 'सूचना', 'लक्ष असू द्या'] }
const typeName = (t: DisasterType, l: Lang) => (l === 'en' ? DISASTER_LABEL[t] : TYPE[t][l === 'hi' ? 0 : 1])
const levelName = (s: AlertSeverity, l: Lang) => (l === 'en' ? [SEVERITY_LABEL[s], SEVERITY_MEANS[s]] : LEVEL[s].slice(l === 'hi' ? 0 : 2, l === 'hi' ? 2 : 4))

/** The same card for the officer's preview and the person's phone, so what is confirmed is what is seen. */
export function AlertCard({ c, check, lang, headingId, offline }: { c: AlertContent; check?: SignatureCheck; lang: Lang; headingId?: string; offline?: boolean }) {
  const w = W[lang], [level, means] = levelName(c.severity, lang)
  return (
    <article className="overflow-hidden rounded-xl border border-line2 bg-bg2">
      <div className="px-5 py-5 text-[#1b0b0a]" style={{ background: SEVERITY_COLOR[c.severity] }}>
        <p className="flex items-center gap-2 text-[13px] font-medium"><TriangleAlert className="size-4 shrink-0" aria-hidden />{w.official}</p>
        <h2 id={headingId} className="mt-2 text-3xl leading-tight font-medium sm:text-4xl">{typeName(c.disasterType, lang)}: {level}</h2>
        <p className="mt-1 text-[15px]">{means}</p>
      </div>
      {c.drill && <p className="flex items-center gap-2 border-b border-dashed border-moderate/55 px-5 py-3 font-medium text-moderate">{w.drill}</p>}
      <div className="grid gap-5 p-5">
        {offline && <p className="flex items-center gap-2 text-[13px] text-moderate"><WifiOff className="size-4 shrink-0" aria-hidden />{w.offline}</p>}
        <p className="text-lg leading-snug break-words">{c.message}</p>
        <section><h3 className="mb-2 text-[15px]">{w.todo}</h3><ol className="grid gap-2">{c.instructions.map((t, i) => <li key={i} className="flex gap-3 rounded-md bg-raised/70 p-3 text-[15px]"><span className="num text-dim">{i + 1}</span><span className="min-w-0 break-words">{t}</span></li>)}</ol></section>
        <dl className="grid gap-x-6 gap-y-3 text-[13px] sm:grid-cols-2">{([[w.area, `${c.areaName} (${km(c.radiusM)})`], [w.source, c.source], [w.issued, `${stamp(c.issuedAt)}, ${ago(c.issuedAt)}`], [w.until, stamp(c.expiresAt)]] as const).map(([k, v]) => <div key={k}><dt className="text-faint">{k}</dt><dd className="break-words">{v}</dd></div>)}</dl>
        {check && check !== 'failed' && <p className={cx('flex items-center gap-2 text-[13px]', check === 'verified' ? 'text-accent' : 'text-dim')}>{check === 'verified' ? <BadgeCheck className="size-4 shrink-0" aria-hidden /> : <ShieldQuestion className="size-4 shrink-0" aria-hidden />}{w[check]}</p>}
      </div>
    </article>
  )
}

function FullScreen({ w }: { w: Warning }) {
  const ref = useRef<HTMLDialogElement>(null), lang = useUi((s) => s.lang), t = W[lang], net = useNet(), nav = useNavigate(), offline = !net.online || !net.reachable || net.simulatedOutage
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); return () => d?.close() }, [])
  return (
    <dialog ref={ref} role="alertdialog" aria-labelledby="alert-title" className="h-dvh w-screen" onCancel={(e) => e.preventDefault() /* Escape must not record it as read */}>
      <div className="h-full bg-bg"><div className="mx-auto flex h-full max-w-2xl flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6"><AlertCard c={w.content} check={w.check} lang={lang} headingId="alert-title" offline={offline} /></div>
        <footer className="grid grid-cols-2 gap-2 border-t border-line p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6">
          <a href="tel:112" className="inline-flex h-12 items-center justify-center gap-2 rounded-md bg-critical font-medium text-[#1b0b0a]"><Phone className="size-4" aria-hidden />{t.call}</a>
          <Button size="lg" icon={Navigation} onClick={() => { void markSeen(w); void nav('/app') }}>{t.way}</Button>
          <Button size="lg" look="solid" icon={Check} className="col-span-2" autoFocus onClick={() => void markSeen(w)}>{t.read}</Button>
        </footer>
      </div></div>
    </dialog>
  )
}

const useNow = () => { const [now, set] = useState(Date.now); useEffect(() => { const t = setInterval(() => set(Date.now()), 15_000); return () => clearInterval(t) }, []); return now }

/** Mounted once for every signed-in screen. A new alert takes over the screen, except where that would interrupt someone asking for help. */
export function Warnings() {
  const items = useWarnings((s) => s.items), openId = useWarnings((s) => s.openId), here = useLocation().pathname, now = useNow(), lang = useUi((s) => s.lang)
  useEffect(startWarnings, [])
  // Spread out, so every open device does not ask at the same instant.
  useLiveEvent((e) => { if (e.type.startsWith('broadcast.')) setTimeout(() => void syncWarnings(), Math.random() * 800) })
  const active = items.filter((w) => isActive(w, now)).sort(byUrgency), next = active.find((w) => !w.seenAt), chosen = items.find((w) => w.id === openId && w.check !== 'failed')
  const busy = here === '/vision' || here === '/app/sos' || here.startsWith('/command')
  const show = chosen ?? (busy ? undefined : next)
  if (show) return <FullScreen key={show.id} w={show} />
  if (!busy || !next) return null
  return (
    <div role="alert" className="fixed inset-x-3 top-[4.5rem] z-(--z-toast) mx-auto flex max-w-md items-center gap-3 rounded-lg px-4 py-2.5 text-[#1b0b0a] shadow-float" style={{ background: SEVERITY_COLOR[next.content.severity] }}>
      <TriangleAlert className="size-5 shrink-0" aria-hidden /><span className="min-w-0 flex-1 font-medium">{next.content.drill && 'DRILL. '}{typeName(next.content.disasterType, lang)}: {levelName(next.content.severity, lang)[0]}, {next.content.areaName}</span>
      <button type="button" onClick={() => useWarnings.setState({ openId: next.id })} className="h-9 rounded-md bg-[#1b0b0a] px-3 text-[13px] text-ink">{W[lang].view}</button>
    </div>
  )
}

/** Stays in the page while an alert is in force, after the person has read it. */
export function ActiveStrip() {
  const items = useWarnings((s) => s.items), now = useNow(), lang = useUi((s) => s.lang), active = items.filter((w) => isActive(w, now)).sort(byUrgency)
  if (!active.length) return null
  return <ul aria-label={W[lang].active} className="mx-4 mb-4 grid gap-2 sm:mx-6 lg:mx-8">{active.slice(0, 3).map((w) => (
    <li key={w.id}><button type="button" onClick={() => useWarnings.setState({ openId: w.id })} className="flex w-full items-center gap-3 rounded-md border-l-4 bg-raised/80 px-3 py-2.5 text-left hover:bg-raised" style={{ borderLeftColor: SEVERITY_COLOR[w.content.severity] }}>
      <TriangleAlert className="size-4 shrink-0" style={{ color: SEVERITY_COLOR[w.content.severity] }} aria-hidden /><span className="min-w-0 flex-1">{w.content.drill && 'DRILL. '}{typeName(w.content.disasterType, lang)}: {levelName(w.content.severity, lang)[0]}, {w.content.areaName}</span><span className="text-[13px] text-dim">{W[lang].view}</span></button></li>))}</ul>
}

/** The Emergency tab in Alerts. Reads only what is stored on the device, so it works without a connection. */
export function WarningList() {
  const items = useWarnings((s) => s.items), synced = useWarnings((s) => s.lastSyncAt), now = useNow(), lang = useUi((s) => s.lang)
  return (
    <>
      <p className="mb-3 text-[13px] text-dim">Alerts for your saved home, or for where this device is, kept on this device for offline reading. {synced ? `Last checked ${ago(synced)}.` : 'Not checked since you opened SafeSOS.'} New alerts arrive only while SafeSOS is open and connected.</p>
      {!items.length ? <Empty icon={ShieldAlert} title="No emergency alerts for your area">Save your home location in Profile so that alerts can be matched to you.</Empty> : (
        <ul className="grid gap-2">{items.map((w) => { const live = isActive(w, now); return (
          <li key={w.id} className="rounded-lg border-l-4 bg-raised/60 p-4" style={{ borderLeftColor: live ? SEVERITY_COLOR[w.content.severity] : 'var(--color-line2)' }}>
            <p className="flex flex-wrap items-center gap-2"><span className="font-medium">{typeName(w.content.disasterType, lang)}: {levelName(w.content.severity, lang)[0]}</span>{w.content.drill && <SimTag>Drill</SimTag>}{w.check === 'failed' ? <Tag tone="bad">Signature does not match. Do not trust it.</Tag> : w.wire.status === 'cancelled' ? <Tag>Cancelled by the authority</Tag> : live ? <Tag tone="bad">In force</Tag> : <Tag>Expired</Tag>}</p>
            {w.check !== 'failed' && <><p className="mt-1 text-dim">{w.wire.status === 'cancelled' && w.wire.cancelReason ? `Reason: ${w.wire.cancelReason}` : w.content.message}</p>
              <p className="mt-2 flex flex-wrap items-center gap-3 text-xs text-faint">{w.content.areaName}<span>{stamp(w.content.issuedAt)}</span><button type="button" className="text-dim underline-offset-2 hover:text-ink hover:underline" onClick={() => useWarnings.setState({ openId: w.id })}>Open</button></p></>}
          </li>) })}</ul>)}
    </>
  )
}
