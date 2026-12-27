import { CATEGORY_LABEL, INDIA_CENTER, INDIA_ZOOM, MUMBAI_CENTER, PRIORITY_LABEL, STATUS_LABEL, type Cluster, type HazardZone, type Incident, type LatLng, type Responder, type RiskZone, type RouteOption, type Shelter } from '@safesos/shared'
import L from 'leaflet'
import { useEffect, useMemo, type ReactNode } from 'react'
import { Circle, MapContainer, Marker, Polygon, Polyline, Tooltip, useMap, useMapEvents } from 'react-leaflet'
import { cx, km, PRIORITY_COLOR, riskColor } from '../../lib/format.ts'
import { PLACE_LOOK, type PlaceKind } from '../../features/shelters/places.ts'
import { Basemap } from './Basemap.tsx'
import { PlacesLayer } from './PlacesLayer.tsx'
import { categoryGlyph, svg, teamGlyph, type Glyph } from './glyphs.ts'
import { RiskSurface } from './RiskSurface.tsx'

export type MapKind = 'incident' | 'shelter' | 'responder' | 'cluster' | 'hazard' | 'zone'
export interface Selected { kind: MapKind; id: string }
const icons = new Map<string, L.DivIcon>()
/** `label` and `text` are built from fixed labels and server-side names. escape() keeps them inert as HTML. */
const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
function icon(o: { glyph: Glyph; color: string; size: number; label: string; square?: boolean; live?: boolean; on?: boolean; text?: string }) {
  const key = JSON.stringify(o)
  let i = icons.get(key)
  if (!i) {
    if (icons.size > 600) icons.clear()
    i = L.divIcon({ className: '', iconSize: [o.size, o.size], iconAnchor: [o.size / 2, o.size / 2], html: `<div class="mk${o.square ? ' sq' : ''}${o.live ? ' live' : ''}${o.on ? ' on' : ''}" style="--c:${o.color}">${svg(o.glyph)}${o.text ? `<span class="p" aria-hidden="true">${escape(o.text)}</span>` : ''}<span class="sr-only">${escape(o.label)}</span></div>` })
    icons.set(key, i)
  }
  return i
}
const ME = L.divIcon({ className: '', iconSize: [20, 20], html: '<div class="me-dot"><span class="sr-only">Your location</span></div>' })
const ring = (g: { coordinates: number[][][] }) => g.coordinates[0].map(([lng, lat]) => [lat, lng] as [number, number])

/** Confirmed, reported-but-unconfirmed and drill hazards never look the same. */
export const HAZARD_LOOK = (h: { verification: string; isSimulated: boolean }) => h.isSimulated
  ? { stroke: '#e5c66b', fill: '#e65c55', dash: '6 6', label: 'Drill, simulated' }
  : h.verification === 'verified' ? { stroke: '#ff8a80', fill: '#e65c55', dash: undefined, label: 'Confirmed by the authority' }
  : { stroke: '#f0a35e', fill: '#f07848', dash: '3 5', label: 'Reported, not yet confirmed' }
