import { type City, INDIA_CENTER, INDIA_ZOOM, CATEGORIES, CATEGORY_LABEL, PRIORITIES, PRIORITY_LABEL, type Category, type Cluster } from '@safesos/shared'
import { ChevronLeft, ChevronRight, Layers, Search, SearchX, Waypoints } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { LAYERS, toggleLayer, useUi, type Layer } from '../../app/ui.ts'
import { Legend, OpsMap, type Selected } from '../../components/map/OpsMap.tsx'
import { Button, Dot, Empty, Failed, Load, Loading, Meter, PageHead, Panel, PriorityTag, Segments, SimTag, StatusTag, Switch, Tag, VerificationTag } from '../../components/ui/core.tsx'
import { Select } from '../../components/ui/form.tsx'
import { api } from '../../lib/api.ts'
import { ago, cx, km, PRIORITY_COLOR, stamp } from '../../lib/format.ts'
import { useClusters, useIncidents, useOverview, useResponders, useShelters } from '../../lib/live.ts'
import { CityPicker } from '../citizen/CityPicker.tsx'
import { Confidence, IncidentDrawer, KV, Label, refOf, useAct } from './kit.tsx'

/* ---------------------------------------------------------------- live map */
const LAYER_NAME: Record<Layer, string> = { surface: 'Risk surface', incidents: 'Incidents', hazards: 'Hazard areas', clusters: 'Report groups', shelters: 'Shelters', responders: 'Responders', zones: 'Risk zones', places: 'Real services' }
export function LiveMap() {
  const layers = useUi((s) => s.layers), o = useOverview(), open = useIncidents({ open: 'true', pageSize: 200 }), clusters = useClusters(), shelters = useShelters(), responders = useResponders()
  const [city, setCity] = useState<City | null>(null), [sel, setSel] = useState<Selected | null>(null), [drawer, setDrawer] = useState<string | null>(null)
  const shelter = sel?.kind === 'shelter' ? shelters.data?.items.find((s) => s.id === sel.id) : null, responder = sel?.kind === 'responder' ? responders.data?.items.find((r) => r.id === sel.id) : null
  const cluster = sel?.kind === 'cluster' ? clusters.data?.items.find((c) => c.id === sel.id) : null, hazard = sel?.kind === 'hazard' ? o.data?.hazards.find((h) => h.id === sel.id) : null, zone = sel?.kind === 'zone' ? o.data?.zones.find((z) => z.id === sel.id) : null
  const loading = o.isPending || open.isPending
  return (
    <div className="relative -mx-4 h-[calc(100dvh-8.5rem)] min-h-[520px] overflow-hidden sm:mx-0 sm:rounded-lg lg:h-[calc(100dvh-7.5rem)]">
      <OpsMap key={city ? 'city' : 'india'} label="Live operating map" className="absolute inset-0" center={city ? [city.lat, city.lng] : INDIA_CENTER} zoom={city ? 12 : INDIA_ZOOM} focus={city} focusZoom={12} places={layers.places} surface={layers.surface} zones={layers.zones || layers.surface ? o.data?.zones : undefined} hazards={layers.hazards ? o.data?.hazards : undefined} incidents={layers.incidents ? open.data?.items : undefined}
        clusters={layers.clusters ? clusters.data?.items : undefined} shelters={layers.shelters ? shelters.data?.items : undefined} responders={layers.responders ? responders.data?.items : undefined} selected={sel}
        onSelect={(s) => { if (s.kind === 'incident') setDrawer(s.id); else setSel(s) }} onMapClick={() => setSel(null)} />
      <div className="absolute top-3 left-3 z-(--z-map-ui) grid w-[220px] gap-3 rounded-lg bg-bg/88 p-3 backdrop-blur-md">
        <p className="flex items-center gap-2 text-[13px]"><Layers className="size-4 text-accent" aria-hidden />Layers{loading && <span className="ml-auto text-xs text-faint">Loading</span>}</p>
        <CityPicker all onPick={setCity} />
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-2">{LAYERS.map((l) => <li key={l} className="flex items-center justify-between gap-3 text-[13px]"><span className="text-dim">{LAYER_NAME[l]}</span><Switch checked={layers[l]} onChange={() => toggleLayer(l)} label={LAYER_NAME[l]} /></li>)}</ul>
        <div className="border-t border-line pt-3"><Legend surface={layers.surface} places={layers.places} /></div>
      </div>
      <p className="pointer-events-none absolute right-3 bottom-8 z-(--z-map-ui) rounded-md bg-bg/80 px-2.5 py-1 text-xs text-dim backdrop-blur">{open.data?.items.length ?? 0} open incidents, {o.data?.hazards.length ?? 0} active hazards</p>
      <AnimatePresence>{sel && sel.kind !== 'incident' && (
        <motion.aside initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }} className="absolute top-3 right-3 z-(--z-map-ui) w-[300px] max-w-[calc(100%-1.5rem)] rounded-lg bg-bg/92 p-4 backdrop-blur-md">
          <button type="button" onClick={() => setSel(null)} className="float-right text-[13px] text-dim hover:text-ink">Close</button>
          {shelter && <><Label>Shelter</Label><p className="text-[15px]">{shelter.name}</p><p className="mt-1 text-[13px] text-dim">{shelter.address}</p><div className="mt-3"><Meter value={1 - shelter.available / shelter.capacity} label="Occupancy" /></div><p className="mt-2 text-[13px]"><span className="num">{shelter.available}</span> of <span className="num">{shelter.capacity}</span> places free, {shelter.status}. Updated {ago(shelter.updatedAt)}.</p>{shelter.isSimulated && <div className="mt-2"><SimTag /></div>}</>}
          {responder && <><Label>Responder</Label><p className="text-[15px]">{responder.name}</p><p className="mt-1 text-[13px] text-dim">{responder.team ?? responder.role}, {responder.availability.replace('_', ' ')}</p><p className="mt-2 text-xs text-faint">Position reported {ago(responder.locationAt)}</p>{responder.assignment && <Button size="sm" className="mt-3" onClick={() => setDrawer(responder.assignment!.incidentId)}>Open assigned incident</Button>}</>}
          {cluster && <ClusterFacts c={cluster} />}
          {hazard && <><Label>Hazard area</Label><p className="text-[15px]">{hazard.name}</p><p className="mt-1 text-[13px] text-dim">Severity {hazard.severity} of 4, {hazard.verification}. Source: {hazard.source}</p><p className="mt-2 text-xs text-faint">Active since {stamp(hazard.startsAt)}</p>{hazard.isSimulated && <div className="mt-2"><SimTag /></div>}</>}
          {zone && <><Label>Risk zone</Label><p className="text-[15px]">{zone.name}</p>{zone.assessment ? <p className="mt-1 text-[13px] text-dim">{zone.assessment.score} of 100, {zone.assessment.category}. Assessed {ago(zone.assessment.assessedAt)}.</p> : <p className="mt-1 text-dim">Not assessed yet.</p>}</>}
        </motion.aside>
      )}</AnimatePresence>
      <IncidentDrawer id={drawer} onClose={() => setDrawer(null)} />
    </div>
  )
}

