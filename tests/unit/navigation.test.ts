import { compass, instruction, progress, snap, type NavStep } from '@safesos/shared/navigation'
import { describe, expect, it } from 'vitest'
import { routeConfidence, scoreRoute } from '../../apps/api/src/domain/index.ts'

describe('turn instructions', () => {
  it('only states what the routing engine gave', () => {
    expect(instruction({ type: 'depart', bearing_after: 2 }, 'Road No 7')).toBe('Head north on Road No 7')
    expect(instruction({ type: 'turn', modifier: 'left' }, 'S V Road')).toBe('Turn left onto S V Road')
    expect(instruction({ type: 'turn', modifier: 'right' }, '')).toBe('Turn right')
    expect(instruction({ type: 'end of road', modifier: 'right' }, 'Kherwadi Road')).toBe('At the end of the road, turn right onto Kherwadi Road')
    expect(instruction({ type: 'roundabout', modifier: 'right', exit: 2 }, 'Linking Road')).toBe('At the roundabout, take exit 2 onto Linking Road')
    expect(instruction({ type: 'arrive' }, '', 'Demo Shelter Khar')).toBe('Arrive at Demo Shelter Khar')
    expect(compass(270)).toBe('west')
  })
})

describe('progress along a route', () => {
  // About 1.1 km due north, then 1.1 km due east.
  const line = [[72.84, 19.06], [72.84, 19.07], [72.8505, 19.07]]
  const steps: NavStep[] = [
    { text: 'Head north', type: 'depart', modifier: null, name: '', distanceM: 1110, durationS: 800, at: [72.84, 19.06] },
    { text: 'Turn right', type: 'turn', modifier: 'right', name: '', distanceM: 1100, durationS: 800, at: [72.84, 19.07] },
    { text: 'Arrive', type: 'arrive', modifier: null, name: '', distanceM: 0, durationS: 0, at: [72.8505, 19.07] },
  ]
  it('finds the next turn and the distance to it', () => {
    const p = progress(line, steps, [72.84, 19.065])
    expect(p.stepIndex).toBe(1)
    expect(p.toNextM).toBeGreaterThan(500); expect(p.toNextM).toBeLessThan(600)
    expect(p.offRouteM).toBeLessThan(1)
    expect(p.arrived).toBe(false)
  })
  it('measures how far someone has left the route', () => {
    expect(progress(line, steps, [72.843, 19.065]).offRouteM).toBeGreaterThan(300)
  })
  it('knows when the destination is reached', () => {
    expect(progress(line, steps, [72.8505, 19.07]).arrived).toBe(true)
    expect(snap(line, [72.8505, 19.07]).totalM).toBeGreaterThan(2000)
  })
})

describe('route ranking with citizen reports', () => {
  const base = { distanceM: 2000, exposedM: 0, maxSeverity: 0, shelterAvailable: 100, roadVerified: true }
  it('ranks a route with a blocked-road report below a longer clear one', () => {
    expect(scoreRoute({ ...base, blockedNear: 1 })).toBeGreaterThan(scoreRoute({ ...base, distanceM: 3500 }))
  })
  it('lowers confidence for reports and for vehicle-road estimates, never above 0.75', () => {
    expect(routeConfidence({ ...base, reportsNear: 2 }, true)).toBeLessThan(routeConfidence(base, true))
    expect(routeConfidence({ ...base, walkingNetwork: false }, true)).toBeLessThan(routeConfidence(base, true))
    expect(routeConfidence(base, true)).toBeLessThanOrEqual(0.75)
  })
})
