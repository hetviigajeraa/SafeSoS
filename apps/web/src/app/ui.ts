import type { Lang, LatLng } from '@safesos/shared'
import { create } from 'zustand'

export const LAYERS = ['surface', 'incidents', 'hazards', 'clusters', 'shelters', 'responders', 'places', 'zones'] as const
export type Layer = (typeof LAYERS)[number]
interface Ui { crisis: boolean; layers: Record<Layer, boolean>; lang: Lang }
const saved = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
export const useUi = create<Ui>(() => ({ crisis: false, lang: (saved('safesos.lang') as Lang) || 'en', layers: { surface: true, incidents: true, hazards: true, clusters: true, shelters: true, responders: true, places: true, zones: false } }))
export const toggleLayer = (l: Layer) => useUi.setState((s) => ({ layers: { ...s.layers, [l]: !s.layers[l] } }))
export const setLang = (lang: Lang) => { localStorage.setItem('safesos.lang', lang); document.documentElement.lang = lang; useUi.setState({ lang }) }
export const setCrisis = (crisis: boolean) => { document.documentElement.classList.toggle('crisis', crisis); useUi.setState({ crisis }) }

/** Citizen mode. "auto" follows verified conditions only; the other two are the person's own override. */
export type ModeChoice = 'auto' | 'everyday' | 'crisis'
export const useMode = create<{ choice: ModeChoice }>(() => ({ choice: (saved('safesos.mode') as ModeChoice) || 'auto' }))
export const setMode = (choice: ModeChoice) => { try { localStorage.setItem('safesos.mode', choice) } catch { /* private mode */ } useMode.setState({ choice }) }

/* --------------------------------------------------------------- location */
export type GeoState = 'idle' | 'asking' | 'ok' | 'denied' | 'unavailable'
interface Geo { state: GeoState; at: (LatLng & { accuracyM: number | null }) | null; source: 'device' | 'chosen' | null; when: string | null }
const last = (): Geo | null => { try { return JSON.parse(sessionStorage.getItem('safesos.geo') ?? 'null') } catch { return null } }
export const useGeo = create<Geo>(() => last() ?? { state: 'idle', at: null, source: null, when: null })
const keep = (g: Geo) => { sessionStorage.setItem('safesos.geo', JSON.stringify(g)); useGeo.setState(g) }     // this tab only, gone when it closes
export const choosePlace = (p: LatLng) => keep({ state: 'ok', at: { ...p, accuracyM: null }, source: 'chosen', when: new Date().toISOString() })
/** Called from a button, or when the SOS form opens, so the browser prompt always has a visible cause. */
export function locate(): Promise<Geo> {
  if (!('geolocation' in navigator)) { useGeo.setState({ state: 'unavailable' }); return Promise.resolve(useGeo.getState()) }
  useGeo.setState({ state: 'asking' })
  return new Promise((done) => navigator.geolocation.getCurrentPosition(
    (p) => { keep({ state: 'ok', at: { lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6), accuracyM: Math.round(p.coords.accuracy) }, source: 'device', when: new Date().toISOString() }); done(useGeo.getState()) },
    (e) => { useGeo.setState({ state: e.code === 1 ? 'denied' : 'unavailable' }); done(useGeo.getState()) },
    { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 }))
}
