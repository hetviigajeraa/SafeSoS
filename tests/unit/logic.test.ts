import { describe, expect, it } from 'vitest'
import { SosInput, TRANSITIONS } from '@safesos/shared'
import { clusterPriority, csvRecords, moreUrgent, normaliseRainfall, relate, routeConfidence, ruleTriage, scoreRisk, scoreRoute, type RiskInputs } from '../../apps/api/src/domain/index.ts'
import { parse } from '../../apps/api/src/utils/http.ts'

const t = (description: string, o = {}) => ruleTriage({ category: 'other', description, peopleCount: 1, medicalNeed: false, ...o })

describe('severity classification', () => {
  it.each([['He is unconscious and not breathing', 'P1'], ['water is chest deep and we are inside', 'P1'], ['water still rising in the lane', 'P1'], ['we are stuck on the first floor', 'P2'], ['my grandmother cannot climb stairs', 'P2'], ['पानी बढ़ रहा है', 'P1'], ['आम्ही अडकलो आहोत', 'P2'], ['a branch fell on the pavement', 'P4']])('%s is %s', (d, p) => { expect(t(d).priority).toBe(p) })
  it('ignores negated signals', () => { expect(t('no one is trapped, just water on the road').priority).toBe('P4') })
  it('still counts "not breathing"', () => { expect(t('she is not breathing').priority).toBe('P1') })
  it('raises priority for medical need and groups', () => { expect(t('help', { medicalNeed: true }).priority).toBe('P2'); expect(t('help', { peopleCount: 12 }).priority).toBe('P2') })
  it('always gives a reason', () => { expect(t('').reason.length).toBeGreaterThan(10) })
  it('never lowers the rule floor', () => { expect(moreUrgent('P1', 'P4')).toBe('P1'); expect(moreUrgent('P3', 'P2')).toBe('P2') })
})

describe('duplicate detection and grouping', () => {
  const base = { category: 'flood' as const, location: { lat: 19.06, lng: 72.847 }, createdAt: '2026-01-01T10:00:00Z', description: 'Water entering ground floor homes near the lane' }
  it('finds a repeat report', () => { expect(relate(base, { ...base, createdAt: '2026-01-01T10:05:00Z', description: 'water entering ground floor homes near lane' }).duplicate).toBe(true) })
  it('groups nearby reports without calling them duplicates', () => { const r = relate(base, { ...base, location: { lat: 19.0615, lng: 72.8475 }, description: 'Shops are flooded' }); expect(r.related).toBe(true); expect(r.duplicate).toBe(false) })
  it('separates distant, old and unrelated reports', () => {
    expect(relate(base, { ...base, location: { lat: 19.09, lng: 72.847 } }).related).toBe(false)
    expect(relate(base, { ...base, createdAt: '2026-01-01T14:00:00Z' }).related).toBe(false)
    expect(relate(base, { ...base, category: 'medical' }).related).toBe(false)
  })
  it('takes the most urgent member and raises large groups', () => { expect(clusterPriority([{ priority: 'P3' }, { priority: 'P1' }])).toBe('P1'); expect(clusterPriority(Array(5).fill({ priority: 'P3' }))).toBe('P2') })
})

describe('route scoring', () => {
  const r = { distanceM: 1000, exposedM: 0, maxSeverity: 0, shelterAvailable: 100, roadVerified: true }
  it('prefers a longer clear route to a short exposed one', () => { expect(scoreRoute({ ...r, distanceM: 2500 })).toBeLessThan(scoreRoute({ ...r, exposedM: 200, maxSeverity: 3 })) })
  it('prefers the shorter of two clear routes', () => { expect(scoreRoute(r)).toBeLessThan(scoreRoute({ ...r, distanceM: 1200 })) })
  it('penalises unverified roads and never reports certainty', () => { expect(scoreRoute({ ...r, roadVerified: false })).toBeGreaterThan(scoreRoute(r)); expect(routeConfidence(r, true)).toBeLessThan(0.9); expect(routeConfidence({ ...r, roadVerified: false }, false)).toBeLessThan(0.4) })
})

