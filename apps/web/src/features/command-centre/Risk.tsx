import { HAZARD_KINDS, type EscapeOutput, type LatLng, type RiskZone, type RouteOption } from '@safesos/shared'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CloudRain, Crosshair, Gauge, Plus, RefreshCw, Route as RouteIcon, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Dial } from '../../components/charts/index.tsx'
import { Legend, OpsMap } from '../../components/map/OpsMap.tsx'
import { Button, Dot, Empty, Failed, Load, Loading, Meter, PageHead, Panel, SimTag, Skeleton, Tag } from '../../components/ui/core.tsx'
import { Input, Select } from '../../components/ui/form.tsx'
import { Confirm, Dialog } from '../../components/ui/overlay.tsx'
import { api } from '../../lib/api.ts'
import { ago, cx, km, mins, pct, riskColor, stamp } from '../../lib/format.ts'
import { useClimate, useOverview, useShelters } from '../../lib/live.ts'
import { Confidence, Label, useAct } from './kit.tsx'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Monthly rainfall: the bar is the long-run mean, the thin line the driest to the wettest year on record. */
function ClimateBars({ rows }: { rows: { month: number; mean: number; low: number; high: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.high)), now = new Date().getMonth() + 1
  return (
    <div>
      <div className="flex h-36 items-end gap-1.5" role="img" aria-label={`Mean monthly rainfall in millimetres: ${rows.map((r) => `${MONTHS[r.month - 1]} ${Math.round(r.mean)}`).join(', ')}`}>
        {rows.map((r, i) => (
          <div key={r.month} className="relative flex h-full flex-1 items-end justify-center" title={`${MONTHS[r.month - 1]}: mean ${Math.round(r.mean)} mm, range ${Math.round(r.low)} to ${Math.round(r.high)} mm`}>
            <span className="absolute w-px bg-ink/35" style={{ bottom: `${(r.low / max) * 100}%`, height: `${((r.high - r.low) / max) * 100}%` }} />
            <motion.span className={cx('relative w-full rounded-t-[3px]', r.month === now ? 'bg-water' : 'bg-[#4f6a5a]')} initial={{ height: 0 }} animate={{ height: `${(r.mean / max) * 100}%` }} transition={{ delay: i * 0.03, duration: 0.6 }} />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1.5 text-[10px] text-faint">{rows.map((r) => <span key={r.month} className={cx('flex-1 text-center', r.month === now && 'text-water')}>{MONTHS[r.month - 1][0]}</span>)}</div>
    </div>
  )
}

const ISO = { none: { label: 'No isolation signal', tone: 'neutral' }, watch: { label: 'Watch', tone: 'info' }, elevated: { label: 'Elevated isolation risk', tone: 'warn' }, high: { label: 'High isolation risk', tone: 'bad' } } as const
const IsoTag = ({ level }: { level: keyof typeof ISO }) => <Tag tone={ISO[level].tone}>{ISO[level].label}</Tag>

/** Areas that hazards, few road links and distant shelters could cut off. Points rule, shown in full. */
function IsolationPanel({ zones, onPick }: { zones: RiskZone[]; onPick: (id: string) => void }) {
  const rank = { high: 3, elevated: 2, watch: 1, none: 0 } as const
  const list = zones.filter((z) => z.assessment?.isolation && z.assessment.isolation.level !== 'none').sort((a, b) => rank[b.assessment!.isolation!.level] - rank[a.assessment!.isolation!.level])
  return (
    <Panel title="Community isolation" aside={<Link to="/command/approvals" className="text-[13px] text-dim hover:text-ink">Preparedness proposals</Link>}>
      {!list.length ? <p className="text-dim">No area shows isolation signals in the latest assessment.</p> : <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">{list.map((z) => { const iso = z.assessment!.isolation!; return (
        <li key={z.id}><button type="button" onClick={() => onPick(z.id)} className="w-full rounded-md bg-raised/45 p-3 text-left hover:bg-raised">
          <span className="flex flex-wrap items-center gap-2"><span className="flex-1">{z.name}</span><IsoTag level={iso.level} />{z.isSimulated && <SimTag />}</span>
          <span className="mt-1 block text-[13px] text-dim">{iso.reasons.join(' ')}</span>
          {iso.missing.length > 0 && <span className="mt-1 block text-xs text-faint">Missing: {iso.missing.join(' ')}</span>}
        </button></li>) })}</ul>}
      <p className="mt-3 text-xs text-faint">Points: hazard cover, road links out, distance to an open shelter, connectivity and open reports. Without an active hazard the level stays at watch. Road links are scenario values, not a road-network analysis.</p>
    </Panel>
  )
}