/* --------------------------------------------------------------- incidents */
type Scope = 'open' | 'all' | 'resolved'
export function Incidents() {
  const [params, setParams] = useSearchParams(), [scope, setScope] = useState<Scope>('open'), [priority, setPriority] = useState(''), [category, setCategory] = useState(''), [text, setText] = useState(''), [page, setPage] = useState(1)
  const filters = { ...(scope === 'open' ? { open: 'true' } : scope === 'resolved' ? { status: 'resolved' } : {}), priority, category, q: text.trim(), page, pageSize: 25, sort: 'created_at', order: 'desc' }
  const q = useIncidents(filters), id = params.get('id'), total = q.data?.total ?? 0, pages = Math.max(1, Math.ceil(total / 25))
  const set = <T,>(f: (v: T) => void) => (v: T) => { f(v); setPage(1) }
  return (
    <div className="pt-2">
      <PageHead over="Incidents" title="Every report, newest first." note="A priority is the triage agent's recommendation until a person confirms or changes it. Hover a priority to see which, and open an incident for the full timeline." />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Segments label="Which incidents" value={scope} onChange={set(setScope)} options={[{ value: 'open', label: 'Open' }, { value: 'all', label: 'All' }, { value: 'resolved', label: 'Resolved' }]} />
        <Select label="Priority" hideLabel small value={priority} onChange={(e) => set(setPriority)(e.target.value)} className="w-40"><option value="">Any priority</option>{PRIORITIES.map((p) => <option key={p} value={p}>{p} {PRIORITY_LABEL[p]}</option>)}</Select>
        <Select label="Category" hideLabel small value={category} onChange={(e) => set(setCategory)(e.target.value)} className="w-48"><option value="">Any category</option>{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</Select>
        <label className="relative min-w-[200px] flex-1 sm:max-w-xs"><span className="sr-only">Search descriptions and areas</span><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden /><input type="search" value={text} onChange={(e) => set(setText)(e.target.value)} placeholder="Search text or area" className="h-9 w-full rounded-md border border-line2 bg-bg pr-3 pl-9 text-[13px] placeholder:text-faint focus:border-accent focus:outline-none" /></label>
      </div>
      <Panel bodyClass="-mx-4 -mb-4 overflow-x-auto">
        <Load q={q} rows={8} empty={<Empty icon={SearchX} title="No incidents match">Change the filters to see more.</Empty>}>{(d) => (
          <table className="w-full min-w-[860px] text-left text-[13px]">
            <thead className="text-xs text-faint"><tr className="border-b border-line">{['Reference', 'What', 'Area', 'Priority', 'Status', 'Checked', 'People', 'Reported'].map((h) => <th key={h} scope="col" className="px-4 py-2.5 font-normal">{h}</th>)}</tr></thead>
            <tbody>{d.items.map((i) => (
              <tr key={i.id} tabIndex={0} onClick={() => setParams({ id: i.id })} onKeyDown={(e) => e.key === 'Enter' && setParams({ id: i.id })} className={cx('cursor-pointer border-b border-line transition-colors last:border-0 hover:bg-raised/60 focus-visible:bg-raised', id === i.id && 'bg-raised/70')}>
                <td className="num px-4 py-3 whitespace-nowrap text-dim">{refOf(i.id)}</td><td className="px-4 py-3"><span className="flex items-center gap-2">{CATEGORY_LABEL[i.category]}{i.isSimulated && <SimTag />}{i.duplicateOf && <Tag tone="warn">Duplicate?</Tag>}</span><span className="block max-w-[36ch] truncate text-xs text-faint">{i.description}</span></td>
                <td className="px-4 py-3">{i.area}</td><td className="px-4 py-3"><PriorityTag priority={i.priority} confirmed={i.priorityConfirmed} /></td><td className="px-4 py-3"><StatusTag status={i.status} /></td><td className="px-4 py-3"><VerificationTag value={i.verification} /></td>
                <td className="num px-4 py-3">{i.peopleCount}{i.medicalNeed && <span className="ml-1 text-high" title="Needs medical care">+</span>}</td><td className="px-4 py-3 text-dim">{ago(i.createdAt)}</td>
              </tr>))}</tbody>
          </table>
        )}</Load>
      </Panel>
      {total > 25 && <nav aria-label="Pages" className="mt-3 flex items-center justify-end gap-2 text-[13px] text-dim"><span className="num">{(page - 1) * 25 + 1}-{Math.min(total, page * 25)} of {total}</span><Button size="sm" look="ghost" icon={ChevronLeft} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Button size="sm" look="ghost" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next<ChevronRight className="size-4" aria-hidden /></Button></nav>}
      <IncidentDrawer id={id} onClose={() => setParams({}, { replace: true })} />
    </div>
  )
}

/* ----------------------------------------------------------- report groups */
function ClusterFacts({ c }: { c: Cluster }) {
  return (<>
    <Label>Report group</Label><p className="text-[15px]">{c.reportCount} {CATEGORY_LABEL[c.category].toLowerCase()} reports</p>
    <div className="mt-2 flex flex-wrap gap-2"><PriorityTag priority={c.priority} /><Tag tone={c.status === 'verified' ? 'good' : c.status === 'dismissed' ? 'neutral' : 'warn'}>{c.status}</Tag>{c.isSimulated && <SimTag />}</div>
    <div className="mt-3"><KV rows={[['Radius', km(c.radiusM)], ['Duplicates', c.duplicates], ['Verified reports', c.verifiedReports], ['Confidence', <Confidence value={c.confidence} />], ['First report', ago(c.firstReportAt)], ['Latest', ago(c.lastReportAt)]]} /></div>
  </>)
}
export function Crowd() {
  const q = useClusters(), open = useIncidents({ open: 'true', pageSize: 200 }), o = useOverview(), [sel, setSel] = useState<string | null>(null), [drawer, setDrawer] = useState<string | null>(null), [show, setShow] = useState<'active' | 'all'>('active')
  const list = useMemo(() => (q.data?.items ?? []).filter((c) => show === 'all' || c.status !== 'dismissed'), [q.data, show]), chosen = list.find((c) => c.id === sel) ?? null
  const members = chosen ? (open.data?.items ?? []).filter((i) => i.clusterId === chosen.id) : open.data?.items
  const dupes = (open.data?.items ?? []).filter((i) => i.duplicateOf)
  const review = useAct((v: { id: string; status: 'verified' | 'dismissed' }) => api(`/incidents/clusters/${v.id}`, { method: 'PATCH', body: { status: v.status } }), 'Group review recorded', ['clusters', 'incidents', 'approvals'])
  return (
    <div className="pt-2">
      <PageHead over="Crowd intelligence" title="Many reports, one situation." note="The triage agent groups reports by place, time and kind, and flags likely duplicates. Many unverified reports raise attention, not certainty. Verify a group once someone has confirmed it." >
        <Segments label="Groups to show" value={show} onChange={setShow} options={[{ value: 'active', label: 'Active' }, { value: 'all', label: 'Include dismissed' }]} />
      </PageHead>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[420px_minmax(0,1fr)]">
        <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3">
          <Load q={q} rows={4} isEmpty={() => list.length === 0} empty={<Panel><Empty icon={Waypoints} title="No report groups">Groups form when three or more related reports arrive close together.</Empty></Panel>}>{() => list.map((c) => (
            <motion.article layout key={c.id} className={cx('rounded-lg p-4 transition-colors', c.id === sel ? 'bg-raised' : 'bg-raised/45 hover:bg-raised/75')}>
              <button type="button" onClick={() => setSel(c.id === sel ? null : c.id)} aria-expanded={c.id === sel} className="w-full text-left">
                <span className="flex items-start justify-between gap-3"><span><span className="block text-[15px]">{c.reportCount} {CATEGORY_LABEL[c.category].toLowerCase()} reports</span><span className="text-[13px] text-dim">{c.duplicates} likely duplicate{c.duplicates === 1 ? '' : 's'}, {c.verifiedReports} verified, latest {ago(c.lastReportAt)}</span></span><PriorityTag priority={c.priority} /></span>
                <span className="mt-3 flex flex-wrap gap-1.5">{Object.entries(c.categories).map(([k, n]) => <Tag key={k}>{CATEGORY_LABEL[k as Category]} {n}</Tag>)}<Tag tone={c.status === 'verified' ? 'good' : c.status === 'dismissed' ? 'neutral' : 'warn'}>{c.status}</Tag>{c.isSimulated && <SimTag />}</span>
              </button>
              <AnimatePresence initial={false}>{c.id === sel && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <div className="mt-3 grid gap-3 border-t border-line pt-3">
                  {c.evidence.length > 0 && <ul className="grid gap-1 text-[13px] text-dim">{c.evidence.map((e, i) => <li key={i} className="flex gap-2"><span className="text-faint">·</span>{e}</li>)}</ul>}
                  <p className="text-xs text-faint">Confidence <Confidence value={c.confidence} />. First report {stamp(c.firstReportAt)}.</p>
                  {c.status === 'unverified' && <div className="flex gap-2"><Button size="sm" look="accent" busy={review.isPending && review.variables?.status === 'verified'} onClick={() => review.mutate({ id: c.id, status: 'verified' })}>Verify group</Button><Button size="sm" look="ghost" busy={review.isPending && review.variables?.status === 'dismissed'} onClick={() => review.mutate({ id: c.id, status: 'dismissed' })}>Dismiss</Button></div>}
                </div>
              </motion.div>}</AnimatePresence>
            </motion.article>
          ))}</Load>
          {dupes.length > 0 && <Panel title="Likely duplicates" aside={<span className="num text-[13px] text-dim">{dupes.length}</span>}><ul className="grid grid-cols-[minmax(0,1fr)] gap-1.5">{dupes.slice(0, 12).map((i) => <li key={i.id}><button type="button" onClick={() => setDrawer(i.id)} className="flex w-full items-center gap-2 rounded-md px-1 py-1 text-left text-[13px] hover:bg-raised"><Dot color={i.priority ? PRIORITY_COLOR[i.priority] : '#828e85'} /><span className="num text-dim">{refOf(i.id)}</span><span className="min-w-0 flex-1 truncate">matches {refOf(i.duplicateOf!)}</span><span className="text-xs text-faint">{ago(i.createdAt)}</span></button></li>)}</ul></Panel>}
        </div>
        <div className="relative h-[60dvh] min-h-[420px] overflow-hidden rounded-lg lg:sticky lg:top-20 lg:h-[calc(100dvh-220px)]">
          {open.error ? <Failed error={open.error} retry={() => void open.refetch()} /> : <OpsMap label="Report groups and their reports" className="absolute inset-0" zoom={14} hazards={o.data?.hazards} clusters={chosen ? [chosen] : list} incidents={members} selected={chosen ? { kind: 'cluster', id: chosen.id } : null} focus={chosen?.location ?? null} focusZoom={15.5} onSelect={(s) => s.kind === 'incident' ? setDrawer(s.id) : s.kind === 'cluster' && setSel(s.id)} />}
          {open.isPending && <div className="absolute inset-x-3 top-3 z-(--z-map-ui)"><Loading rows={1} className="h-8" /></div>}
        </div>
      </div>
      <IncidentDrawer id={drawer} onClose={() => setDrawer(null)} />
    </div>
  )
}
