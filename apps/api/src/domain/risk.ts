import type { RiskFactor } from '@safesos/shared'

export interface RiskInputs {
  hazardOverlap: number; hazardSeverity: number; hazardSource: string
  rainMmH: number | null; rainSource: string
  monthRainMm: number | null; monthRainSource: string
  elevationM: number | null; elevationSource: string
  shelterDistanceM: number | null; roadLinks: number | null; connectivityOk: boolean; openIncidents: number
}
const clamp = (v: number) => Math.max(0, Math.min(1, v))
/**
 * Explainable weighted score, 0 to 100. This is a formula, not a trained model.
 * Missing inputs are left out, the other weights are rescaled, and confidence drops.
 */
export function scoreRisk(i: RiskInputs) {
  const all: (RiskFactor | null)[] = [
    { key: 'hazard', label: 'Overlap with active hazards', weight: 0.34, score: clamp(i.hazardOverlap * (0.55 + 0.15 * i.hazardSeverity) * 1.2), value: `${Math.round(i.hazardOverlap * 100)}% of the area`, source: i.hazardSource },
    i.rainMmH === null ? null : { key: 'rain', label: 'Rain intensity now', weight: 0.18, score: clamp(i.rainMmH / 50), value: `${i.rainMmH.toFixed(1)} mm/h`, source: i.rainSource },
    i.elevationM === null ? null : { key: 'elevation', label: 'Low-lying ground', weight: 0.13, score: clamp((25 - i.elevationM) / 25), value: `${Math.round(i.elevationM)} m above sea level`, source: i.elevationSource },
    { key: 'incidents', label: 'Open incident reports', weight: 0.12, score: clamp(i.openIncidents / 6), value: `${i.openIncidents} open`, source: 'SafeSOS reports' },
    i.shelterDistanceM === null ? null : { key: 'shelter', label: 'Distance to an open shelter', weight: 0.09, score: clamp(i.shelterDistanceM / 2500), value: `${(i.shelterDistanceM / 1000).toFixed(1)} km`, source: 'SafeSOS shelter register' },
    i.roadLinks === null ? null : { key: 'access', label: 'Few road links out', weight: 0.07, score: clamp((6 - i.roadLinks) / 5), value: `${i.roadLinks} main links`, source: 'Scenario value' },
    { key: 'connectivity', label: 'Connectivity loss', weight: 0.04, score: i.connectivityOk ? 0 : 1, value: i.connectivityOk ? 'Online' : 'Reported down', source: 'SafeSOS network status' },
    i.monthRainMm === null ? null : { key: 'season', label: 'Usual rain this month', weight: 0.03, score: clamp(i.monthRainMm / 800), value: `${Math.round(i.monthRainMm)} mm average`, source: i.monthRainSource },
  ]
  const factors = all.filter((f): f is RiskFactor => !!f)
  const total = factors.reduce((n, f) => n + f.weight, 0)
  for (const f of factors) { f.weight = +(f.weight / total).toFixed(3); f.score = +f.score.toFixed(3) }
  const score = Math.round(factors.reduce((n, f) => n + f.weight * f.score, 0) * 100)
  const missing = all.length - factors.length
  return { score: Math.min(100, score), factors: factors.sort((a, b) => b.weight * b.score - a.weight * a.score), confidence: +Math.max(0.2, 0.75 - 0.12 * missing).toFixed(2), missing }
}

export type IsolationLevel = 'none' | 'watch' | 'elevated' | 'high'
export interface Isolation { level: IsolationLevel; points: number; reasons: string[]; missing: string[] }
/**
 * Could this area be cut off? A points rule, written out so an operator can check it.
 * Isolation needs a hazard: without one the level never goes above "watch".
 */
export function assessIsolation(i: Pick<RiskInputs, 'hazardOverlap' | 'hazardSeverity' | 'roadLinks' | 'shelterDistanceM' | 'connectivityOk' | 'openIncidents'>): Isolation {
  const reasons: string[] = [], missing: string[] = []
  let points = 0
  if (i.hazardOverlap >= 0.25 && i.hazardSeverity >= 3) { points += 2; reasons.push(`An active hazard covers ${Math.round(i.hazardOverlap * 100)}% of the area at severity ${i.hazardSeverity}.`) }
  else if (i.hazardOverlap > 0) { points += 1; reasons.push(`An active hazard covers ${Math.round(i.hazardOverlap * 100)}% of the area.`) }
  if (i.roadLinks === null) missing.push('Number of road links out is unknown.')
  else if (i.roadLinks <= 2) { points += 2; reasons.push(`Only ${i.roadLinks} main road link${i.roadLinks === 1 ? '' : 's'} out.`) }
  else if (i.roadLinks <= 4) { points += 1; reasons.push(`${i.roadLinks} main road links out.`) }
  if (i.shelterDistanceM === null) { points += 2; reasons.push('No open shelter with space is registered.') }
  else if (i.shelterDistanceM > 2000) { points += 1; reasons.push(`Nearest open shelter is ${(i.shelterDistanceM / 1000).toFixed(1)} km away.`) }
  if (!i.connectivityOk) { points += 1; reasons.push('Connectivity is reported down.') }
  if (i.openIncidents >= 2) { points += 1; reasons.push(`${i.openIncidents} open reports inside the area.`) }
  let level: IsolationLevel = points >= 5 ? 'high' : points >= 3 ? 'elevated' : points >= 1 ? 'watch' : 'none'
  if (i.hazardOverlap === 0 && (level === 'high' || level === 'elevated')) level = 'watch'
  return { level, points, reasons, missing }
}
