export interface RouteFacts {
  distanceM: number; exposedM: number; maxSeverity: number; shelterAvailable: number; roadVerified: boolean
  /** Open citizen reports within 80 m of the line. Unverified, so they weigh less than a hazard zone. */
  reportsNear?: number
  /** Reports that may block the way (road blocked, collapse, landslide) within 40 m. */
  blockedNear?: number
  /** Walking network (true) or a road network with walking time estimated (false). */
  walkingNetwork?: boolean
}
/** Lower is better. Hazard exposure costs far more than distance, so a longer clear route wins. */
export function scoreRoute(r: RouteFacts) {
  return +(r.distanceM + r.exposedM * (4 + 4 * r.maxSeverity) + (r.exposedM > 0 ? 600 : 0) + (r.shelterAvailable < 20 ? 500 : 0) + (r.roadVerified ? 0 : 1500)
    + (r.reportsNear ?? 0) * 250 + (r.blockedNear ?? 0) * 2500).toFixed(1)
}
export function routeConfidence(r: RouteFacts, hazardsVerified: boolean) {
  return +Math.max(0.15, 0.75 - (r.exposedM > 0 ? 0.25 : 0) - (r.roadVerified ? 0 : 0.35) - (hazardsVerified ? 0 : 0.1)
    - ((r.reportsNear ?? 0) > 0 ? 0.05 : 0) - ((r.blockedNear ?? 0) > 0 ? 0.2 : 0) - (r.walkingNetwork === false ? 0.05 : 0)).toFixed(2)
}
