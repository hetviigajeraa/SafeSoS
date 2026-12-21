/** Pure navigation helpers shared by the API (instructions) and the app (progress along a route). No I/O. */

export interface NavStep { text: string; type: string; modifier: string | null; name: string; distanceM: number; durationS: number; at: [number, number] }

const DIR = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
export const compass = (bearing: number) => DIR[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]
const onto = (name: string) => (name ? ` onto ${name}` : '')
const along = (name: string) => (name ? ` on ${name}` : '')

/** Plain-language instruction from an OSRM maneuver. Only facts the routing engine gave: type, side, road name. */
export function instruction(m: { type: string; modifier?: string | null; bearing_after?: number; exit?: number }, name: string, destination?: string): string {
  const mod = m.modifier ?? ''
  const turn = mod === 'straight' ? 'Continue straight' : mod === 'uturn' ? 'Make a U-turn' : `Turn ${mod}`
  switch (m.type) {
    case 'depart': return `Head ${compass(m.bearing_after ?? 0)}${along(name)}`
    case 'arrive': return destination ? `Arrive at ${destination}` : 'Arrive at your destination'
    case 'roundabout': case 'rotary': case 'exit roundabout': case 'exit rotary': return m.exit ? `At the roundabout, take exit ${m.exit}${onto(name)}` : `Go through the roundabout${onto(name)}`
    case 'fork': return `Keep ${mod.includes('left') ? 'left' : mod.includes('right') ? 'right' : 'straight'}${onto(name)}`
    case 'merge': return `Merge${onto(name)}`
    case 'on ramp': case 'off ramp': return `Take the ramp${onto(name)}`
    case 'end of road': return `At the end of the road, ${mod.includes('left') ? 'turn left' : mod.includes('right') ? 'turn right' : 'continue'}${onto(name)}`
    case 'new name': case 'continue': return mod && mod !== 'straight' ? `${turn}${along(name)}` : `Continue${along(name)}`
    default: return mod ? `${turn}${onto(name)}` : `Continue${along(name)}`
  }
}

/* ------------------------------------------------------------------ geometry */
const R = 6_371_000, rad = (d: number) => (d * Math.PI) / 180
export function metres(a: [number, number], b: [number, number]) {      // [lng, lat]
  const dLat = rad(b[1] - a[1]), dLng = rad(b[0] - a[0])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
/** Closest point on a polyline: how far off it you are, and how far along it that point is. */
export function snap(line: number[][], p: [number, number]) {
  const k = Math.cos(rad(p[1])), toXY = (c: number[]) => [rad(c[0]) * k * R, rad(c[1]) * R], P = toXY(p)
  let best = { offM: Infinity, alongM: 0, seg: 0 }, run = 0
  for (let i = 0; i < line.length - 1; i++) {
    const A = toXY(line[i]), B = toXY(line[i + 1]), dx = B[0] - A[0], dy = B[1] - A[1], len2 = dx * dx + dy * dy
    const t = len2 ? Math.max(0, Math.min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / len2)) : 0
    const off = Math.hypot(P[0] - (A[0] + t * dx), P[1] - (A[1] + t * dy)), segLen = Math.sqrt(len2)
    if (off < best.offM) best = { offM: off, alongM: run + t * segLen, seg: i }
    run += segLen
  }
  return { ...best, totalM: run }
}

export interface Progress { offRouteM: number; remainingM: number; stepIndex: number; toNextM: number; arrived: boolean }
/** Where the person is on the route: next step, distance to it, metres left, and whether they left the route. */
export function progress(line: number[][], steps: NavStep[], at: [number, number]): Progress {
  const s = snap(line, at)
  // Each step's start, measured along the line.
  const starts = steps.map((st) => snap(line, st.at).alongM)
  let stepIndex = steps.length - 1
  for (let i = 0; i < starts.length; i++) if (starts[i] > s.alongM + 5) { stepIndex = i; break }
  const toNextM = Math.max(0, (starts[stepIndex] ?? s.totalM) - s.alongM)
  const remainingM = Math.max(0, s.totalM - s.alongM)
  return { offRouteM: s.offM, remainingM, stepIndex, toNextM, arrived: remainingM < 25 && s.offM < 40 }
}
