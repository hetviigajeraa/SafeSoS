import type { Advisory, Lang, OfficialAlert } from '@safesos/shared'
import { CloudRain, Phone, Route, Siren, Tent, WifiOff } from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect } from 'react'
import { Link } from 'react-router'
import { setCrisis, setMode, useMode, type ModeChoice } from '../../app/ui.ts'
import { LinkButton, Segments, SimTag } from '../../components/ui/core.tsx'
import { useNet } from '../../lib/api.ts'
import { ago, km } from '../../lib/format.ts'
import type { Overview } from '../../lib/live.ts'
import { useReports } from '../sos/queue.ts'

type Text = Record<Lang, string>
const T = {
  mode: { en: 'Mode', hi: 'मोड', mr: 'मोड' },
  auto: { en: 'Automatic', hi: 'अपने आप', mr: 'आपोआप' },
  everyday: { en: 'Everyday', hi: 'सामान्य', mr: 'नेहमीचा' },
  crisis: { en: 'Crisis', hi: 'संकट', mr: 'संकट' },
  crisisOn: { en: 'Crisis mode', hi: 'संकट मोड', mr: 'संकट मोड' },
  leave: { en: 'Find a way out', hi: 'निकलने का रास्ता', mr: 'बाहेर पडण्याचा मार्ग' },
  shelters: { en: 'Open shelters', hi: 'खुले आश्रय', mr: 'उघडे निवारे' },
  manual: { en: 'You turned crisis mode on. Nothing official has been confirmed for your area.', hi: 'आपने संकट मोड चालू किया है। आपके क्षेत्र के लिए कुछ भी आधिकारिक रूप से पुष्टि नहीं हुआ है।', mr: 'तुम्ही संकट मोड सुरू केला आहे. तुमच्या भागासाठी अधिकृतपणे काहीही निश्चित झालेले नाही.' },
  offline: { en: 'Connection unavailable. Reports you send are saved on this device and sent when the connection returns.', hi: 'कनेक्शन उपलब्ध नहीं है। आपकी रिपोर्ट इस डिवाइस पर सहेजी जाती है और कनेक्शन लौटने पर भेजी जाती है।', mr: 'कनेक्शन उपलब्ध नाही. तुमचा अहवाल या डिव्हाइसवर जतन होतो आणि कनेक्शन परत आल्यावर पाठवला जातो.' },
} satisfies Record<string, Text>

export interface CrisisReason { text: string; simulated: boolean }
/**
 * Crisis mode in "automatic" follows only confirmed conditions: a verified hazard within 3 km, an approved
 * SafeSOS advisory for this area, or a severe official warning for the region. Unverified reports never switch it on.
 */
export function useCitizenMode(o: Overview | undefined, advisories: Advisory[], alerts: OfficialAlert[]) {
  const choice = useMode((s) => s.choice), reasons: CrisisReason[] = []
  const h = o?.here?.nearestHazard
  if (h && h.distanceM <= 3000 && h.verification !== 'unverified') reasons.push({ text: `${h.name}, ${h.distanceM === 0 ? 'where you are' : `${km(h.distanceM)} away`}${h.verification === 'verified' ? ', confirmed by the authority' : ''}.`, simulated: h.isSimulated })
  const day = Date.now() - 12 * 3600_000
  for (const a of advisories) if (a.status === 'approved' && o?.here?.name && a.area === o.here.name && a.severity >= 3 && +new Date(a.approvedAt ?? a.createdAt) > day) { reasons.push({ text: `SafeSOS advisory approved for ${a.area} ${ago(a.approvedAt ?? a.createdAt)}.`, simulated: a.isSimulated }); break }
  for (const a of alerts) if (a.areaMatch && /extreme|severe/i.test(a.severity ?? '') && +new Date(a.issuedAt) > Date.now() - 24 * 3600_000) { reasons.push({ text: `Official warning: ${a.headline.slice(0, 140)}`, simulated: false }); break }
  const auto = reasons.length > 0
  const crisis = choice === 'crisis' || (choice === 'auto' && auto)
  useEffect(() => { setCrisis(crisis); return () => setCrisis(false) }, [crisis])
  return { choice, crisis, auto, reasons }
}

export function ModeSwitch({ choice, lang }: { choice: ModeChoice; lang: Lang }) {
  return <Segments label={T.mode[lang]} value={choice} onChange={setMode} options={(['auto', 'everyday', 'crisis'] as const).map((m) => ({ value: m, label: T[m][lang] }))} />
}

/** The top of the home screen when crisis mode is on: what is happening, and the three things to do. */
export function CrisisPanel({ reasons, manual, lang, shelters }: { reasons: CrisisReason[]; manual: boolean; lang: Lang; shelters: number | null }) {
  const net = useNet(), pending = useReports((s) => s.items.filter((r) => r.state !== 'submitted').length)
  return (
    <motion.section initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} aria-labelledby="crisis-h" className="rounded-xl border border-critical/45 bg-critical/[0.08] p-5">
      <h2 id="crisis-h" className="flex flex-wrap items-center gap-2 text-[15px] font-medium text-[#f7b0ab]"><Siren className="size-4" aria-hidden />{T.crisisOn[lang]}{reasons.some((r) => r.simulated) && <SimTag>Drill</SimTag>}</h2>
      {reasons.length ? <ul className="mt-2 grid gap-1 text-[13.5px]">{reasons.map((r, i) => <li key={i}>{r.text}{r.simulated && ' This is a drill, not a real emergency.'}</li>)}</ul>
        : <p className="mt-2 text-[13.5px] text-dim">{manual ? T.manual[lang] : ''}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <LinkButton to="/app/evacuate" look="solid" icon={Route}>{T.leave[lang]}</LinkButton>
        <LinkButton to="/app/shelters" icon={Tent}>{T.shelters[lang]}{shelters !== null ? ` (${shelters})` : ''}</LinkButton>
        <a href="tel:112" className="inline-flex h-10 items-center gap-2 rounded-md bg-critical px-4 font-medium text-[#1b0b0a]"><Phone className="size-4" aria-hidden />112</a>
      </div>
      {(!net.online || !net.reachable || net.simulatedOutage || pending > 0) && <p role="status" className="mt-4 flex items-start gap-2 rounded-md bg-bg/50 px-3 py-2 text-[13px]"><WifiOff className="mt-0.5 size-4 shrink-0 text-moderate" aria-hidden /><span>{!net.online || !net.reachable || net.simulatedOutage ? T.offline[lang] : ''}{pending > 0 && <> {pending} report{pending > 1 ? 's' : ''} not yet delivered. <Link to="/app/reports" className="underline underline-offset-2">See status</Link></>}</span></p>}
    </motion.section>
  )
}

/** Everyday mode: the current observation, labelled as such, with its time and source. */
export function Conditions({ w }: { w: Overview['weather'] }) {
  if (!w) return null
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg bg-surface px-4 py-3 text-[13px] text-dim">
      <CloudRain className="size-4 text-water" aria-hidden />
      <span><span className="num text-ink">{Math.round(w.temperatureC)}°C</span></span>
      <span>Rain <span className="num text-ink">{w.rainMmH.toFixed(1)} mm/h</span></span>
      <span>Wind <span className="num text-ink">{Math.round(w.windKmh)} km/h</span></span>
      <span>Humidity <span className="num text-ink">{Math.round(w.humidityPct)}%</span></span>
      <span className="ml-auto text-xs text-faint">Current observation, {w.source}, {ago(w.observedAt)}</span>
    </div>
  )
}
