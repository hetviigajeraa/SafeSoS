import { beforeAll, describe, expect, it } from 'vitest'
import type { CapAlert } from '../../apps/api/src/data-sources/sachet.ts'
import { ingestAlerts, ingestWeather, JOBS, runJob } from '../../apps/api/src/workers/index.ts'
import { harness, type Harness } from './harness.ts'

let h: Harness, citizen: string, authority: string, responder: string
beforeAll(async () => { h = await harness(); [citizen, authority, responder] = [await h.as('CITIZEN'), await h.as('AUTHORITY'), await h.as('RESPONDER')] }, 60_000)
const submit = async (o = {}) => { const r = await h.call('post', '/incidents', citizen, h.sos(o)); await h.idle(); return r.body.id as string }

describe('a real SOS during a simulation', () => {
  it('stays real and survives a reset, while practice reports are removed', async () => {
    expect((await h.call('post', '/incidents', citizen, h.sos({ practice: true }))).body.error.code).toBe('NO_SIMULATION')
    await h.call('post', '/simulation/start', authority); await h.idle()
    const real = await submit(), practice = await submit({ practice: true, location: { lat: 19.0412, lng: 72.8430 } })
    expect((await h.call('get', `/incidents/${real}`, authority)).body.incident.isSimulated).toBe(false)
    expect((await h.call('get', `/incidents/${practice}`, authority)).body.incident.isSimulated).toBe(true)
    await h.call('post', '/simulation/reset', authority)
    expect((await h.call('get', `/incidents/${real}`, authority)).status).toBe(200)
    expect((await h.call('get', `/incidents/${practice}`, authority)).status).toBe(404)
    expect((await h.db.query('select 1 from risk_assessments where is_simulated')).length).toBe(0)
  }, 30_000)
})

describe('verification and priority', () => {
  let id: string
  beforeAll(async () => { id = await submit({ location: { lat: 19.085, lng: 72.83 }, category: 'fire', description: 'Smoke from a shop' }) })
  it('cannot be set through the status endpoint', async () => {
    await h.call('patch', `/incidents/${id}/status`, authority, { status: 'acknowledged', verification: 'verified' })
    expect((await h.call('get', `/incidents/${id}`, authority)).body.incident.verification).toBe('unverified')
  })
  it('needs a written reason, is attributed and is audited', async () => {
    expect((await h.call('patch', `/incidents/${id}/verification`, authority, { verification: 'verified' })).status).toBe(422)
    expect((await h.call('patch', `/incidents/${id}/verification`, authority, { verification: 'verified', note: 'Seen on camera' })).status).toBe(200)
    expect((await h.call('patch', `/incidents/${id}/verification`, authority, { verification: 'verified', note: 'Seen on camera' })).status).toBe(409)
    expect((await h.db.query('select verified_by from incidents where id=$1', [id]))[0].verified_by).toBeTruthy()
    expect((await h.call('get', '/audit?entity=incident', authority)).body.items.map((a: any) => a.action)).toContain('incident.verification_changed')
  })
  it('records who changed a priority and why, and refuses citizens', async () => {
    expect((await h.call('patch', `/incidents/${id}/priority`, citizen, { priority: 'P1', reason: 'please hurry' })).status).toBe(403)
    expect((await h.call('patch', `/incidents/${id}/priority`, authority, { priority: 'P4', reason: 'Already under control' })).status).toBe(200)
    const { body } = await h.call('get', `/incidents/${id}`, authority)
    expect(body.incident).toMatchObject({ priority: 'P4', priorityConfirmed: true })
    expect(body.priorityHistory[0]).toMatchObject({ from: 'P2', to: 'P4', reason: 'Already under control' })
  })
  it('locks the priority of a closed incident', async () => {
    await h.call('patch', `/incidents/${id}/status`, authority, { status: 'resolved' })
    expect((await h.call('patch', `/incidents/${id}/priority`, authority, { priority: 'P1', reason: 'Too late now' })).body.error.code).toBe('INCIDENT_CLOSED')
  })
  it('filters, sorts and pages on the server', async () => {
    const { body } = await h.call('get', '/incidents?verification=verified&simulated=false&sort=priority&order=asc&pageSize=1', authority)
    expect(body).toMatchObject({ total: 1, page: 1, pageSize: 1 }); expect(body.items[0].id).toBe(id)
  })
})