export function Risk() {
  const o = useOverview(), climate = useClimate(), [sel, setSel] = useState<string | null>(null), [adding, setAdding] = useState(false), [clearing, setClearing] = useState<string | null>(null)
  const zones = useMemo(() => [...(o.data?.zones ?? [])].sort((a, b) => (b.assessment?.score ?? -1) - (a.assessment?.score ?? -1)), [o.data]), zone = zones.find((z) => z.id === sel) ?? zones[0]
  const analyse = useAct(() => api<{ assessments: unknown[] }>('/risk/analyse', { body: {} }), (r) => `${r.assessments.length} zones reassessed`, ['risk', 'analytics'])
  const clear = useAct((id: string) => api(`/hazards/${id}/clear`, { body: {} }), 'Hazard area cleared. Routes and risk update.', ['risk', 'analytics'])
  const series = useMemo(() => { const by = new Map<string, any[]>(); for (const r of climate.data?.items ?? []) by.set(r.title, [...(by.get(r.title) ?? []), r]); return [...by.entries()] }, [climate.data])
  const w = o.data?.weather
  return (
    <div className="pt-2">
      <PageHead over="Risk" title="Where it is worst, and why." note="Scores are an explainable weighted sum of terrain, rainfall, active hazards, reports and shelter access, not a trained model. Each factor shows its value, weight and source.">
        <Button icon={Plus} onClick={() => setAdding(true)}>Mark a hazard area</Button>
        <Button look="solid" icon={RefreshCw} busy={analyse.isPending} onClick={() => analyse.mutate()}>Reassess now</Button>
      </PageHead>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
          <div className="relative h-[420px] overflow-hidden rounded-lg">
            <OpsMap label="Risk surface with zones and hazard areas" className="absolute inset-0" zoom={13.5} surface zones={o.data?.zones} hazards={o.data?.hazards} selected={zone ? { kind: 'zone', id: zone.id } : null} onSelect={(s) => s.kind === 'zone' ? setSel(s.id) : undefined} />
            <div className="pointer-events-none absolute top-3 left-3 z-(--z-map-ui) rounded-md bg-bg/85 p-3 backdrop-blur"><Legend surface /></div>
          </div>
          <IsolationPanel zones={zones} onPick={setSel} />
          <Panel title="Zones" aside={<span className="text-xs text-faint">Select one to see its factors</span>}>
            <Load q={o} rows={5} isEmpty={() => zones.length === 0} empty={<Empty icon={Gauge} title="No risk zones defined" />}>{() => (
              <ul className="-mx-2 grid">{zones.map((z) => <li key={z.id}><button type="button" aria-pressed={z.id === zone?.id} onClick={() => setSel(z.id)} className={cx('grid w-full grid-cols-[minmax(0,1fr)_120px_70px] items-center gap-4 rounded-md px-2 py-2.5 text-left', z.id === zone?.id ? 'bg-raised' : 'hover:bg-raised/60')}>
                <span className="min-w-0"><span className="block truncate">{z.name}</span><span className="text-xs text-faint">{z.population ? `${z.population.toLocaleString('en-IN')} people` : 'Population unknown'}{z.assessment && `, ${ago(z.assessment.assessedAt)}`}</span></span>
                <Meter value={(z.assessment?.score ?? 0) / 100} color={riskColor(z.assessment?.score)} label={`${z.name} risk`} />
                <span className="flex items-center justify-end gap-2"><span className="figure text-xl">{z.assessment?.score ?? '-'}</span></span>
              </button></li>)}</ul>
            )}</Load>
          </Panel>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
          <Panel title={zone ? zone.name : 'Zone'} aside={zone?.isSimulated && <SimTag />}>
            {!zone ? <Skeleton className="h-60" /> : !zone.assessment ? <p className="text-dim">This zone has not been assessed. Run a reassessment.</p> : <>
              <div className="flex items-center gap-5"><Dial value={zone.assessment.score / 100} color={riskColor(zone.assessment.score)} label={zone.assessment.category}><span className="figure text-3xl">{zone.assessment.score}</span></Dial>
                <p className="text-[13px] text-dim">Confidence <Confidence value={zone.assessment.confidence} />. Assessed {stamp(zone.assessment.assessedAt)}.</p></div>
              {zone.assessment.isolation && <div className="mt-4 rounded-md bg-raised/50 p-3"><p className="flex items-center gap-2 text-[13px]"><IsoTag level={zone.assessment.isolation.level} />Could this area be cut off?</p>{zone.assessment.isolation.reasons.length ? <ul className="mt-2 grid list-disc gap-1 pl-4 text-[13px] text-dim">{zone.assessment.isolation.reasons.map((x) => <li key={x}>{x}</li>)}</ul> : <p className="mt-1 text-[13px] text-dim">No isolation signals.</p>}</div>}
              <Label className="mt-4">What drives the score</Label>
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-3">{[...zone.assessment.factors].sort((a, b) => b.score * b.weight - a.score * a.weight).map((f) => <li key={f.key}>
                <div className="flex items-baseline justify-between gap-3 text-[13px]"><span>{f.label}</span><span className="num text-dim">{f.value}</span></div>
                <div className="mt-1"><Meter value={f.score / 100} color={riskColor(f.score)} label={`${f.label} factor`} /></div>
                <p className="mt-1 text-[11px] text-faint">Weight {pct(f.weight)}. {f.source}</p></li>)}</ul>
              {zone.assessment.limitations.length > 0 && <><Label className="mt-4">Limits of this estimate</Label><ul className="grid list-disc gap-1 pl-4 text-[13px] text-dim">{zone.assessment.limitations.map((l) => <li key={l}>{l}</li>)}</ul></>}
            </>}
          </Panel>
          <Panel title="Active hazard areas" aside={<span className="num text-[13px] text-dim">{o.data?.hazards.length ?? 0}</span>}>
            {!o.data ? <Loading rows={2} /> : !o.data.hazards.length ? <p className="text-dim">None recorded. Mark one when a flood, fire or slide is confirmed.</p> : (
              <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">{o.data.hazards.map((h) => <li key={h.id} className="flex items-start gap-3 rounded-md bg-raised/50 p-3"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-critical" aria-hidden /><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2">{h.name}{h.isSimulated && <SimTag />}</span><span className="block text-xs text-faint">{h.kind}, severity {h.severity} of 4, since {ago(h.startsAt)}. {h.source}</span></span><Button size="sm" look="ghost" icon={X} onClick={() => setClearing(h.id)}>Clear</Button></li>)}</ul>
            )}
          </Panel>
          <Panel title="Weather now" aside={w && <span className="text-xs text-faint">{w.source}</span>}>
            {!o.data ? <Skeleton className="h-16" /> : w ? <dl className="grid grid-cols-4 gap-3">{[['Rain', `${w.rainMmH}`, 'mm/h'], ['Temp', `${Math.round(w.temperatureC)}`, '°C'], ['Humidity', `${w.humidityPct}`, '%'], ['Wind', `${Math.round(w.windKmh)}`, 'km/h']].map(([k, v, u]) => <div key={k}><dt className="text-xs text-dim">{k}</dt><dd className="mt-1"><span className="figure text-2xl">{v}</span><span className="ml-1 text-xs text-faint">{u}</span></dd></div>)}<p className="col-span-4 text-xs text-faint">Observed {ago(w.observedAt)}. Current observation, not a forecast.</p></dl>
              : <p className="text-dim">No recent observation. The weather feed may be unreachable.</p>}
            {o.data?.simulatedRainMmH != null && <p className="mt-3 flex items-center gap-2 text-[13px] text-moderate"><CloudRain className="size-4" aria-hidden />Drill rainfall: {o.data.simulatedRainMmH} mm/h<SimTag /></p>}
          </Panel>
          <Panel title="Rainfall by month, history">
            {climate.isPending ? <Skeleton className="h-40" /> : climate.error ? <Failed error={climate.error} retry={() => void climate.refetch()} /> : !series.length ? <p className="text-dim">No rainfall history imported yet. Import it from Data sources.</p> : series.map(([title, rows]) => (
              <div key={title} className="mb-5 last:mb-0"><ClimateBars rows={rows} /><p className="mt-2 text-xs text-faint">{title}, {rows[0].region}, {rows[0].from} to {rows[0].to}. {rows[0].publisher}. Historical record, not current rainfall.</p></div>
            ))}
          </Panel>
        </div>
      </div>
      <HazardDialog open={adding} onClose={() => setAdding(false)} />
      <Confirm open={!!clearing} onClose={() => setClearing(null)} onConfirm={() => clearing && clear.mutate(clearing, { onSuccess: () => setClearing(null) })} busy={clear.isPending} title="Clear this hazard area?" action="Clear hazard">Routes stop avoiding it and risk scores drop. Do this only when the hazard has been confirmed over. The action is recorded.</Confirm>
    </div>
  )
}

function HazardDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const o = useOverview(), [at, setAt] = useState<LatLng | null>(null), [f, setF] = useState({ kind: 'flood', name: '', severity: 3, radiusM: 400, source: '' })
  const add = useAct(() => api('/hazards', { body: { ...f, center: at } }), 'Hazard area marked. Routes and risk update.', ['risk', 'analytics'])
  const ok = at && f.name.trim().length >= 3 && f.source.trim().length >= 3
  return (
    <Dialog open={open} onClose={onClose} wide title="Mark a hazard area" footer={<><Button look="ghost" onClick={onClose}>Cancel</Button><Button look="solid" disabled={!ok} busy={add.isPending} onClick={() => add.mutate(undefined, { onSuccess: () => { onClose(); setAt(null); setF({ kind: 'flood', name: '', severity: 3, radiusM: 400, source: '' }) } })}>Mark hazard</Button></>}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="relative h-60 overflow-hidden rounded-md"><OpsMap label="Click the centre of the hazard" className="absolute inset-0" zoom={14} hazards={o.data?.hazards} pin={at} pinRadiusM={f.radiusM} onPin={setAt} onMapClick={setAt} />
          <p className="pointer-events-none absolute inset-x-3 top-3 z-(--z-map-ui) flex items-center gap-2 rounded-md bg-bg/85 px-3 py-2 text-[13px] backdrop-blur"><Crosshair className="size-4 text-accent" aria-hidden />{at ? <span className="num">{at.lat.toFixed(5)}, {at.lng.toFixed(5)}. Drag the pin to adjust.</span> : 'Click the centre of the hazard.'}</p></div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2">
          <Select label="Kind" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{HAZARD_KINDS.map((k) => <option key={k} value={k}>{k[0].toUpperCase() + k.slice(1)}</option>)}</Select>
          <Input label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="For example: Waterlogging at Milan Subway" maxLength={100} />
          <Select label="Severity" value={f.severity} onChange={(e) => setF({ ...f, severity: +e.target.value })}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} of 4</option>)}</Select>
          <Input label={`Radius, ${km(f.radiusM)}`} type="range" min={50} max={2000} step={50} value={f.radiusM} onChange={(e) => setF({ ...f, radiusM: +e.target.value })} className="[&_input]:h-11 [&_input]:border-0 [&_input]:bg-transparent [&_input]:px-0" />
          <Input label="Source" className="sm:col-span-2" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} placeholder="Who confirmed it: BMC ward control room, field team, IMD bulletin" maxLength={200} hint="Required. A hazard without a source cannot be trusted by others." />
        </div>
      </div>
    </Dialog>
  )
}