function Focus({ at, zoom }: { at?: LatLng | null; zoom?: number }) {
  const map = useMap(), lat = at?.lat, lng = at?.lng
  useEffect(() => { if (lat !== undefined && lng !== undefined) map.flyTo([lat, lng], Math.max(map.getZoom(), zoom ?? 15), { duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 0.8 }) }, [map, lat, lng, zoom])
  return null
}
function Fit({ points, pad }: { points: [number, number][]; pad?: { tl: [number, number]; br: [number, number] } }) {
  const map = useMap(), key = points.map((p) => p.map((n) => n.toFixed(4)).join()).join(';')
  useEffect(() => { if (points.length > 1) map.fitBounds(L.latLngBounds(points), pad ? { paddingTopLeft: pad.tl, paddingBottomRight: pad.br, maxZoom: 16 } : { padding: [44, 44], maxZoom: 16 }) }, [map, key])      // eslint-disable-line react-hooks/exhaustive-deps
  return null
}
function Watch({ onClick, onMove }: { onClick?: (p: LatLng) => void; onMove?: (b: L.LatLngBounds) => void }) {
  const map = useMapEvents({ click: (e) => onClick?.({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }), moveend: () => onMove?.(map.getBounds()) })
  useEffect(() => {
    onMove?.(map.getBounds())
    const o = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    o.observe(map.getContainer())
    return () => o.disconnect()
  }, [map])                                                                                                                              // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

export interface OpsMapProps {
  label: string; className?: string; center?: [number, number]; zoom?: number; still?: boolean
  incidents?: Incident[]; clusters?: Cluster[]; hazards?: HazardZone[]; zones?: RiskZone[]; shelters?: Shelter[]; responders?: Responder[]; routes?: RouteOption[]; activeRoute?: string | null; onRouteSelect?: (id: string) => void; meAccuracyM?: number | null
  me?: LatLng | null; pin?: LatLng | null; pinRadiusM?: number; surface?: boolean; places?: boolean; waterLevelM?: number; selected?: Selected | null; focus?: LatLng | null; focusZoom?: number; fit?: [number, number][]; fitPad?: { tl: [number, number]; br: [number, number] }
  onSelect?: (s: Selected) => void; onMapClick?: (p: LatLng) => void; onMove?: (b: L.LatLngBounds) => void; onPin?: (p: LatLng) => void; children?: ReactNode
}
export function OpsMap(p: OpsMapProps) {
  const wide = 'center' in p && !p.center           // asked to centre on a person whose place is not known yet: show the country
  const pick = (kind: MapKind, id: string) => ({ click: () => p.onSelect?.({ kind, id }) }), on = (kind: MapKind, id: string) => p.selected?.kind === kind && p.selected.id === id
  // Most urgent on top.
  const incidents = useMemo(() => [...(p.incidents ?? [])].sort((a, b) => (b.priority ?? 'P5').localeCompare(a.priority ?? 'P5')), [p.incidents])
  return (
    <div role="region" aria-label={p.label} className={cx('isolate overflow-hidden', !p.className?.includes('absolute') && 'relative', p.className)}>
      <MapContainer center={p.center ?? (wide ? INDIA_CENTER : MUMBAI_CENTER)} zoom={wide ? INDIA_ZOOM : p.zoom ?? 14} minZoom={4} maxZoom={18} zoomControl={false} className="size-full" scrollWheelZoom={!p.still} dragging={!p.still} doubleClickZoom={!p.still} touchZoom={!p.still} keyboard={!p.still} zoomSnap={0.5}>
        {p.waterLevelM === undefined && <Basemap overlay={!!p.surface} />}
        {(p.surface || p.waterLevelM !== undefined) && <RiskSurface zones={p.zones} hazards={p.hazards} waterLevelM={p.waterLevelM} />}
        <Watch onClick={p.onMapClick} onMove={p.onMove} />
        {p.focus && <Focus at={p.focus} zoom={p.focusZoom} />}
        {p.fit && <Fit points={p.fit} pad={p.fitPad} />}

        {!p.surface && p.zones?.map((z) => <Polygon key={z.id} positions={ring(z.geometry)} eventHandlers={pick('zone', z.id)} pathOptions={{ color: riskColor(z.assessment?.score), weight: on('zone', z.id) ? 2.5 : 1, opacity: 0.8, fillOpacity: on('zone', z.id) ? 0.34 : 0.16 }}><Tooltip className="tip" sticky>{z.name}: {z.assessment ? `${z.assessment.score} of 100, ${z.assessment.category}` : 'not assessed'}</Tooltip></Polygon>)}
        {p.hazards?.map((h) => { const confirmed = h.verification === 'verified', look = HAZARD_LOOK(h); return <Polygon key={h.id} positions={ring(h.geometry)} eventHandlers={pick('hazard', h.id)} pathOptions={{ color: look.stroke, weight: on('hazard', h.id) ? 3 : confirmed ? 2 : 1.6, dashArray: look.dash, opacity: 0.9, fillColor: look.fill, fillOpacity: p.surface ? 0.14 : 0.3 }}><Tooltip className="tip" sticky>{h.name}. Severity {h.severity} of 4. {look.label}.</Tooltip></Polygon> })}
        {p.clusters?.map((c) => <Circle key={c.id} center={[c.location.lat, c.location.lng]} radius={Math.max(90, c.radiusM)} eventHandlers={pick('cluster', c.id)} pathOptions={{ color: PRIORITY_COLOR[c.priority], weight: on('cluster', c.id) ? 3 : 1.5, dashArray: c.status === 'verified' ? undefined : '3 6', fillOpacity: 0.12 }}><Tooltip className="tip" sticky>{c.reportCount} {CATEGORY_LABEL[c.category].toLowerCase()} reports, {c.status}</Tooltip></Circle>)}

        {/* Alternatives first, the chosen route last so it draws on top. A straight line is dashed and never styled as a road. */}
        {[...(p.routes ?? [])].sort((a, b) => +(a.id === p.activeRoute) - +(b.id === p.activeRoute)).map((r) => { const active = !p.activeRoute || p.activeRoute === r.id, line = r.geometry.coordinates.map(([lng, lat]) => [lat, lng] as [number, number]), straight = r.mode === 'straight'; return (
          <span key={r.id}>{active && <Polyline positions={line} interactive={false} pathOptions={{ color: '#0b100d', weight: 11, opacity: 0.6 }} />}
            {!active && p.onRouteSelect && <Polyline positions={line} pathOptions={{ color: '#000', weight: 18, opacity: 0 }} eventHandlers={{ click: (e) => { L.DomEvent.stopPropagation(e); p.onRouteSelect?.(r.id) } }} />}
            <Polyline positions={line} pathOptions={{ color: active ? (straight ? '#e5c66b' : r.exposedM > 0 || r.reports?.some((x) => x.blocking) ? '#f07848' : '#a5e5b1') : '#8f9b93', weight: active ? 6 : 4, opacity: active ? 1 : 0.75, dashArray: straight ? '2 10' : active ? undefined : '1 8', lineCap: 'round', className: active && !straight ? 'route-line' : '' }} eventHandlers={{ add: (e) => { if (active && !straight) (e.target as L.Path).getElement()?.setAttribute('pathLength', '1') }, click: (e) => { if (p.onRouteSelect) { L.DomEvent.stopPropagation(e); p.onRouteSelect(r.id) } } }}><Tooltip className="tip" sticky>{straight ? 'Direction only, not a road route. ' : ''}{r.shelterName}, {km(r.distanceM)}{r.exposedM > 0 ? `, ${km(r.exposedM)} inside a hazard area` : ''}</Tooltip></Polyline></span>
        ) })}

        {p.places && <PlacesLayer />}
        {p.shelters?.map((s) => <Marker key={s.id} position={[s.location.lat, s.location.lng]} icon={icon({ glyph: 'shelter', color: s.status === 'open' ? '#a5e5b1' : '#828e85', size: 26, square: true, on: on('shelter', s.id), label: `${s.name}, ${s.status}, ${s.available} places` })} eventHandlers={pick('shelter', s.id)} zIndexOffset={-200}><Tooltip className="tip" direction="top" offset={[0, -14]}>{s.name}<br />{s.status === 'open' ? `${s.available} of ${s.capacity} places free` : s.status === 'full' ? 'Full' : 'Closed'}</Tooltip></Marker>)}
        {p.responders?.map((r) => r.location && <Marker key={r.id} position={[r.location.lat, r.location.lng]} icon={icon({ glyph: teamGlyph(r.teamKind), color: r.availability === 'available' ? '#6fb6d6' : r.availability === 'assigned' ? '#e5c66b' : '#828e85', size: 24, square: true, on: on('responder', r.id), label: `${r.name}, ${r.availability.replace('_', ' ')}` })} eventHandlers={pick('responder', r.id)} zIndexOffset={-100}><Tooltip className="tip" direction="top" offset={[0, -13]}>{r.name}<br />{r.team ?? r.role}, {r.availability.replace('_', ' ')}</Tooltip></Marker>)}
        {incidents.map((i) => <Marker key={i.id} position={[i.location.lat, i.location.lng]} icon={icon({ glyph: categoryGlyph(i.category), color: i.priority ? PRIORITY_COLOR[i.priority] : '#828e85', size: i.priority === 'P1' ? 30 : 26, live: i.priority === 'P1' && !['resolved', 'rejected'].includes(i.status), on: on('incident', i.id), text: i.priority ?? undefined, label: `${CATEGORY_LABEL[i.category]}, ${i.area}, ${i.priority ? PRIORITY_LABEL[i.priority] : 'not assessed'}` })} eventHandlers={pick('incident', i.id)} zIndexOffset={i.priority === 'P1' ? 400 : 200}>
          <Tooltip className="tip" direction="top" offset={[0, -18]}><b>{CATEGORY_LABEL[i.category]}</b>, {i.area}<br />{STATUS_LABEL[i.status]}{i.isSimulated ? '. Simulated.' : ''}</Tooltip></Marker>)}
        {p.me && p.meAccuracyM && p.meAccuracyM > 15 && <Circle center={[p.me.lat, p.me.lng]} radius={p.meAccuracyM} interactive={false} pathOptions={{ color: '#6fb6d6', weight: 1, opacity: 0.5, fillOpacity: 0.1 }} />}
        {p.me && <Marker position={[p.me.lat, p.me.lng]} icon={ME} interactive={false} zIndexOffset={800} />}
        {p.pin && <Marker position={[p.pin.lat, p.pin.lng]} draggable={!!p.onPin} icon={icon({ glyph: 'other', color: '#e65c55', size: 32, live: true, label: 'Chosen location. Drag to adjust.' })} eventHandlers={{ dragend: (e) => { const m = (e.target as L.Marker).getLatLng(); p.onPin?.({ lat: +m.lat.toFixed(6), lng: +m.lng.toFixed(6) }) } }} />}
        {p.pin && p.pinRadiusM && <Circle center={[p.pin.lat, p.pin.lng]} radius={p.pinRadiusM} pathOptions={{ color: '#f07848', weight: 1.5, dashArray: '5 6', fillOpacity: 0.16 }} />}
        {p.children}
      </MapContainer>
    </div>
  )
}

export const Legend = ({ surface, places }: { surface?: boolean; places?: boolean }) => (
  <div className="grid gap-2 text-xs text-dim">
    {surface && <div><div className="h-2 rounded-full" style={{ background: 'linear-gradient(90deg,#144242,#20704e,#6c983e,#dac84e,#e88434,#d0382c)' }} /><div className="mt-1 flex justify-between"><span>Lower</span><span>Higher</span></div><p className="mt-1 max-w-[30ch] text-faint">Visual estimate from terrain, risk zones and active hazards.</p></div>}
    <ul className="grid gap-1.5">
      {(['P1', 'P2', 'P3', 'P4'] as const).map((k) => <li key={k} className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: PRIORITY_COLOR[k] }} />{k} {PRIORITY_LABEL[k]}</li>)}
      <li className="flex items-center gap-2"><span className="size-2.5 rounded-[3px] bg-accent" />Shelter</li>
      {places && (Object.keys(PLACE_LOOK) as PlaceKind[]).map((k) => <li key={k} className="flex items-center gap-2"><span className="size-2.5 rounded-full" style={{ background: PLACE_LOOK[k].color }} />{PLACE_LOOK[k].word}, real</li>)}
      <li className="flex items-center gap-2"><span className="size-2.5 rounded-[3px] bg-water" />Responder, free</li>
      <li className="flex items-center gap-2"><span className="size-2.5 rounded-[3px] bg-moderate" />Responder, assigned</li>
      <li className="flex items-center gap-2"><span className="w-4 border-t-2 border-[#ff8a80]" />Confirmed hazard</li>
      <li className="flex items-center gap-2"><span className="w-4 border-t-2 border-dashed border-[#f0a35e]" />Reported hazard, unconfirmed</li>
      <li className="flex items-center gap-2"><span className="w-4 border-t-2 border-dashed border-moderate" />Drill hazard, simulated</li>
    </ul>
  </div>
)
