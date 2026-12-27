import type { EscapeOutput, LatLng, RouteOption } from '@safesos/shared'
import { progress as along } from '@safesos/shared/navigation'
import { useMutation } from '@tanstack/react-query'
import L from 'leaflet'
import { AlertTriangle, ArrowUp, ArrowUpLeft, ArrowUpRight, ChevronDown, ChevronUp, Clock, CornerUpLeft, CornerUpRight, Crosshair, Eye, Flag, Footprints, House, Info, Layers, LifeBuoy, ListOrdered, LocateFixed, Maximize2, Minus, Navigation2, Phone, Plus, RotateCw, Tent, Undo2, Volume2, VolumeX, X, type LucideIcon } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Marker, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import { Link } from 'react-router'
import { choosePlace, locate, useGeo } from '../../app/ui.ts'
import { HAZARD_LOOK, OpsMap } from '../../components/map/OpsMap.tsx'
import { Button, Dot, LinkButton, SimTag, Skeleton, Tag } from '../../components/ui/core.tsx'
import { toast } from '../../components/ui/overlay.tsx'
import { api, ApiFailure } from '../../lib/api.ts'
import { ago, cx, km, pct } from '../../lib/format.ts'
import { useLiveEvent, useOverview, useShelters } from '../../lib/live.ts'
import { usePlace } from '../citizen/Home.tsx'

