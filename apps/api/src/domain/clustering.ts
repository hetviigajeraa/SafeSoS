import type { Category, LatLng, Priority } from '@safesos/shared'
import { moreUrgent } from './triage.ts'

export function haversineM(a: LatLng, b: LatLng) {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2
  return 12742000 * Math.asin(Math.sqrt(h))
}
export interface ReportLike { category: Category; location: LatLng; createdAt: string | Date; description: string }
const WATER = new Set<Category>(['flood', 'trapped', 'road_blocked', 'electrical'])
const words = (t: string) => new Set(t.toLowerCase().match(/[\p{L}\p{M}\d]{3,}/gu) ?? [])
export function textSimilarity(a: string, b: string) {
  const x = words(a), y = words(b)
  if (!x.size || !y.size) return 0
  let n = 0
  for (const w of x) if (y.has(w)) n++
  return n / (x.size + y.size - n)
}
export const CLUSTER_RADIUS_M = 450, CLUSTER_WINDOW_MIN = 180
export function relate(a: ReportLike, b: ReportLike) {
  const distanceM = haversineM(a.location, b.location)
  const minutes = Math.abs(+new Date(a.createdAt) - +new Date(b.createdAt)) / 60000
  const sameKind = a.category === b.category ? 1 : WATER.has(a.category) && WATER.has(b.category) ? 0.7 : 0
  const near = Math.max(0, 1 - distanceM / CLUSTER_RADIUS_M), recent = Math.max(0, 1 - minutes / CLUSTER_WINDOW_MIN)
  const score = near && recent && sameKind ? 0.45 * near + 0.35 * sameKind + 0.2 * recent : 0
  const duplicate = a.category === b.category && distanceM < 60 && minutes < 30 && textSimilarity(a.description, b.description) >= 0.5
  return { score, related: score >= 0.4, duplicate, distanceM, minutes }
}
/** Severity recommendation for a group. Many unverified reports raise attention, not certainty. */
export function clusterPriority(members: { priority: Priority | null }[]): Priority {
  const worst = members.reduce<Priority>((p, m) => (m.priority ? moreUrgent(p, m.priority) : p), 'P4')
  return members.length >= 5 ? moreUrgent(worst, 'P2') : worst
}
export const clusterConfidence = (n: number, avgScore: number) => Math.min(0.9, +(0.3 + 0.08 * n + 0.3 * avgScore).toFixed(2))