/* -------------------------------------------------------------- evacuation */
type Plan = RouteOption & { createdAt: string; incidentId: string | null; area: string | null; category: string | null; isSimulated: boolean }
export function Evacuation() {
  const o = useOverview(), shelters = useShelters(), plans = useQuery({ queryKey: ['incidents', 'plans'], queryFn: () => api<{ items: Plan[] }>('/evacuation/plans') }), [sel, setSel] = useState<string | null>(null), [from, setFrom] = useState<LatLng | null>(null)
  const check = useAct((origin: LatLng) => api<EscapeOutput>('/evacuation/plan', { body: { origin } }), (r) => r.recommended ? `Best option: ${r.recommended.shelterName}` : 'No open shelter with space nearby', ['incidents'])
  const fresh = check.data ? [check.data.recommended, ...check.data.alternatives].filter((r): r is RouteOption => !!r) : []
  const chosen = fresh.find((r) => r.id === sel) ?? plans.data?.items.find((p) => p.id === sel) ?? fresh[0] ?? null
  return (
    <div className="pt-2">
      <PageHead over="Evacuation" title="Routes the escape agent compared." note="Routes come from the road network (OSRM on OpenStreetMap) and are scored by how far they run inside active hazard areas. A route marked direction only is a straight line, not a road, and must not be followed as one." />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <div className="relative h-[60dvh] min-h-[420px] overflow-hidden rounded-lg lg:sticky lg:top-20 lg:h-[calc(100dvh-220px)]">
          <OpsMap label="Evacuation routes. Click the map to compare routes from that point." className="absolute inset-0" zoom={14} surface zones={o.data?.zones} hazards={o.data?.hazards} shelters={shelters.data?.items} routes={fresh.length ? fresh : chosen ? [chosen] : []} activeRoute={chosen?.id} pin={from} fit={chosen?.geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number])} onMapClick={(p) => { setFrom(p); setSel(null); check.mutate(p) }} />
          <p className="pointer-events-none absolute inset-x-3 top-3 z-(--z-map-ui) mx-auto w-fit rounded-md bg-bg/85 px-3 py-2 text-[13px] backdrop-blur">Click anywhere to compare routes from there.</p>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
          {check.isPending && <Panel title="Comparing road routes"><Loading rows={3} className="h-12" /></Panel>}
          {chosen && !check.isPending && <Panel title={chosen.shelterName} aside={chosen.verified ? <Tag tone="info">Road route</Tag> : <Tag tone="bad" icon={AlertTriangle}>Direction only</Tag>}>
            <dl className="grid grid-cols-3 gap-3"><div><dt className="text-xs text-dim">Distance</dt><dd className="figure mt-1 text-2xl">{km(chosen.distanceM)}</dd></div><div><dt className="text-xs text-dim">On foot</dt><dd className="figure mt-1 text-2xl">{mins(chosen.durationS)}</dd></div><div><dt className="text-xs text-dim">In hazard</dt><dd className={cx('figure mt-1 text-2xl', chosen.exposedM > 0 && 'text-high')}>{chosen.exposedM > 0 ? km(chosen.exposedM) : 'None'}</dd></div></dl>
            <p className="mt-3 text-dim">{chosen.reason}</p>
            {chosen.hazards.length > 0 && <ul className="mt-2 grid gap-1 text-[13px]">{chosen.hazards.map((h) => <li key={h.id} className="flex items-center gap-2"><Dot color="#e65c55" />{h.name}: {km(h.exposedM)} inside, severity {h.severity}</li>)}</ul>}
            <p className="mt-3 border-t border-line pt-3 text-xs text-faint">Confidence <Confidence value={chosen.confidence} />. {chosen.provider}.{'createdAt' in chosen ? ` Computed ${ago((chosen as Plan).createdAt)}.` : ''}</p>
          </Panel>}
          {check.data && <Panel title="Before anyone moves"><ul className="grid list-disc gap-1 pl-4 text-[13px] text-dim">{check.data.limitations.map((l) => <li key={l}>{l}</li>)}</ul></Panel>}
          {fresh.length > 1 && <Panel title="Alternatives from the chosen point"><ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5">{fresh.map((r) => <li key={r.id}><button type="button" aria-pressed={r.id === chosen?.id} onClick={() => setSel(r.id)} className={cx('flex w-full justify-between gap-3 rounded-md px-3 py-2 text-left text-[13px]', r.id === chosen?.id ? 'bg-ink text-bg' : 'bg-raised/55 hover:bg-raised')}><span className="truncate">{r.shelterName}</span><span className="num">{km(r.distanceM)}{r.exposedM > 0 ? `, ${km(r.exposedM)} exposed` : ''}</span></button></li>)}</ul></Panel>}
          <Panel title="Recent plans" aside={<span className="text-xs text-faint">Best option of each request</span>}>
            <Load q={plans} rows={4} empty={<Empty icon={RouteIcon} title="No plans yet">Citizens asking for a way out, and checks made here, appear in this list.</Empty>}>{(d) => (
              <ul className="-mx-2 grid max-h-[420px] overflow-y-auto">{d.items.map((p) => <li key={p.id}><button type="button" onClick={() => { setSel(p.id); check.reset(); setFrom(null) }} className={cx('flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left', p.id === chosen?.id ? 'bg-raised' : 'hover:bg-raised/60')}>
                <Dot color={p.exposedM > 0 ? '#f07848' : '#a5e5b1'} /><span className="min-w-0 flex-1"><span className="block truncate">{p.area ? `${p.area} to ` : 'To '}{p.shelterName}</span><span className="block text-xs text-faint">{km(p.distanceM)}{p.exposedM > 0 ? `, ${km(p.exposedM)} in hazard` : ', no hazard crossed'}, {ago(p.createdAt)}</span></span>{p.isSimulated && <SimTag />}{!p.verified && <Tag tone="bad">Direction only</Tag>}</button></li>)}</ul>
            )}</Load>
          </Panel>
        </div>
      </div>
    </div>
  )
}
