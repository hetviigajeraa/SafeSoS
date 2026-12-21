import type { EscapeOutput, RouteOption } from '@safesos/shared'
import { useMutation } from '@tanstack/react-query'
import { AlertTriangle, LocateFixed, Route as RouteIcon, Tent, Timer } from 'lucide-react'
import { motion } from 'motion/react'
import { useState } from 'react'
import { useT } from '../../app/i18n.ts'
import { choosePlace, locate, useGeo } from '../../app/ui.ts'
import { OpsMap } from '../../components/map/OpsMap.tsx'
import { Button, Dot, Empty, Failed, PageHead, Panel, SimTag, Skeleton, Tag } from '../../components/ui/core.tsx'
import { api, ApiFailure } from '../../lib/api.ts'
import { ago, cx, km, mins, pct } from '../../lib/format.ts'
import { useLiveEvent, useOverview, useShelters } from '../../lib/live.ts'
import { usePlace } from '../citizen/Home.tsx'

export function RouteFacts({ r }: { r: RouteOption }) {
  return (
    <dl className="grid grid-cols-3 gap-3">
      <div><dt className="text-xs text-dim">Distance</dt><dd className="figure mt-1 text-2xl">{km(r.distanceM)}</dd></div><div><dt className="text-xs text-dim">On foot</dt><dd className="figure mt-1 text-2xl">{mins(r.durationS)}</dd></div><div><dt className="text-xs text-dim">In hazard</dt><dd className={cx('figure mt-1 text-2xl', r.exposedM > 0 && 'text-high')}>{r.exposedM > 0 ? km(r.exposedM) : 'None'}</dd></div>
    </dl>
  )
}