describe('hazards declared by an authority', () => {
  it('are real, trigger risk and an advisory draft, and can be cleared', async () => {
    const { status, body } = await h.call('post', '/hazards', authority, { kind: 'landslide', name: 'Slope failure near the hill road', severity: 3, center: { lat: 19.0585, lng: 72.8302 }, radiusM: 400, source: 'Ward control room call' })
    expect(status).toBe(201); await h.idle()
    const risk = (await h.call('get', '/risk/overview', citizen)).body
    expect(risk.hazards.find((x: any) => x.id === body.id)).toMatchObject({ kind: 'landslide', verification: 'verified', isSimulated: false })
    const draft = (await h.call('get', '/approvals?status=pending', authority)).body.items.find((a: any) => a.kind === 'public_advisory')
    expect(draft.title).toMatch(/landslide/); expect(draft.recommendation.content.en).toMatch(/uphill/); expect(draft.isSimulated).toBe(false)
    expect((await h.call('post', `/hazards/${body.id}/clear`, authority)).status).toBe(200); await h.idle()
    expect((await h.call('get', '/risk/overview', citizen)).body.hazards).toHaveLength(0)
  }, 30_000)
})

describe('responders and shelters', () => {
  it('blocks an assigned responder from going off duty', async () => {
    const id = await submit({ location: { lat: 19.031, lng: 72.84 } })
    const { body } = await h.call('get', '/responders/me', responder)
    await h.call('post', '/responders/assign', authority, { incidentId: id, responderId: body.responder.id })
    expect((await h.call('patch', `/responders/${body.responder.id}/availability`, responder, { availability: 'off_duty' })).body.error.code).toBe('RESPONDER_BUSY')
    expect((await h.call('get', '/responders/deployments', authority)).body.items[0]).toMatchObject({ incidentId: id, status: 'confirmed' })
  })
  it('refuses more free places than a shelter holds and keeps history', async () => {
    const [x] = (await h.call('get', '/shelters', authority)).body.items
    expect((await h.call('patch', `/shelters/${x.id}`, authority, { available: x.capacity + 1 })).body.error.details[0].field).toBe('available')
    await h.call('patch', `/shelters/${x.id}`, authority, { available: 0 })
    const { body } = await h.call('get', `/shelters/${x.id}`, citizen)
    expect(body.shelter.status).toBe('full'); expect(body.history[0].available).toBe(0)
  })
})

describe('agents page data', () => {
  it('describes all seven agents from real runs', async () => {
    const { body } = await h.call('get', '/agents', authority)
    expect(body.items.map((a: any) => a.name)).toEqual(['escape', 'triage', 'risk', 'offline', 'advisory', 'vision', 'voice'])
    const triage = body.items.find((a: any) => a.name === 'triage'); expect(triage.runs).toBeGreaterThan(0); expect(triage.latest.engine).toBe('rules')
    const run = (await h.call('get', `/agents/executions/${triage.latest.id}`, authority)).body
    expect(run.input.incidentId).toBeTruthy(); expect(run.output.ruleFloor).toMatch(/P\d/)
  })
})

describe('background jobs', () => {
  const alert = (id: string, areaMatch: boolean): CapAlert => ({ externalId: id, headline: `Alert ${id}`, language: 'en', event: 'Rain', severity: 'Severe', urgency: null, certainty: null, sender: 'IMD', area: null, instruction: null, issuedAt: new Date().toISOString(), expiresAt: null, areaMatch, link: 'https://sachet.ndma.gov.in/x' })
  it('stores each official alert once and lists local ones first', async () => {
    h.s.alerts = { list: async () => ['1', '2'], detail: async (id) => alert(id, id === '2') }
    expect(await ingestAlerts(h.s)).toBe(2); expect(await ingestAlerts(h.s)).toBe(0)
    expect((await h.call('get', '/alerts/official', citizen)).body.items.map((a: any) => a.headline)).toEqual(['Alert 2', 'Alert 1'])
    expect((await h.call('get', '/alerts/official?area=true', citizen)).body.items).toHaveLength(1)
  })
  it('stores a weather reading with its own time', async () => {
    const at = '2026-12-21T04:00:00.000Z'
    h.s.weather = { ...h.s.weather, now: async () => ({ observedAt: at, temperatureC: 28, humidityPct: 60, rainMmH: 0, windKmh: 5, source: 'test' }) }
    expect(await ingestWeather(h.s)).toBe(1); expect(await ingestWeather(h.s)).toBe(0)
  })
  it('reports a failing source instead of hiding it', async () => {
    h.s.alerts = { list: async () => { throw new Error('SACHET answered 503') }, detail: async () => null }
    await runJob(h.s, JOBS.find((j) => j.key === 'sachet')!)
    const list = (await h.call('get', '/system/integrations', authority)).body.items
    expect(list.find((i: any) => i.key === 'sachet')).toMatchObject({ state: 'error', detail: expect.stringContaining('503') })
    expect(list.find((i: any) => i.key === 'ai').state).toBe('needs_setup')
  })
})
