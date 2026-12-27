import { areaName } from '@safesos/shared'
import { GUIDES } from '@safesos/shared/safety'
import { ArrowRight, ChevronRight, LifeBuoy, LocateFixed, MapPin, Phone, Route, UserPlus } from 'lucide-react'
import { motion } from 'motion/react'
import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { useT } from '../../app/i18n.ts'
import { choosePlace, locate, useGeo } from '../../app/ui.ts'
import { Dial } from '../../components/charts/index.tsx'
import { OpsMap } from '../../components/map/OpsMap.tsx'
import { Button, Dot, Empty, Failed, LinkButton, Load, Panel, rise, SimTag, Skeleton, stagger, Tag } from '../../components/ui/core.tsx'
import { ago, cx, km, riskColor } from '../../lib/format.ts'
import { useAdvisories, useMe, useOfficialAlerts, useOverview, useShelters } from '../../lib/live.ts'
import { ReportRow } from '../sos/Reports.tsx'
import { useReports } from '../sos/queue.ts'
import { CityPicker } from './CityPicker.tsx'
import { Conditions, CrisisPanel, ModeSwitch, useCitizenMode } from './Mode.tsx'

/** Where to look from: the device, a place chosen on the map, or the saved home. */
export function usePlace() {
  const geo = useGeo(), home = useMe().profile.homeLocation ?? null
  return useMemo(() => (geo.at ? { at: geo.at, label: geo.source === 'device' ? 'Your location' : 'Chosen place', when: geo.when } : home ? { at: home, label: 'Saved home', when: null } : null), [geo.at, geo.source, geo.when, home])
}
export function LocationBar() {
  const place = usePlace(), geo = useGeo(), { t } = useT()
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-dim">
      <span className="flex items-center gap-2"><MapPin className="size-4 text-accent" aria-hidden />{place ? <>{place.label}, {areaName(place.at)}{'accuracyM' in place.at && place.at.accuracyM ? `, within ${km(Math.max(10, place.at.accuracyM))}` : ''}{place.when && `, ${ago(place.when)}`}</> : 'Location not set'}</span>
      <Button size="sm" icon={LocateFixed} busy={geo.state === 'asking'} onClick={() => void locate()}>{t('useLocation')}</Button>
      <CityPicker className="w-40" onPick={(c) => c && choosePlace({ lat: c.lat, lng: c.lng })} />
      {geo.state === 'denied' && <span role="alert" className="text-moderate">Location is blocked for this site. Allow it in the browser, or pick a place on the map.</span>}
      {geo.state === 'unavailable' && <span role="alert" className="text-moderate">Your device could not find its location. Pick a place on the map instead.</span>}
    </div>
  )
}

