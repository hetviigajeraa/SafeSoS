import type { LatLng } from '@safesos/shared'

import { instruction, type NavStep } from '@safesos/shared/navigation'

export type RouteMode = 'foot' | 'road_estimate'
export interface RawRoute { distanceM: number; durationS: number; coordinates: number[][]; steps?: NavStep[]; provider?: string; mode?: RouteMode; etaSource?: string }
export interface Routing { name: string; routes(points: LatLng[], alternatives: boolean): Promise<RawRoute[]> }
export interface WeatherNow { observedAt: string; temperatureC: number; humidityPct: number; rainMmH: number; windKmh: number; source: string }
export interface Weather { now(p: LatLng): Promise<WeatherNow>; dailyRain(p: LatLng, from: string, to: string): Promise<{ date: string; mm: number }[]> }
export interface Elevation { at(points: LatLng[]): Promise<number[]> }

async function json(url: string, ms = 8000): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { accept: 'application/json' } })
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`)
  return r.json()
}

/**
 * OSRM route service. Foot-profile servers return walking routes and walking times from the engine.
 * The public driving demo is a fallback: its roads are real but its times are for cars, so the time is
 * re-estimated at 4.5 km/h and labelled as an estimate.
 */
export function osrm(o: { base: string; profile: 'foot' | 'driving'; name: string }): Routing {
  const cache = new Map<string, { at: number; v: RawRoute[] }>()
  const foot = o.profile === 'foot'
  return {
    name: o.name,
    async routes(points, alternatives) {
      const key = points.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';')
      const id = `${key}|${alternatives}`
      const hit = cache.get(id)
      if (hit && Date.now() - hit.at < 300_000) return hit.v
      const j = await json(`${o.base}/route/v1/${o.profile}/${key}?alternatives=${alternatives ? 3 : false}&overview=full&geometries=geojson&steps=true`, 10_000)
      if (j.code !== 'Ok') throw new Error(`Routing failed: ${j.code}`)
      const v: RawRoute[] = j.routes.map((r: any) => ({
        distanceM: r.distance, durationS: foot ? r.duration : r.distance / 1.25, coordinates: r.geometry.coordinates, provider: o.name, mode: foot ? 'foot' : 'road_estimate',
        etaSource: foot ? 'Walking time from the routing engine' : 'Estimated at 4.5 km/h walking pace',
        steps: r.legs.flatMap((l: any) => l.steps).map((s: any): NavStep => ({ text: instruction(s.maneuver, s.name ?? ''), type: s.maneuver.type, modifier: s.maneuver.modifier ?? null, name: s.name ?? '', distanceM: s.distance, durationS: foot ? s.duration : s.distance / 1.25, at: s.maneuver.location })),
      }))
      if (cache.size > 500) cache.clear()
      cache.set(id, { at: Date.now(), v })
      return v
    },
  }
}
/** Tries each service in order and uses the first that answers. */
export function firstOf(...list: Routing[]): Routing {
  return {
    name: list.map((r) => r.name).join(', then '),
    async routes(points, alternatives) {
      let last: unknown
      for (const r of list) { try { const v = await r.routes(points, alternatives); if (v.length) return v } catch (e) { last = e } }
      throw last ?? new Error('No route found')
    },
  }
}
export function openMeteo(): Weather {
  const cache = new Map<string, { at: number; v: WeatherNow }>()
  return {
    async now(p) {
      const key = `${p.lat.toFixed(2)},${p.lng.toFixed(2)}`
      const cached = cache.get(key)
      if (cached && Date.now() - cached.at < 600_000) return cached.v
      const j = await json(`https://api.open-meteo.com/v1/forecast?latitude=${p.lat}&longitude=${p.lng}&current=temperature_2m,relative_humidity_2m,rain,wind_speed_10m`)
      const c = j.current
      const v = { observedAt: `${c.time}:00Z`, temperatureC: c.temperature_2m, humidityPct: c.relative_humidity_2m, rainMmH: (c.rain * 3600) / c.interval, windKmh: c.wind_speed_10m, source: 'Open-Meteo' }
      if (cache.size > 500) cache.clear()
      cache.set(key, { at: Date.now(), v })
      return v
    },
    async dailyRain(p, from, to) {
      const j = await json(`https://archive-api.open-meteo.com/v1/archive?latitude=${p.lat}&longitude=${p.lng}&start_date=${from}&end_date=${to}&daily=precipitation_sum&timezone=Asia%2FKolkata`, 30_000)
      return j.daily.time.map((date: string, i: number) => ({ date, mm: j.daily.precipitation_sum[i] })).filter((d: any) => d.mm !== null)
    },
  }
}
export const openMeteoElevation = (): Elevation => ({
  at: async (pts) => (await json(`https://api.open-meteo.com/v1/elevation?latitude=${pts.map((p) => p.lat).join(',')}&longitude=${pts.map((p) => p.lng).join(',')}`)).elevation,
})
