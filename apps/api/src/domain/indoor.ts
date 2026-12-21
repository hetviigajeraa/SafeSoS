import type { Lang } from '@safesos/shared'
import type { BuildingInput, IndoorExit, IndoorPlan } from '@safesos/shared/vision'
import { VISION_LINES } from '../agents/vision-guidance.ts'

type B = BuildingInput & { id: string; isSimulated: boolean; verifiedAt: string | null }

/**
 * Indoor options come only from the verified building record. Camera observations never add an exit, never mark one
 * as usable, and never say where one leads. A person's own "blocked" report moves an exit down and is labelled.
 */
export function indoorPlan(b: B | null, o: { floor: string | null; blockedExitIds: string[]; mobilityNeed: boolean; smokeOrFireSeen: boolean; waterSeen: boolean; stairsBlocked?: boolean; lang: Lang }): IndoorPlan {
  const L = (k: keyof typeof VISION_LINES) => VISION_LINES[k][o.lang]
  if (!b) return { building: null, floor: o.floor, exits: [], stairs: [], assemblyPoints: [], excluded: [], guidance: [L('noPlan'), ...(o.stairsBlocked ? [L('stairs')] : []), ...(o.smokeOrFireSeen ? [L('smoke')] : []), ...(o.waterSeen ? [L('water')] : []), ...(o.mobilityNeed ? [L('mobility')] : [])] }
  const blocked = new Set(o.blockedExitIds)
  const excluded: IndoorPlan['excluded'] = []
  const exits: IndoorExit[] = []
  // The person said the stairs are blocked: emergency stairs and other floors are doubtful, not removed.
  const needsStairs = (e: { kind: string; floor: string }) => !!o.stairsBlocked && (e.kind === 'emergency_stair' || (o.floor !== null && e.floor !== o.floor))
  for (const e of b.exits) {
    if (e.status === 'restricted') { excluded.push({ name: e.name, reason: 'Restricted in the building record' }); continue }
    const reportedBlocked = blocked.has(e.id)
    const caution = reportedBlocked ? 'You reported this blocked. No one else has checked it.'
      : e.status === 'obstructed' ? `Registered as obstructed${e.note ? `: ${e.note}` : ''}.`
      : e.status === 'unknown' ? 'Its current condition is not recorded.'
      : needsStairs(e) ? 'You said the stairs are blocked. This exit may need them.'
      : o.mobilityNeed && !e.accessible ? 'Not recorded as step-free.' : null
    exits.push({ id: e.id, name: e.name, floor: e.floor, kind: e.kind, leadsTo: e.leadsTo, accessible: e.accessible, status: e.status, caution, reportedBlocked, sameFloor: o.floor !== null && e.floor === o.floor })
  }
  const kindRank = { primary: 0, emergency_stair: 1, fire_door: 2, secondary: 3 } as const
  const usable = (e: IndoorExit) => e.status === 'open' && !e.reportedBlocked
  exits.sort((a, b2) => +usable(b2) - +usable(a) || +needsStairs(a) - +needsStairs(b2) || +b2.sameFloor - +a.sameFloor || +(o.mobilityNeed && b2.accessible) - +(o.mobilityNeed && a.accessible) || kindRank[a.kind] - kindRank[b2.kind])
  for (const r of b.restrictedAreas) if (!o.floor || r.floor === o.floor) excluded.push({ name: r.name, reason: r.reason || 'Restricted area' })
  const floor = b.floors.find((f) => f.id === o.floor)
  const stairs = (floor?.stairs ?? b.floors.flatMap((f) => f.stairs)).map((s) => ({ id: s.id, name: s.name, accessible: s.accessible }))
  const guidance = [L('checkFirst')]
  if (!exits.some(usable)) guidance.push(L('allBlocked'))
  if (o.stairsBlocked) guidance.push(L('stairs'))
  if (o.smokeOrFireSeen) guidance.push(L('smoke'))
  if (o.waterSeen) guidance.push(L('water'))
  // A step-free exit on another floor does not help someone who cannot use the stairs.
  if (o.mobilityNeed && !exits.some((e) => usable(e) && e.accessible && (o.floor === null || e.sameFloor))) guidance.push(L('mobility'))
  return {
    building: { id: b.id, name: b.name, verification: b.verification, isSimulated: b.isSimulated, verifiedAt: b.verifiedAt },
    floor: o.floor, exits, stairs, assemblyPoints: b.assemblyPoints.map((a) => ({ id: a.id, name: a.name, note: a.note ?? null })), excluded, guidance,
  }
}
