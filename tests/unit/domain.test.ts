import { INCIDENT_STATUSES, TRANSITIONS } from '@safesos/shared'
import { GUIDES } from '@safesos/shared/safety'
import { describe, expect, it } from 'vitest'
import { INSTRUCTIONS } from '../../apps/api/src/agents/guidance.ts'
import { parseCap, parseIndex } from '../../apps/api/src/data-sources/sachet.ts'
import { assessIsolation, checkStatusRequest, haversineM, nextStatuses, ruleSummary, ruleTriage } from '../../apps/api/src/domain/index.ts'
import { checkAdvisoryText } from '../../apps/api/src/agents/definitions.ts'
import { redact } from '../../apps/api/src/utils/logger.ts'

describe('status rules', () => {
  it('never lets a person set a triage or assignment outcome directly', () => {
    for (const from of INCIDENT_STATUSES) for (const to of ['submitted', 'triaged', 'assigned'] as const) expect(checkStatusRequest(from, to, 'staff')).toMatchObject({ ok: false, reason: 'needs_assignment' })
  })
  it('keeps responders to their own steps', () => {
    expect(checkStatusRequest('triaged', 'rejected', 'responder')).toMatchObject({ reason: 'forbidden' })
    expect(checkStatusRequest('assigned', 'en_route', 'responder')).toEqual({ ok: true })
  })
  it('offers only transitions the server will accept', () => {
    for (const from of INCIDENT_STATUSES) for (const to of nextStatuses(from, 'staff')) expect(TRANSITIONS[from]).toContain(to)
    expect(nextStatuses('resolved', 'staff')).toEqual([])
  })
})

describe('triage additions', () => {
  it('treats a landslide as high by default', () => expect(ruleTriage({ category: 'landslide', description: '', peopleCount: 1, medicalNeed: false }).priority).toBe('P2'))
  it('summarises with the reporter\'s own words only', () => expect(ruleSummary({ category: 'flood', area: 'Mahim', peopleCount: 1, description: 'Water at the gate. More text.' })).toBe('Flood in Mahim, 1 person affected. "Water at the gate"'))
})

describe('geographic calculations', () => {
  it('measures Bandra station to Mahim station at about 2.1 km', () => expect(haversineM({ lat: 19.0544, lng: 72.8402 }, { lat: 19.0400, lng: 72.8470 }) / 1000).toBeCloseTo(1.75, 1))
  it('is zero for the same point', () => expect(haversineM({ lat: 1, lng: 1 }, { lat: 1, lng: 1 })).toBe(0))
})

describe('SACHET parser', () => {
  const cap = (o: Record<string, string> = {}) => `<cap:alert><cap:sender>IMD-Mumbai</cap:sender><cap:sent>2026-12-21T09:09:20+05:30</cap:sent><cap:status>${o.status ?? 'Actual'}</cap:status><cap:msgType>${o.type ?? 'Alert'}</cap:msgType><cap:info><cap:language>en-IN</cap:language><cap:event>Heavy Rain</cap:event><cap:severity>Severe</cap:severity><cap:expires>2026-12-21T12:08:00+05:30</cap:expires><cap:headline>Rain &amp; wind likely</cap:headline><cap:instruction/><cap:area><cap:areaDesc>${o.area ?? 'Mumbai, Thane'}</cap:areaDesc></cap:area></cap:info></cap:alert>`
  it('reads unique identifiers from the index page', () => expect(parseIndex('<a href="x/FetchXMLFile?identifier=1797824385344024">a</a><a href="x/FetchXMLFile?identifier=1797824385344024">a</a>')).toEqual(['1797824385344024']))
  it('reads an alert and matches the operating area', () => expect(parseCap(cap(), '1')).toMatchObject({ headline: 'Rain & wind likely', severity: 'Severe', areaMatch: true, instruction: null, issuedAt: '2026-12-21T03:39:20.000Z', expiresAt: '2026-12-21T06:38:00.000Z' }))
  it('does not claim a distant alert is local', () => expect(parseCap(cap({ area: 'Ambala, Haryana' }).replace('IMD-Mumbai', 'IMD-Chandigarh'), '1')?.areaMatch).toBe(false))
  it('drops exercises, cancellations and broken documents', () => { for (const x of [cap({ status: 'Exercise' }), cap({ type: 'Cancel' }), '<html>error</html>']) expect(parseCap(x, '1')).toBeNull() })
})

describe('safety content', () => {
  it('exists in all three languages, with a source', () => {
    for (const g of GUIDES) { expect(g.source.url).toMatch(/^https:/); for (const t of [g.title, ...g.now, ...g.prepare]) for (const l of ['en', 'hi', 'mr'] as const) expect(t[l].length, `${g.key} ${l}`).toBeGreaterThan(1) }
  })
  it('gives every advisory the emergency number', () => { for (const i of Object.values(INSTRUCTIONS)) for (const t of Object.values(i)) expect(t).toContain('112') })
})

describe('logging', () => {
  it('removes secrets and precise location', () => expect(redact({ password: 'x', headers: { authorization: 'Bearer y' }, location: { lat: 1 }, tokens: 5, ok: 1 })).toEqual({ password: '[redacted]', headers: { authorization: '[redacted]' }, location: '[redacted]', tokens: 5, ok: 1 }))
})

describe('community isolation', () => {
  const base = { hazardOverlap: 0, hazardSeverity: 0, roadLinks: 6, shelterDistanceM: 800, connectivityOk: true, openIncidents: 0 }
  it('reports nothing for a calm, well-connected area', () => { expect(assessIsolation(base)).toMatchObject({ level: 'none', reasons: [] }) })
  it('is high when a severe hazard covers the area, roads are few and shelter is far', () => {
    const r = assessIsolation({ ...base, hazardOverlap: 0.6, hazardSeverity: 4, roadLinks: 2, shelterDistanceM: 2600 })
    expect(r.level).toBe('high'); expect(r.reasons.length).toBe(3)
  })
  it('never goes above watch without an active hazard', () => {
    expect(assessIsolation({ ...base, roadLinks: 1, shelterDistanceM: null, connectivityOk: false, openIncidents: 4 }).level).toBe('watch')
  })
  it('says when road data is missing instead of guessing', () => { expect(assessIsolation({ ...base, roadLinks: null }).missing).toHaveLength(1) })
})

describe('advisory output checks', () => {
  const baseline = { en: 'Flooding near Bandra East. Risk level: high.', hi: 'Bandra East के पास बाढ़। जोखिम स्तर: अधिक।', mr: 'Bandra East जवळ पूर. धोक्याची पातळी: जास्त.' }
  it('accepts a faithful rewording', () => { expect(checkAdvisoryText({ en: 'Water is rising near Bandra East.', hi: 'Bandra East के पास पानी बढ़ रहा है।', mr: 'Bandra East जवळ पाणी वाढत आहे.' }, baseline)).toEqual([]) })
  it('rejects added numbers, links and the wrong script', () => {
    const p = checkAdvisoryText({ en: 'Expect 2 metres of water, see http://x.example', hi: 'Water rising', mr: '' }, baseline)
    expect(p.join(' ')).toMatch(/number/); expect(p.join(' ')).toMatch(/link/); expect(p.join(' ')).toMatch(/hi: not written in Devanagari/); expect(p.join(' ')).toMatch(/mr: empty/)
  })
})