describe('risk scoring', () => {
  const i: RiskInputs = { hazardOverlap: 0, hazardSeverity: 0, hazardSource: 'x', rainMmH: 0, rainSource: 'x', monthRainMm: 0, monthRainSource: 'x', elevationM: 30, elevationSource: 'x', shelterDistanceM: 0, roadLinks: 6, connectivityOk: true, openIncidents: 0 }
  it('stays between 0 and 100', () => { expect(scoreRisk(i).score).toBe(0); expect(scoreRisk({ ...i, hazardOverlap: 1, hazardSeverity: 4, rainMmH: 200, monthRainMm: 5000, elevationM: -5, shelterDistanceM: 9999, roadLinks: 0, connectivityOk: false, openIncidents: 99 }).score).toBe(100) })
  it('rises with each driver', () => { const a = scoreRisk(i).score; for (const o of [{ hazardOverlap: 0.6, hazardSeverity: 3 }, { rainMmH: 50 }, { elevationM: 2 }]) expect(scoreRisk({ ...i, ...o }).score).toBeGreaterThan(a) })
  it('drops confidence and rescales weights when inputs are missing', () => { const m = scoreRisk({ ...i, rainMmH: null, elevationM: null }); expect(m.confidence).toBeLessThan(scoreRisk(i).confidence); expect(m.factors.reduce((n, f) => n + f.weight, 0)).toBeCloseTo(1, 1) })
})

describe('rainfall normalisation', () => {
  it('reads wide tables, keeps NA missing and counts rejects', () => {
    const { rows, rejected } = normaliseRainfall(csvRecords('\uFEFFSUBDIVISION,YEAR,JAN,FEB,ANNUAL\r\n"Test, Region",2001,1.5,NA,900\r\nTest,abcd,1,1,1\r\nTest,2002,-4,3,\r\n'), 2026)
    expect(rows).toEqual([{ region: 'Test, Region', year: 2001, month: 0, rainfall_mm: 900 }, { region: 'Test, Region', year: 2001, month: 1, rainfall_mm: 1.5 }, { region: 'Test', year: 2002, month: 2, rainfall_mm: 3 }])
    expect(rejected).toBe(2)
  })
  it('accepts lower-case API field names', () => { expect(normaliseRainfall([{ subdivision: 'A', year: '2000', jan: '2' }]).rows).toHaveLength(1) })
})

describe('input validation', () => {
  const ok = { idempotencyKey: crypto.randomUUID(), category: 'flood', location: { lat: 19, lng: 72 } }
  it('accepts a minimal SOS', () => { expect(parse(SosInput, ok).peopleCount).toBe(1) })
  it.each([[{ location: { lat: 95, lng: 1 } }], [{ category: 'ufo' }], [{ idempotencyKey: '1' }], [{ description: 'x'.repeat(1001) }], [{ peopleCount: 0 }]])('rejects %j', (bad) => { expect(() => parse(SosInput, { ...ok, ...bad })).toThrow('The submitted information is invalid') })
  it('has no way back from resolved', () => { expect(TRANSITIONS.resolved).toEqual([]) })
})

describe('urgent words without any AI', () => {
  it.each([
    ['She fell and does not answer me', 'P1'], ['He is unresponsive', 'P1'], ['bleeding from the head', 'P1'], ['वह जवाब नहीं दे रही है', 'P1'],
    ['तीन बच्चे छत पर फँसे हैं', 'P2'], ['हम फंसे हुए हैं', 'P2'], ['विजेची तार तुटून पडली आहे', 'P2'], ['power line down near the school', 'P2'], ['People are waiting on the roof', 'P2'],
    ['Small pothole on the lane', 'P4'], ['The shop is not answering the phone about bread prices, nobody is stuck', 'P4'],
  ])('%s is at least %s', (text, p) => expect(t(text).priority).toBe(p))
})