/* ------------------------------------------------------------------ helpers */
type Plan = EscapeOutput
type Fix = LatLng & { accuracyM: number; at: number }
const routesOf = (p?: Plan) => (p ? [p.recommended, ...p.alternatives].filter((r): r is RouteOption => !!r) : [])
const dist = (m: number) => (m < 1000 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : km(m))
const minutes = (s: number) => (s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`)
const clock = (s: number) => new Date(Date.now() + s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const latlngs = (r: RouteOption) => r.geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number])

export function maneuverIcon(s?: { type: string; modifier: string | null }): LucideIcon {
  if (!s) return ArrowUp
  if (s.type === 'arrive') return Flag
  if (s.type === 'depart') return Navigation2
  if (s.type.includes('roundabout') || s.type.includes('rotary')) return RotateCw
  const m = s.modifier ?? ''
  return m === 'uturn' ? Undo2 : m === 'left' || m === 'sharp left' ? CornerUpLeft : m === 'right' || m === 'sharp right' ? CornerUpRight : m === 'slight left' ? ArrowUpLeft : m === 'slight right' ? ArrowUpRight : ArrowUp
}
/** The strongest thing SafeSOS says about a route is "lowest known exposure". Never "safe". */
export function verdict(r: RouteOption, best: boolean): { text: string; tone: 'good' | 'warn' | 'bad' } {
  if (r.mode === 'straight') return { text: 'Direction only', tone: 'bad' }
  if (r.reports.some((x) => x.blocking)) return { text: 'May be blocked', tone: 'bad' }
  if (r.exposedM > 0) return { text: 'Crosses a hazard', tone: 'bad' }
  if (best) return { text: 'Lowest known exposure', tone: 'good' }
  return r.reports.length ? { text: 'Reports nearby', tone: 'warn' } : { text: 'No known hazard', tone: 'good' }
}
const REPORT = (blocking: boolean) => L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: `<div class="rpt${blocking ? ' blk' : ''}" aria-hidden="true">${blocking ? '×' : '!'}</div>` })
/** Keep a fitted route clear of the side panel (desktop) or the bottom sheet (phone). */
const pad = () => (matchMedia('(min-width: 1024px)').matches ? { tl: [430, 50] as [number, number], br: [70, 40] as [number, number] } : { tl: [24, 70] as [number, number], br: [70, Math.round(innerHeight * 0.4)] as [number, number] })
const speak = (text: string) => { try { speechSynthesis.cancel(); speechSynthesis.speak(new SpeechSynthesisUtterance(text)) } catch { /* no speech on this device */ } }

/* --------------------------------------------------------------- map controls */
function Controls({ me, nav, onFollow, fitPoints, onDrag, legend, setLegend }: { me: LatLng | null; nav: boolean; onFollow: () => void; fitPoints?: [number, number][]; onDrag: () => void; legend: boolean; setLegend: (v: boolean) => void }) {
  const map = useMap(), ref = useRef<HTMLDivElement>(null)
  useEffect(() => { if (ref.current) { L.DomEvent.disableClickPropagation(ref.current); L.DomEvent.disableScrollPropagation(ref.current) } }, [])
  useMapEvents({ dragstart: onDrag })
  const btn = 'grid size-11 place-items-center bg-bg/92 text-ink backdrop-blur transition-colors hover:bg-raised disabled:opacity-40'
  return (
    <div ref={ref} className="absolute top-[72px] right-3 z-(--z-map-ui) grid gap-2 lg:top-20">
      <div className="grid overflow-hidden rounded-lg shadow-float"><button type="button" className={btn} onClick={() => map.zoomIn()} aria-label="Zoom in"><Plus className="size-5" aria-hidden /></button><span className="h-px bg-line" /><button type="button" className={btn} onClick={() => map.zoomOut()} aria-label="Zoom out"><Minus className="size-5" aria-hidden /></button></div>
      <button type="button" className={cx(btn, 'rounded-lg shadow-float')} disabled={!me} onClick={() => { if (nav) onFollow(); else if (me) map.flyTo([me.lat, me.lng], Math.max(map.getZoom(), 16), { duration: 0.6 }) }} aria-label="Centre on my position"><Crosshair className="size-5" aria-hidden /></button>
      {fitPoints && fitPoints.length > 1 && <button type="button" className={cx(btn, 'rounded-lg shadow-float')} onClick={() => { const q = pad(); map.fitBounds(L.latLngBounds(fitPoints), { paddingTopLeft: q.tl, paddingBottomRight: q.br, maxZoom: 16 }) }} aria-label="Show the whole route"><Maximize2 className="size-[18px]" aria-hidden /></button>}
      <button type="button" className={cx(btn, 'rounded-lg shadow-float', legend && 'bg-ink text-bg hover:bg-ink')} aria-pressed={legend} onClick={() => setLegend(!legend)} aria-label="Map key"><Layers className="size-[18px]" aria-hidden /></button>
    </div>
  )
}
function Key() {
  const row = (mark: ReactNode, text: string) => <li className="flex items-center gap-2.5">{mark}<span>{text}</span></li>
  return (
    <motion.div initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 8 }} className="absolute top-20 right-16 z-(--z-map-ui) w-60 rounded-lg bg-bg/94 p-3 text-xs text-dim shadow-float backdrop-blur lg:top-28">
      <p className="mb-2 font-medium text-ink">Map key</p>
      <ul className="grid gap-1.5">
        {row(<span className="h-1.5 w-5 rounded-full bg-accent" />, 'Chosen route')}
        {row(<span className="w-5 border-t-2 border-dotted border-[#8f9b93]" />, 'Alternative, tap to choose')}
        {row(<span className="w-5 border-t-2 border-dotted border-moderate" />, 'Direction only, not a road')}
        {row(<span className="h-3 w-5 rounded-[3px] border-2 border-[#ff8a80] bg-critical/30" />, 'Hazard confirmed by the authority')}
        {row(<span className="h-3 w-5 rounded-[3px] border-2 border-dashed border-[#f0a35e] bg-high/25" />, 'Hazard reported, not confirmed')}
        {row(<span className="h-3 w-5 rounded-[3px] border-2 border-dashed border-moderate bg-critical/20" />, 'Drill hazard, simulated')}
        {row(<span className="h-2 w-5 rounded-full" style={{ background: 'linear-gradient(90deg,#20704e,#dac84e,#d0382c)' }} />, 'Predicted risk, an estimate')}
        {row(<span className="rpt" style={{ width: 16, height: 16, fontSize: 10 }}>!</span>, 'Citizen report near a route')}
        {row(<span className="rpt blk" style={{ width: 16, height: 16, fontSize: 11 }}>×</span>, 'Report that the way may be blocked')}
        {row(<span className="size-3 rounded-[3px] bg-accent" />, 'Open shelter')}
        {row(<span className="size-3 rounded-full border-2 border-ink bg-water" />, 'You')}
      </ul>
    </motion.div>
  )
}

/* ------------------------------------------------------------------- page */
export function EscapePlan() {
  const place = usePlace(), geo = useGeo(), at = place ? { lat: place.at.lat, lng: place.at.lng } : null
  const accuracyM = place && 'accuracyM' in place.at ? (place.at.accuracyM ?? null) : null, fromDevice = geo.source === 'device' && !!geo.at
  const o = useOverview(at), shelters = useShelters(at)
  const [dest, setDest] = useState<string | null>(() => { const to = new URLSearchParams(location.search).get('to'); return to && /^[0-9a-f-]{36}$/i.test(to) ? to : null }), [pick, setPick] = useState<string | null>(null), [legend, setLegend] = useState(false), [open, setOpen] = useState(false)
  const [nav, setNav] = useState<RouteOption | null>(null), [fix, setFix] = useState<Fix | null>(null), [gpsErr, setGpsErr] = useState<string | null>(null), [follow, setFollow] = useState(true)
  const [arrived, setArrived] = useState<string | null>(null), [voice, setVoice] = useState(false), [showSteps, setShowSteps] = useState(false)
  const lastPlan = useRef(0), planned = useRef<string | null>(null), offCount = useRef(0), box = useRef<HTMLDivElement>(null), [top, setTop] = useState(64)
  // Fill the screen below whatever banners sit above (drill, offline), and above the phone tab bar.
  useLayoutEffect(() => { const y = Math.round((box.current?.getBoundingClientRect().top ?? 64) + scrollY); if (y !== top) setTop(y) })
  useEffect(() => { const f = () => setTop(Math.round((box.current?.getBoundingClientRect().top ?? 64) + scrollY)), ro = new ResizeObserver(f); ro.observe(document.body); addEventListener('resize', f); return () => { ro.disconnect(); removeEventListener('resize', f) } }, [])

  const plan = useMutation({
    mutationFn: (v: { origin: LatLng; shelterId?: string; reason?: 'request' | 'off_route' | 'hazard_change' }) => { lastPlan.current = Date.now(); return api<Plan>('/evacuation/plan', { body: v }) },
    onSuccess: (d) => setPick(d.recommended?.id ?? null),
  })
  const routes = routesOf(plan.data), chosen = routes.find((r) => r.id === pick) ?? routes[0] ?? null
  const offline = plan.error instanceof ApiFailure && plan.error.status === 0

  // 1. Ask for the device position when the page opens. The page itself is the visible reason for the prompt.
  useEffect(() => { if (!geo.at && geo.state === 'idle') void locate() }, [])                                   // eslint-disable-line react-hooks/exhaustive-deps
  // 2. Plan as soon as there is a starting point, and again when it or the destination changes.
  useEffect(() => {
    if (!at || nav) return
    const key = `${at.lat.toFixed(4)},${at.lng.toFixed(4)}|${dest}`
    if (planned.current === key) return
    planned.current = key
    plan.mutate({ origin: at, shelterId: dest ?? undefined })
  }, [at?.lat, at?.lng, dest, nav])                                                                                // eslint-disable-line react-hooks/exhaustive-deps
  // 3. New hazard or shelter information: recalculate, at most every 15 s.
  useLiveEvent((e) => {
    if (!['hazard.updated', 'shelter.updated'].includes(e.type) || Date.now() - lastPlan.current < 15_000) return
    const from = nav && fix ? fix : at
    if (!from || (!plan.data && !nav)) return
    plan.mutate({ origin: { lat: from.lat, lng: from.lng }, reason: 'hazard_change' }, { onSuccess: (d) => {
      if (nav && d.recommended) { if (d.recommended.shelterId !== nav.shelterId) toast(`Hazard information changed. New destination: ${d.recommended.shelterName}.`, 'info'); else toast('Hazard information changed. Route recalculated.', 'info'); setNav(d.recommended) }
      else if (nav) { toast('No route can be recommended now. Read the guidance below.', 'error'); setNav(null) }
      else toast('Hazard information changed. Routes recalculated.', 'info')
    } })
  })

  /* ------------------------------------------------------------ navigation */
  useEffect(() => {
    if (!nav) return
    if (!('geolocation' in navigator)) { setGpsErr('This device has no location service, so turns cannot be followed.'); return }
    let lock: { release(): Promise<void> } | null = null
    void (navigator as any).wakeLock?.request('screen').then((l: any) => { lock = l }).catch(() => {})
    const id = navigator.geolocation.watchPosition(
      (p) => { setGpsErr(null); setFix({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), accuracyM: Math.round(p.coords.accuracy), at: p.timestamp }) },
      (e) => setGpsErr(e.code === 1 ? 'Location is blocked for this site, so turns cannot be followed. Allow it in the browser settings.' : 'No GPS fix yet. Move to open sky if you can.'),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20_000 })
    return () => { navigator.geolocation.clearWatch(id); void lock?.release().catch(() => {}) }
  }, [!!nav])                                                                                                     // eslint-disable-line react-hooks/exhaustive-deps
  const prog = useMemo(() => (nav && fix && nav.steps.length ? along(nav.geometry.coordinates, nav.steps, [fix.lng, fix.lat]) : null), [nav, fix])
  const next = prog && nav ? nav.steps[prog.stepIndex] : nav?.steps[1], then = prog && nav ? nav.steps[prog.stepIndex + 1] : nav?.steps[2]
  const remainingM = prog?.remainingM ?? nav?.distanceM ?? 0, remainingS = nav ? (nav.durationS * remainingM) / Math.max(1, nav.distanceM) : 0
  const precise = !!fix && fix.accuracyM <= 100
  // Off the route on two fixes in a row, with a usable fix: plan again from here to the same shelter.
  useEffect(() => {
    if (!nav || !prog || !fix) return
    if (prog.arrived) { setArrived(nav.shelterName); setNav(null); if (voice) speak(`You have reached ${nav.shelterName}.`); return }
    const limit = Math.max(40, fix.accuracyM * 1.2)
    offCount.current = precise && prog.offRouteM > limit ? offCount.current + 1 : 0
    if (offCount.current >= 2 && !plan.isPending && Date.now() - lastPlan.current > 20_000) {
      offCount.current = 0
      toast('You left the route. Finding a new one.', 'info')
      plan.mutate({ origin: { lat: fix.lat, lng: fix.lng }, shelterId: nav.shelterId, reason: 'off_route' }, { onSuccess: (d) => { if (d.recommended) setNav(d.recommended); else { setNav(null); toast('No new route to that shelter. Read the guidance below.', 'error') } } })
    }
  }, [prog, fix]) // eslint-disable-line react-hooks/exhaustive-deps
  const spoken = useRef(-1)
  useEffect(() => { if (voice && prog && next && spoken.current !== prog.stepIndex) { spoken.current = prog.stepIndex; speak(`In ${dist(prog.toNextM)}, ${next.text}`) } }, [voice, prog?.stepIndex]) // eslint-disable-line react-hooks/exhaustive-deps

  const start = (r: RouteOption) => { setArrived(null); setFix(null); setGpsErr(null); setFollow(true); offCount.current = 0; spoken.current = -1; setNav(r); setOpen(false) }
  const stop = () => { setNav(null); setFix(null); try { speechSynthesis.cancel() } catch { /* none */ } }
  const me = nav && fix ? { lat: fix.lat, lng: fix.lng } : at
  const openShelters = (shelters.data?.items ?? []).filter((s) => s.status === 'open' && s.available > 0)
  const near = o.data?.here?.nearestHazard
  const fit = nav ? undefined : chosen ? [...latlngs(chosen), ...(at ? [[at.lat, at.lng] as [number, number]] : [])] : undefined

  return (
    <div ref={box} style={{ '--top': `${top}px` } as React.CSSProperties} className="relative -mx-4 h-[calc(100dvh-var(--top)-92px-env(safe-area-inset-bottom))] min-h-[460px] overflow-hidden sm:-mx-6 lg:mx-0 lg:h-[calc(100dvh-var(--top)-3.25rem)] lg:rounded-xl">
      <h1 className="sr-only">Escape plan</h1>
      <OpsMap label="Escape plan map: your position, routes, hazards, reports and shelters" className="absolute inset-0" zoom={14} center={at ? [at.lat, at.lng] : undefined}
        surface places zones={o.data?.zones} hazards={o.data?.hazards} shelters={shelters.data?.items} me={me} meAccuracyM={nav ? fix?.accuracyM : accuracyM}
        routes={nav ? [nav] : routes} activeRoute={nav?.id ?? chosen?.id} onRouteSelect={nav ? undefined : setPick}
        fit={fit} fitPad={pad()} focus={nav && follow ? me : !chosen ? at : null} focusZoom={nav ? 17 : 15}
        onMapClick={!nav && !fromDevice ? (p) => { choosePlace(p); setPick(null) } : undefined}>
        <Controls me={me} nav={!!nav} onFollow={() => setFollow(true)} fitPoints={fit} legend={legend} setLegend={setLegend} onDrag={() => setFollow(false)} />
        {(nav ?? chosen)?.reports.filter((x) => x.location).map((x) => <Marker key={x.id} position={[x.location!.lat, x.location!.lng]} icon={REPORT(x.blocking)} zIndexOffset={300}><Tooltip className="tip" direction="top" offset={[0, -12]}>{x.blocking ? 'Way may be blocked: ' : 'Citizen report: '}{x.category.replace('_', ' ')}<br />{x.verification === 'verified' ? 'Confirmed by the authority' : 'Not confirmed'}, {ago(x.at)}, {x.distanceM} m from the route</Tooltip></Marker>)}
      </OpsMap>
      <AnimatePresence>{legend && <Key />}</AnimatePresence>

      {/* SOS stays on screen in every state. */}
      <Link to="/app/sos" className="absolute top-3 right-3 z-(--z-map-ui) flex h-11 items-center gap-2 rounded-full bg-critical pr-4 pl-3 font-medium text-[#1b0b0a] shadow-float transition-[filter] hover:brightness-110"><LifeBuoy className="size-5" aria-hidden />SOS</Link>

      <Link to="/vision" className="absolute top-3 right-[112px] z-(--z-map-ui) flex h-11 items-center gap-2 rounded-full bg-ink pr-4 pl-3 font-medium text-bg shadow-float hover:bg-white"><Eye className="size-5" aria-hidden />Show and ask</Link>

      <AnimatePresence mode="wait">
        {nav ? <Navigating key="nav" r={nav} next={next} then={then} toNextM={prog?.toNextM ?? next?.distanceM ?? 0} remainingM={remainingM} remainingS={remainingS} fix={fix} gpsErr={gpsErr} precise={precise}
          offRouteM={prog?.offRouteM ?? 0} rerouting={plan.isPending} voice={voice} setVoice={setVoice} showSteps={showSteps} setShowSteps={setShowSteps} stepIndex={prog?.stepIndex ?? 1} follow={follow} onFollow={() => setFollow(true)} onEnd={stop} />
          : (
          <motion.section key="plan" aria-label="Escape plan" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={{ duration: 0.3, ease: [0.2, 0.75, 0.2, 1] }}
            className={cx('absolute inset-x-0 bottom-0 z-(--z-map-ui) flex flex-col rounded-t-2xl bg-bg/96 shadow-float backdrop-blur-md transition-[max-height] duration-300 lg:inset-y-3 lg:right-auto lg:left-3 lg:max-h-none lg:w-[400px] lg:rounded-xl', open ? 'max-h-[78%]' : 'max-h-[44%]')}>
            <button type="button" onClick={() => setOpen(!open)} className="grid place-items-center pt-2 pb-1 lg:hidden" aria-label={open ? 'Show less' : 'Show more'} aria-expanded={open}><span className="h-1.5 w-10 rounded-full bg-line2" /></button>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 lg:pt-4">
              <Header place={place} accuracyM={accuracyM} fromDevice={fromDevice} geoState={geo.state} dest={dest} setDest={(d) => { setDest(d); setPick(null) }} shelters={openShelters} />
              {near && <p className="mt-3 flex flex-wrap items-center gap-2 text-[13px] text-dim"><Dot color={near.isSimulated ? '#e5c66b' : '#e65c55'} pulse={near.distanceM === 0} />{near.name}, {near.distanceM === 0 ? 'where you are' : `${dist(near.distanceM)} away`}. {HAZARD_LOOK(near).label}.{near.isSimulated && <SimTag />}</p>}
              <Body plan={plan.data} pending={plan.isPending} error={plan.error} offline={offline} at={at} routes={routes} chosen={chosen} setPick={setPick} onStart={start} arrived={arrived} clearArrived={() => setArrived(null)}
                retry={() => at && plan.mutate({ origin: at, shelterId: dest ?? undefined })} shelters={openShelters} canNavigate={'geolocation' in navigator} />
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  )
}

/* -------------------------------------------------------------- from / to */
function Header({ place, accuracyM, fromDevice, geoState, dest, setDest, shelters }: { place: ReturnType<typeof usePlace>; accuracyM: number | null; fromDevice: boolean; geoState: string; dest: string | null; setDest: (d: string | null) => void; shelters: { id: string; name: string; available: number; distanceM?: number }[] }) {
  return (
    <div>
      <p className="text-xs tracking-wide text-accent uppercase">Escape plan</p>
      <div className="mt-2 grid grid-cols-[18px_minmax(0,1fr)] gap-x-3 rounded-lg bg-raised/60 p-3">
        <span className="mt-1.5 size-3 rounded-full border-2 border-ink bg-water" aria-hidden />
        <div className="flex min-w-0 items-center gap-2">
          <p className="min-w-0 flex-1"><span className="block text-xs text-faint">From</span><span className="block truncate">{place ? (fromDevice ? 'Your location' : place.label) : geoState === 'asking' ? 'Finding your location…' : 'Not set'}</span>
            {place && <span className="block text-xs text-faint">{fromDevice ? `GPS within ${dist(Math.max(5, accuracyM ?? 0))}` : place.label === 'Saved home' ? 'From your profile' : 'Chosen on the map'}{place.when && `, ${ago(place.when)}`}</span>}</p>
          <Button size="sm" look="ghost" icon={LocateFixed} busy={geoState === 'asking'} onClick={() => void locate()} aria-label="Use my GPS location">GPS</Button>
        </div>
        <span className="mx-auto my-1 h-4 w-px bg-line2" aria-hidden /><span />
        <Tent className="mt-1 size-[18px] text-accent" aria-hidden />
        <label className="min-w-0"><span className="block text-xs text-faint">To</span>
          <select value={dest ?? ''} onChange={(e) => setDest(e.target.value || null)} className="mt-0.5 w-full truncate rounded-md border border-line2 bg-bg px-2 py-1.5 text-[15px]">
            <option value="">Best open shelter, chosen by exposure</option>
            {shelters.map((s) => <option key={s.id} value={s.id}>{s.name}, {s.available} places{s.distanceM !== undefined ? `, ${km(s.distanceM)}` : ''}</option>)}
          </select>
        </label>
      </div>
      {geoState === 'denied' && <p role="alert" className="mt-2 text-[13px] text-moderate">Location is blocked for this site. Allow it in the browser, or tap the map to set where you are. Live turn-by-turn needs location.</p>}
      {geoState === 'unavailable' && <p role="alert" className="mt-2 text-[13px] text-moderate">Your device could not find its location. Tap the map to set where you are.</p>}
    </div>
  )
}

/* --------------------------------------------------------- routes and states */
function Body(p: { plan?: Plan; pending: boolean; error: unknown; offline: boolean; at: LatLng | null; routes: RouteOption[]; chosen: RouteOption | null; setPick: (id: string) => void; onStart: (r: RouteOption) => void; arrived: string | null; clearArrived: () => void; retry: () => void; shelters: { id: string; name: string; distanceM?: number }[]; canNavigate: boolean }) {
  if (p.arrived) return (
    <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} className="mt-4 rounded-lg bg-accent/12 p-4">
      <p className="flex items-center gap-2 text-accent"><Flag className="size-4" aria-hidden />You have reached</p><p className="headline mt-1 text-2xl">{p.arrived}</p>
      <p className="mt-2 text-dim">Tell the shelter staff you arrived. If anyone with you needs medical help, say so now.</p>
      <Button size="sm" className="mt-3" onClick={p.clearArrived}>Done</Button>
    </motion.div>
  )
  if (!p.at) return <div className="mt-4 grid gap-2 text-dim"><p>SafeSOS needs a starting point to plan a way out. Allow location, or tap the map where you are.</p><Guidance lines={[]} /></div>
  if (p.pending && !p.plan) return <div role="status" className="mt-4 grid gap-2"><span className="text-[13px] text-dim">Asking the road network for routes and checking them against hazards…</span><Skeleton className="h-24" /><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
  if (p.offline) return (
    <div className="mt-4"><p className="flex items-center gap-2 text-moderate"><AlertTriangle className="size-4" aria-hidden />No connection. Routes need the server.</p>
      <p className="mt-2 text-[13px] text-dim">Saved shelters with straight-line distance. These are not routes: roads between you and them may be flooded or closed.</p>
      <ul className="mt-2 grid gap-1.5">{p.shelters.slice(0, 4).map((s) => <li key={s.id} className="flex justify-between gap-3 rounded-md bg-raised/60 px-3 py-2"><span className="truncate">{s.name}</span><span className="num text-dim">{s.distanceM !== undefined ? km(s.distanceM) : ''}</span></li>)}</ul><Guidance lines={[]} /></div>
  )
  if (p.error) return <div className="mt-4"><p role="alert" className="text-[#f59a94]">Routes could not be planned: {p.error instanceof Error ? p.error.message : 'unknown error'}</p><Button size="sm" className="mt-2" onClick={p.retry}>Try again</Button><Guidance lines={p.plan?.guidance ?? []} /></div>
  if (!p.plan) return null
  if (!p.chosen) return <div className="mt-4"><p className="flex items-center gap-2"><AlertTriangle className="size-4 text-moderate" aria-hidden />No route can be recommended.</p><ul className="mt-2 grid list-disc gap-1 pl-4 text-[13px] text-dim">{p.plan.limitations.slice(1).map((l) => <li key={l}>{l}</li>)}</ul><Guidance lines={p.plan.guidance} /></div>

  const best = p.plan.recommended?.id
  return (
    <div className="mt-4 grid gap-3">
      {p.pending && <p role="status" className="flex items-center gap-2 text-[13px] text-dim"><RotateCw className="size-3.5 animate-spin" aria-hidden />Recalculating…</p>}
      <div role="radiogroup" aria-label="Routes" className="grid gap-2">
        {p.routes.map((r, i) => { const on = r.id === p.chosen!.id, v = verdict(r, r.id === best); return (
          <motion.div key={r.id} layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className={cx('rounded-lg border transition-colors', on ? 'border-accent/60 bg-accent/7' : 'border-line bg-raised/40 hover:bg-raised/70')}>
            <button type="button" role="radio" aria-checked={on} onClick={() => p.setPick(r.id)} className="flex w-full items-start gap-3 p-3 text-left">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2"><Tag tone={v.tone}>{v.text}</Tag>{r.reports.length > 0 && !r.reports.some((x) => x.blocking) && <Tag tone="warn">{r.reports.length} report{r.reports.length > 1 ? 's' : ''} nearby</Tag>}</span>
                <span className="mt-1.5 block truncate">{r.shelterName}</span>
                <span className="mt-0.5 block text-xs text-faint">{km(r.distanceM)}{r.exposedM > 0 ? `, ${dist(r.exposedM)} in a hazard` : ''}{r.shelterAvailable !== null ? `, ${r.shelterAvailable} places free` : ''}</span>
              </span>
              <span className="shrink-0 text-right"><span className="figure block text-2xl">{minutes(r.durationS)}</span><span className="block text-xs text-faint">{r.mode === 'straight' ? 'straight line' : `arrive ${clock(r.durationS)}`}</span></span>
            </button>
            <AnimatePresence initial={false}>{on && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <div className="grid gap-3 border-t border-line px-3 pt-3 pb-3">
                  <p className="text-[13px] text-dim">{r.reason}</p>
                  {r.hazards.length > 0 && <ul className="grid gap-1 text-[13px]">{r.hazards.map((h) => <li key={h.id} className="flex items-center gap-2"><Dot color="#e65c55" />{h.name}: {dist(h.exposedM)} inside, severity {h.severity} of 4</li>)}</ul>}
                  {r.reports.length > 0 && <ul className="grid gap-1 text-[13px] text-dim">{r.reports.slice(0, 4).map((x) => <li key={x.id} className="flex items-center gap-2"><span className={cx('rpt', x.blocking && 'blk')} style={{ width: 16, height: 16, fontSize: 10 }} aria-hidden>{x.blocking ? '×' : '!'}</span>{x.category.replace('_', ' ')}, {x.distanceM} m from the route, {x.verification === 'verified' ? 'confirmed' : 'not confirmed'}, {ago(x.at)}</li>)}</ul>}
                  <dl className="grid grid-cols-3 gap-2 text-xs"><div><dt className="text-faint">Confidence</dt><dd className="num mt-0.5 text-[15px]" title="How sure SafeSOS is about this ranking from the data it has. Not a safety guarantee.">{pct(r.confidence)}</dd></div><div><dt className="text-faint">Walking time</dt><dd className="mt-0.5 text-[13px] leading-tight">{r.etaSource}</dd></div><div><dt className="text-faint">Roads</dt><dd className="mt-0.5 text-[13px] leading-tight">{r.mode === 'foot' ? 'Walking network' : r.mode === 'road_estimate' ? 'Vehicle roads' : 'Not checked'}</dd></div></dl>
                  {r.mode === 'straight' ? <p className="rounded-md bg-moderate/12 px-3 py-2 text-[13px] text-moderate">No turn-by-turn guidance: this is a direction, not a road route.</p>
                    : <div className="flex flex-wrap gap-2"><Button look="solid" icon={Navigation2} disabled={!p.canNavigate} onClick={() => p.onStart(r)}>Start navigation</Button><StepsPreview r={r} /></div>}
                </div>
              </motion.div>
            )}</AnimatePresence>
          </motion.div>
        ) })}
      </div>
      <Freshness plan={p.plan} />
      {p.plan.guidance.length > 0 && <Guidance lines={p.plan.guidance} />}
      <LinkButton to="/app/area" size="sm" look="ghost" icon={House} className="justify-self-start">My area: risk, alerts and contacts</LinkButton>
    </div>
  )
}
function StepsPreview({ r }: { r: RouteOption }) {
  const [open, setOpen] = useState(false)
  return <>
    <Button icon={ListOrdered} onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide steps' : `${r.steps.length} steps`}</Button>
    {open && <ol className="mt-1 grid w-full gap-1.5 text-[13px]">{r.steps.map((s, i) => { const I = maneuverIcon(s); return <li key={i} className="flex items-start gap-2.5"><I className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden /><span className="flex-1">{s.text}</span>{s.distanceM > 0 && <span className="num text-faint">{dist(s.distanceM)}</span>}</li> })}</ol>}
  </>
}
function Freshness({ plan }: { plan: Plan }) {
  const [open, setOpen] = useState(false), r = plan.recommended
  return (
    <div className="rounded-lg bg-raised/40 p-3 text-xs text-dim">
      <p className="flex items-start gap-2"><Clock className="mt-px size-3.5 shrink-0" aria-hidden /><span>Checked {ago(plan.dataFreshness)}. {plan.hazardsUpdatedAt ? `Newest hazard record ${ago(plan.hazardsUpdatedAt)}.` : 'No active hazard records nearby.'} {r ? r.provider : ''}.</span></p>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="mt-2 flex items-center gap-1 text-ink/80 hover:text-ink"><Info className="size-3.5" aria-hidden />What this cannot know{open ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}</button>
      {open && <ul className="mt-2 grid list-disc gap-1 pl-4">{plan.limitations.map((l) => <li key={l}>{l}</li>)}<li>Turn back if water covers the road. Never walk or drive through moving water.</li></ul>}
    </div>
  )
}
function Guidance({ lines }: { lines: string[] }) {
  const list = lines.length ? lines : ['If you are in danger now, call 112.', 'Follow instructions from the Municipal Corporation, the police and NDMA. They take priority over this app.']
  return (
    <div className="mt-3 rounded-lg border border-critical/40 bg-critical/8 p-3">
      <p className="text-[13px] font-medium text-[#f7b0ab]">Official emergency guidance</p>
      <ul className="mt-1.5 grid gap-1 text-[13px] text-dim">{list.map((l) => <li key={l}>{l}</li>)}</ul>
      <a href="tel:112" className="mt-2 inline-flex h-9 items-center gap-2 rounded-md bg-critical px-3 text-[13px] font-medium text-[#1b0b0a]"><Phone className="size-4" aria-hidden />Call 112</a>
    </div>
  )
}

/* --------------------------------------------------------------- navigating */
function Navigating(p: { r: RouteOption; next?: RouteOption['steps'][number]; then?: RouteOption['steps'][number]; toNextM: number; remainingM: number; remainingS: number; fix: Fix | null; gpsErr: string | null; precise: boolean; offRouteM: number; rerouting: boolean; voice: boolean; setVoice: (v: boolean) => void; showSteps: boolean; setShowSteps: (v: boolean) => void; stepIndex: number; follow: boolean; onFollow: () => void; onEnd: () => void }) {
  const I = maneuverIcon(p.next), status = p.gpsErr ?? (!p.fix ? 'Waiting for GPS…' : !p.precise ? `GPS is weak, within ${dist(p.fix.accuracyM)}. Turns may be late.` : p.rerouting ? 'Finding a new route…' : p.offRouteM > 40 ? `${dist(p.offRouteM)} off the route` : null)
  return (
    <motion.div key="nav" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="pointer-events-none absolute inset-0 z-(--z-map-ui)">
      <motion.div initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="pointer-events-auto absolute top-3 right-[110px] left-3 rounded-xl bg-accent p-4 text-[#0b1a10] shadow-float lg:right-auto lg:w-[440px]">
        <div className="flex items-center gap-4" aria-live="polite">
          <AnimatePresence mode="popLayout"><motion.span key={p.stepIndex} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="grid size-14 shrink-0 place-items-center rounded-lg bg-[#0b1a10]/12"><I className="size-9" strokeWidth={2.2} aria-hidden /></motion.span></AnimatePresence>
          <div className="min-w-0"><p className="figure text-3xl leading-none">{dist(p.toNextM)}</p><p className="mt-1 text-[17px] leading-snug font-medium">{p.next?.text ?? 'Follow the route'}</p></div>
        </div>
        {p.then && <p className="mt-3 flex items-center gap-2 border-t border-[#0b1a10]/15 pt-2 text-[13px]">Then {(() => { const T = maneuverIcon(p.then); return <T className="size-4" aria-hidden /> })()}{p.then.text}</p>}
      </motion.div>
      {status && <p role="status" className="pointer-events-auto absolute top-[150px] left-3 flex max-w-[calc(100%-6rem)] items-center gap-2 rounded-md bg-bg/92 px-3 py-2 text-[13px] text-moderate shadow-float backdrop-blur lg:top-[160px]"><AlertTriangle className="size-4 shrink-0" aria-hidden />{status}</p>}
      {!p.follow && <button type="button" onClick={p.onFollow} className="pointer-events-auto absolute bottom-[168px] left-1/2 flex h-10 -translate-x-1/2 items-center gap-2 rounded-full bg-bg/94 px-4 text-[13px] shadow-float backdrop-blur hover:bg-raised"><Navigation2 className="size-4 text-accent" aria-hidden />Re-centre</button>}

      <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} className="pointer-events-auto absolute inset-x-0 bottom-0 rounded-t-2xl bg-bg/96 p-4 shadow-float backdrop-blur-md lg:inset-x-auto lg:bottom-3 lg:left-3 lg:w-[440px] lg:rounded-xl">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1"><p className="flex items-baseline gap-2"><span className="figure text-3xl text-accent">{minutes(p.remainingS)}</span><span className="text-dim">{dist(p.remainingM)}</span></p><p className="truncate text-[13px] text-faint">Arrive about {clock(p.remainingS)} at {p.r.shelterName}</p></div>
          <button type="button" onClick={() => p.setVoice(!p.voice)} aria-pressed={p.voice} aria-label={p.voice ? 'Turn voice off' : 'Turn voice on'} className="grid size-11 place-items-center rounded-full bg-raised hover:bg-line">{p.voice ? <Volume2 className="size-5" aria-hidden /> : <VolumeX className="size-5 text-dim" aria-hidden />}</button>
          <button type="button" onClick={() => p.setShowSteps(!p.showSteps)} aria-expanded={p.showSteps} aria-label="All steps" className="grid size-11 place-items-center rounded-full bg-raised hover:bg-line"><ListOrdered className="size-5" aria-hidden /></button>
          <button type="button" onClick={p.onEnd} className="flex h-11 items-center gap-1.5 rounded-full bg-critical/16 px-4 text-[#f7b0ab] hover:bg-critical/25"><X className="size-4" aria-hidden />End</button>
        </div>
        <AnimatePresence>{p.showSteps && (
          <motion.ol initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="mt-3 grid max-h-[32dvh] gap-1 overflow-y-auto border-t border-line pt-3 text-[13px]">
            {p.r.steps.map((s, i) => { const S = maneuverIcon(s); return <li key={i} className={cx('flex items-start gap-2.5 rounded-md px-2 py-1.5', i === p.stepIndex && 'bg-accent/12 text-ink', i < p.stepIndex && 'text-faint')}><S className="mt-0.5 size-4 shrink-0" aria-hidden /><span className="flex-1">{s.text}</span>{s.distanceM > 0 && <span className="num text-faint">{dist(s.distanceM)}</span>}</li> })}
          </motion.ol>
        )}</AnimatePresence>
        <p className="mt-3 flex items-center gap-2 text-xs text-faint"><Footprints className="size-3.5" aria-hidden />{p.r.etaSource}. Turn back if water covers the road.</p>
      </motion.div>
    </motion.div>
  )
}