export function Evacuate() {
  const { t } = useT(), place = usePlace(), geo = useGeo(), at = place ? { lat: place.at.lat, lng: place.at.lng } : null, [pick, setPick] = useState<string | null>(null), [stale, setStale] = useState(false)
  const o = useOverview(at), shelters = useShelters(at)
  const plan = useMutation({ mutationFn: (origin: { lat: number; lng: number }) => api<EscapeOutput>('/evacuation/plan', { body: { origin } }), onSuccess: (d) => { setPick(d.recommended?.id ?? null); setStale(false) } })
  useLiveEvent((e) => { if (plan.data && ['hazard.updated', 'shelter.updated'].includes(e.type)) setStale(true) })
  const routes = plan.data ? [plan.data.recommended, ...plan.data.alternatives].filter((r): r is RouteOption => !!r) : [], chosen = routes.find((r) => r.id === pick) ?? routes[0], offline = plan.error instanceof ApiFailure && plan.error.status === 0
  const move = (p: { lat: number; lng: number }) => { choosePlace(p); plan.reset() }
  return (
    <div className="pt-2">
      <PageHead over={t('findWay')} title="to an open shelter." note="Routes are compared by how much known hazard they cross. Conditions change and no route is guaranteed safe.">
        <Button icon={LocateFixed} busy={geo.state === 'asking'} onClick={async () => { const g = await locate(); if (g.at) plan.reset() }}>{t('useLocation')}</Button>
        <Button look="solid" icon={RouteIcon} disabled={!at} busy={plan.isPending} onClick={() => at && plan.mutate(at)}>{plan.data ? 'Check again' : 'Compare routes'}</Button>
      </PageHead>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="relative h-[46dvh] min-h-[320px] overflow-hidden rounded-lg lg:sticky lg:top-20 lg:h-[calc(100dvh-260px)]">
          <OpsMap label="Routes, hazards and shelters. Tap to set your starting point." className="size-full" center={at ? [at.lat, at.lng] : undefined} focus={routes.length ? null : at} focusZoom={14.5} surface zones={o.data?.zones} hazards={o.data?.hazards} shelters={shelters.data?.items} me={at} routes={routes} activeRoute={chosen?.id} fit={chosen?.geometry.coordinates.map(([lng, lat]) => [lat, lng])} onMapClick={move} />
          {!at && <p className="pointer-events-none absolute inset-x-4 top-4 z-(--z-map-ui) rounded-md bg-bg/85 px-3 py-2 text-center backdrop-blur">Tap the map to set where you are.</p>}
        </div>
        <div className="grid content-start gap-4">
          {stale && <div role="status" className="flex items-center gap-3 rounded-lg bg-moderate/14 p-3 text-moderate"><AlertTriangle className="size-4 shrink-0" aria-hidden /><span className="flex-1">Hazards or shelters changed after this check.</span><Button size="sm" onClick={() => at && plan.mutate(at)}>Check again</Button></div>}
          {plan.isPending && <Panel title="Comparing road routes"><div role="status" className="grid gap-2"><span className="sr-only">Comparing routes</span><Skeleton className="h-16" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div></Panel>}
          {plan.error && !offline && <Panel><Failed error={plan.error} retry={() => at && plan.mutate(at)} /></Panel>}
          {offline && <Panel title="No connection"><p className="text-dim">Routes need the server. These are saved shelters with straight-line distance. Roads between you and them may be flooded or closed.</p><ul className="mt-3 grid gap-2">{shelters.data?.items.filter((s) => s.status === 'open').slice(0, 4).map((s) => <li key={s.id} className="flex justify-between gap-3 rounded-md bg-raised/60 px-3 py-2.5"><span>{s.name}</span><span className="num text-dim">{s.distanceM !== undefined ? km(s.distanceM) : ''}</span></li>)}</ul></Panel>}
          {plan.data && !chosen && <Panel><Empty icon={Tent} title="No open shelter with space nearby">Go to higher ground if water is rising and call 112.</Empty></Panel>}
          {chosen && !plan.isPending && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="grid gap-4">
              <Panel title={chosen.id === plan.data!.recommended?.id ? 'Lowest known exposure' : 'Alternative'} aside={chosen.verified ? <Tag tone="info">Road route</Tag> : <Tag tone="bad" icon={AlertTriangle}>Direction only</Tag>}>
                <p className="mb-4 text-lg">{chosen.shelterName}</p><RouteFacts r={chosen} />
                <p className="mt-4 text-dim">{chosen.reason}</p>
                {chosen.hazards.length > 0 && <ul className="mt-3 grid gap-1.5">{chosen.hazards.map((h) => <li key={h.id} className="flex items-center gap-2 text-[13px]"><Dot color="#e65c55" />{h.name}: {km(h.exposedM)} inside, severity {h.severity} of 4</li>)}</ul>}
                <p className="mt-4 flex items-center gap-2 border-t border-line pt-3 text-xs text-faint"><Timer className="size-3.5" aria-hidden />Checked {ago(plan.data!.dataFreshness)}. Confidence {pct(chosen.confidence)}. {chosen.provider}</p>
              </Panel>
              {routes.length > 1 && <Panel title="Compare"><div role="radiogroup" aria-label="Routes" className="grid gap-2">{routes.map((r) => <button key={r.id} type="button" role="radio" aria-checked={r.id === chosen.id} onClick={() => setPick(r.id)} className={cx('flex items-center gap-3 rounded-md px-3 py-2.5 text-left transition-colors', r.id === chosen.id ? 'bg-ink text-bg' : 'bg-raised/60 hover:bg-raised')}><span className="min-w-0 flex-1"><span className="block truncate">{r.shelterName}</span><span className={cx('block text-xs', r.id === chosen.id ? 'text-bg/65' : 'text-faint')}>{r.exposedM > 0 ? `${km(r.exposedM)} in hazard` : 'No known hazard crossed'}</span></span><span className="num text-[13px]">{km(r.distanceM)}</span></button>)}</div></Panel>}
              <Panel title="Before you go"><ul className="grid list-disc gap-1.5 pl-4 text-dim">{plan.data!.limitations.map((l) => <li key={l}>{l}</li>)}<li>Turn back if water covers the road. Never walk through moving water.</li></ul></Panel>
            </motion.div>
          )}
          {plan.isIdle && <Panel title="How this works"><p className="text-dim">SafeSOS asks the road network for routes to nearby open shelters, then measures how far each one runs through an active hazard. You see the numbers, the alternatives and what is not known.</p>{o.data && <p className="mt-3 flex flex-wrap items-center gap-2 text-dim"><Dot color={o.data.hazards.length ? '#e65c55' : '#a5e5b1'} />{o.data.hazards.length ? `${o.data.hazards.length} active hazard${o.data.hazards.length > 1 ? 's' : ''} recorded` : 'No active hazards recorded'}{o.data.simulation && <SimTag />}</p>}</Panel>}
        </div>
      </div>
    </div>
  )
}
