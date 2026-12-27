import { useQuery } from '@tanstack/react-query'

/** Real places from OpenStreetMap (© contributors, ODbL). A saved copy in /places, one file per square degree. Not a live feed. */
export type PlaceKind = 'hospital' | 'police' | 'fire'
export interface Place { id: string; kind: PlaceKind; name: string; lat: number; lng: number }
export interface PlaceIndex { asOf: string; cities: number; totals: Record<PlaceKind, number>; cells: Record<string, { n: number; lat: number; lng: number }> }
export const PLACE_KIND: Record<PlaceKind, string> = { hospital: 'Hospitals', police: 'Police', fire: 'Fire' }
export const PLACE_LOOK: Record<PlaceKind, { color: string; word: string }> = { hospital: { color: '#f2f5f3', word: 'Hospital' }, police: { color: '#8fa6ff', word: 'Police' }, fire: { color: '#ffb066', word: 'Fire station' } }

const json = async <T,>(name: string): Promise<T> => { const r = await fetch(`/places/${name}.json`); if (!r.ok) throw new Error(`Places answered ${r.status}`); return r.json() as Promise<T> }
let index: Promise<PlaceIndex> | null = null
export const placeIndex = () => (index ??= json<PlaceIndex>('index').catch((e) => { index = null; throw e }))
const cells = new Map<string, Promise<Place[]>>()
function cell(key: string) {
  let p = cells.get(key)
  if (!p) { p = json<Place[]>(key).catch((e) => { cells.delete(key); throw e }); cells.set(key, p) }
  return p
}
/** Every saved place in the box. Squares with nothing saved are skipped, not requested. */
export async function placesIn(b: { s: number; w: number; n: number; e: number }) {
  const { cells: have } = await placeIndex(), jobs: Promise<Place[]>[] = []
  for (let y = Math.floor(b.s); y <= Math.floor(b.n); y++) for (let x = Math.floor(b.w); x <= Math.floor(b.e); x++) if (have[`${y}_${x}`]) jobs.push(cell(`${y}_${x}`))
  return (await Promise.all(jobs)).flat().filter((p) => p.lat >= b.s && p.lat <= b.n && p.lng >= b.w && p.lng <= b.e)
}
export const usePlaceIndex = () => useQuery({ queryKey: ['places', 'index'], queryFn: placeIndex, staleTime: Infinity })