export function Home() {
  const { t, lang } = useT(), me = useMe(), place = usePlace(), go = useNavigate(), at = place ? { lat: place.at.lat, lng: place.at.lng } : null
  const o = useOverview(at), shelters = useShelters(at), alerts = useOfficialAlerts(at), advisories = useAdvisories(), reports = useReports((s) => s.items)
  const here = o.data?.here, score = here?.assessment?.score ?? null, near = here?.hazardDistanceM ?? null, hazard = o.data?.hazards[0]
  const guide = GUIDES.find((g) => g.key === hazard?.kind) ?? GUIDES.find((g) => g.key === (hazard ? 'flood' : 'prepare')) ?? GUIDES[0], steps = (hazard ? guide.now : guide.prepare).slice(0, 4)
  const local = [...(advisories.data?.items ?? []).filter((a) => a.status === 'approved').map((a) => ({ id: a.id, title: a.content[lang] || a.content.en, by: `SafeSOS advisory, ${a.area}`, at: a.approvedAt ?? a.createdAt, sim: a.isSimulated })),
    ...(alerts.data?.items ?? []).filter((a) => a.areaMatch).map((a) => ({ id: a.id, title: a.headline, by: a.sender ?? a.source, at: a.issuedAt, sim: false }))].slice(0, 3)
  const mode = useCitizenMode(o.data, advisories.data?.items ?? [], alerts.data?.items ?? [])
  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="grid gap-4 pt-2 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="grid content-start gap-4">
        <motion.div variants={rise}><h1 className="headline text-[34px] sm:text-[44px]">{me.profile.fullName.split(' ')[0] || 'Hello'},<br /><span className="text-ink/45">{score === null ? 'here is your area.' : near === 0 ? 'you are inside a hazard area.' : score >= 50 ? 'your area is at high risk.' : score >= 25 ? 'your area needs some care.' : 'your area is calm.'}</span></h1><div className="mt-4 flex flex-wrap items-end justify-between gap-3"><LocationBar /><ModeSwitch choice={mode.choice} lang={lang} /></div></motion.div>
        {mode.crisis ? <motion.div variants={rise}><CrisisPanel reasons={mode.reasons} manual={mode.choice === 'crisis' && !mode.auto} lang={lang} shelters={shelters.data ? shelters.data.items.filter((s) => s.status === 'open').length : null} /></motion.div>
          : <motion.div variants={rise}><Conditions w={o.data?.weather ?? null} />{mode.choice === 'everyday' && mode.auto && <p role="status" className="mt-2 text-[13px] text-moderate">Confirmed warnings apply to your area, but you chose everyday mode. Switch to automatic to see them first.</p>}</motion.div>}

        <motion.div variants={rise}><Link to="/app/sos" className="group relative flex items-center gap-5 overflow-hidden rounded-xl bg-critical p-5 text-[#1b0b0a] transition-[filter] hover:brightness-105 sm:p-6">
          <span className="grid size-16 shrink-0 place-items-center rounded-full bg-[#1b0b0a] text-critical"><LifeBuoy className="size-7" strokeWidth={1.8} aria-hidden /></span>
          <span className="min-w-0 flex-1"><span className="block text-[13px] font-medium">{t('needHelp')}</span><span className="headline block text-[28px] font-normal sm:text-[34px]">{t('sendSos')}</span><span className="mt-1 block text-[13px]">{t('sosHint')}</span></span><ArrowRight className="size-6 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden />
        </Link></motion.div>

        <motion.div variants={rise} className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)]">
          <Panel title={t('localRisk')} className="grid content-start">
            {o.error && !o.data ? <Failed error={o.error} retry={() => void o.refetch()} /> : !o.data ? <Skeleton className="mx-auto size-28 rounded-full" /> : (
              <><div className="grid place-items-center"><Dial value={score === null ? null : score / 100} color={riskColor(score)} label={here?.assessment?.category ?? (place ? 'Outside the covered zones' : 'Set your location')}><span className="figure text-3xl">{score ?? '-'}</span></Dial></div>
                <p className="mt-3 text-center text-xs text-faint">{here ? `${here.name}${here.assessment ? `, ${ago(here.assessment.assessedAt)}` : ''}` : 'Risk zones are mapped only in Mumbai so far.'}{o.data.cachedAt && ' Saved copy.'}</p></>
            )}
          </Panel>
          <div className="relative min-h-[250px] overflow-hidden rounded-lg">
            <OpsMap label="Map of your area" className="absolute inset-0" zoom={13.5} places center={at ? [at.lat, at.lng] : undefined} focus={at} focusZoom={14} surface zones={o.data?.zones} hazards={o.data?.hazards} shelters={shelters.data?.items} me={at} onSelect={(s) => { if (s.kind === 'shelter') void go(`/app/shelters?id=${s.id}`) }} />
            <div className="pointer-events-none absolute inset-x-3 top-3 z-(--z-map-ui) flex flex-wrap gap-2">
              {hazard ? <span className="inline-flex items-center gap-2 rounded-md bg-bg/85 px-3 py-2 text-[13px] backdrop-blur"><Dot color="#e65c55" pulse />{hazard.name}{near !== null && near > 0 ? `, ${km(near)} away` : ''}</span> : o.data && <span className="inline-flex items-center gap-2 rounded-md bg-bg/85 px-3 py-2 text-[13px] text-dim backdrop-blur"><Dot color="#a5e5b1" />No active hazards recorded</span>}
            </div>
            <LinkButton to="/app/evacuate" look="solid" icon={Route} className="absolute bottom-7 left-3 z-(--z-map-ui)">{t('findWay')}</LinkButton>
          </div>
        </motion.div>

        <motion.div variants={rise}><Panel title={t('reports')} aside={reports.length > 0 && <Link to="/app/reports" className="text-[13px] text-dim hover:text-ink">View all</Link>}>
          {reports.length ? <ul className="grid gap-2">{reports.slice(0, 3).map((r) => <ReportRow key={r.key} r={r} />)}</ul> : <p className="py-3 text-dim">Reports you send appear here with their status, even when you are offline.</p>}
        </Panel></motion.div>
      </div>

      <div className="grid content-start gap-4">
        <motion.div variants={rise}><Panel title={t('alerts')} aside={<Link to="/app/alerts" className="text-[13px] text-dim hover:text-ink">View all</Link>}>
          {alerts.isPending && advisories.isPending ? <Skeleton className="h-16" /> : local.length ? <ul className="grid gap-3">{local.map((a) => <li key={a.id} className="border-l-2 border-high pl-3"><p className="line-clamp-3">{a.title}</p><p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-faint">{a.by}, {ago(a.at)}{a.sim && <SimTag />}</p></li>)}</ul>
            : <p className="text-dim">{place ? `No warnings name ${areaName(place.at)} or its state right now.` : 'Set your location to see warnings for your area.'}{alerts.data && alerts.data.items.length > 0 && ` ${alerts.data.items.length} in force elsewhere in India.`}</p>}
        </Panel></motion.div>
        <motion.div variants={rise}><Panel title={t('nearShelters')} aside={<Link to="/app/shelters" className="text-[13px] text-dim hover:text-ink">View all</Link>}>
          <Load q={shelters} rows={3} empty={<Empty title="No shelters within 20 km">Ask 112 where to go.</Empty>}>{(d) => <ul className="-mx-2 grid">{d.items.slice(0, 3).map((s) => <li key={s.id}><Link to={`/app/shelters?id=${s.id}`} className="flex items-center gap-3 rounded-md px-2 py-2.5 hover:bg-raised"><Dot color={s.status === 'open' ? '#a5e5b1' : '#828e85'} /><span className="min-w-0 flex-1"><span className="block truncate">{s.name}</span><span className="block text-xs text-faint">{s.status === 'open' ? `${s.available} places free` : s.status}{s.distanceM !== undefined && `, ${km(s.distanceM)} away`}</span></span><ChevronRight className="size-4 text-faint" aria-hidden /></Link></li>)}</ul>}</Load>
        </Panel></motion.div>
        <motion.div variants={rise}><Panel title={hazard ? t('doNow') : t('beReady')} aside={<Tag>{guide.title[lang]}</Tag>}><ol className="grid gap-2.5">{steps.map((s, i) => <li key={i} className="flex gap-3"><span className="num mt-px text-accent" aria-hidden>{i + 1}</span><span>{s[lang]}</span></li>)}</ol><Link to="/app/safety" className="mt-4 inline-flex items-center gap-1 text-[13px] text-dim hover:text-ink">All safety steps<ChevronRight className="size-3.5" aria-hidden /></Link></Panel></motion.div>
        <motion.div variants={rise}><Panel title={t('contacts')}>
          <ul className="grid gap-1">{[{ name: 'National emergency', phone: '112', relation: '' }, ...(me.profile.contacts ?? [])].map((c, i) => <li key={i}><a href={`tel:${c.phone}`} className={cx('flex items-center gap-3 rounded-md px-2 py-2 hover:bg-raised')}><Phone className="size-4 text-accent" aria-hidden /><span className="flex-1">{c.name}{c.relation && <span className="text-faint">, {c.relation}</span>}</span><span className="num text-dim">{c.phone}</span></a></li>)}</ul>
          {!me.profile.contacts?.length && <LinkButton to="/app/profile" size="sm" look="ghost" icon={UserPlus} className="mt-1 -ml-1">Add a family contact</LinkButton>}
        </Panel></motion.div>
      </div>
    </motion.div>
  )
}
