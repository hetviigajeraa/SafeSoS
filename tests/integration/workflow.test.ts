import { beforeAll, describe, expect, it } from 'vitest'
import { harness, type Harness } from './harness.ts'

let h: Harness, citizen: string, authority: string, responder: string
beforeAll(async () => { h = await harness(); [citizen, authority, responder] = [await h.as('CITIZEN'), await h.as('AUTHORITY'), await h.as('RESPONDER')] }, 60_000)

describe('SOS to response', () => {
  let id: string, approval: any
  it('stores the SOS once, even when sent twice', async () => {
    const body = h.sos()
    const a = await h.call('post', '/incidents', citizen, body), b = await h.call('post', '/incidents', citizen, body)
    expect([a.status, b.status]).toEqual([201, 200]); expect(b.body.id).toBe(a.body.id); expect(b.body.created).toBe(false)
    id = a.body.id; await h.idle()
  })
  it('is triaged with a reason and a rule floor', async () => {
    const { body } = await h.call('get', `/incidents/${id}`, authority)
    expect(body.incident).toMatchObject({ priority: 'P1', status: 'triaged', priorityConfirmed: false, area: 'Bandra East' })
    expect(body.classification.reason).toMatch(/water still rising/i)
    expect(body.routes.length).toBeGreaterThan(0)
  })
  it('asks for approval instead of assigning by itself', async () => {
    approval = (await h.call('get', '/approvals?status=pending', authority)).body.items.find((a: any) => a.subjectId === id)
    expect(approval.recommendation.team).toBe('Alpha Boat Unit')
    expect((await h.db.query('select 1 from responder_assignments')).length).toBe(0)
  })
  it('records the triage run with its tool trace and links the approval it opened', async () => {
    const [run] = await h.db.query(`select id, status, tools, approval_ids from agent_executions where agent='triage' and correlation_id=$1 order by created_at desc limit 1`, [id])
    expect(run.status).toBe('requires_approval')
    expect(run.tools.map((t: any) => t.tool)).toEqual(expect.arrayContaining(['retrieve_incident', 'apply_safety_rules', 'search_nearby_incidents', 'retrieve_responder_availability', 'request_approval']))
    expect(run.tools.every((t: any) => t.ok)).toBe(true)
    expect(run.approval_ids).toContain(approval.id)
    expect((await h.call('get', '/approvals?status=pending', authority)).body.items.find((a: any) => a.id === approval.id).executionId).toBe(run.id)
  })
  it('can be flagged for further review without deciding, by staff only', async () => {
    expect((await h.call('post', `/approvals/${approval.id}/review`, citizen, { note: 'please check' })).status).toBe(403)
    expect((await h.call('post', `/approvals/${approval.id}/review`, authority, { note: 'Check the caller first' })).status).toBe(200)
    const a = (await h.call('get', '/approvals?status=pending', authority)).body.items.find((x: any) => x.id === approval.id)
    expect(a).toMatchObject({ status: 'pending', reviewNote: 'Check the caller first' }); expect(a.reviewRequestedAt).toBeTruthy()
    expect((await h.db.query(`select 1 from audit_logs where action='approval.review_requested' and entity_id=$1`, [approval.id])).length).toBe(1)
  })
  it('needs a written reason to decide', async () => { expect((await h.call('post', `/approvals/${approval.id}/approve`, authority, {})).status).toBe(422) })
  it('assigns after approval and tells the citizen', async () => {
    const [who] = await h.db.query(`select id from responders where name='Demo Responder A1'`)
    expect((await h.call('post', `/approvals/${approval.id}/approve`, authority, { note: 'Confirmed by phone', responderId: who.id })).status).toBe(200)
    expect((await h.call('get', `/incidents/${id}`, citizen)).body.incident.status).toBe('assigned')
    expect((await h.call('get', '/notifications', citizen)).body.items.map((n: any) => n.title)).toContain('A responder has been assigned')
    const [hist] = await h.db.query(`select * from approval_history where approval_id=$1 and action='approved'`, [approval.id]); expect(hist.note).toBe('Confirmed by phone')
    expect((await h.call('post', `/approvals/${approval.id}/approve`, authority, { note: 'again please' })).status).toBe(409)
  })
  it('lets only the assigned responder move it forward', async () => {
    expect((await h.call('patch', `/incidents/${id}/status`, citizen, { status: 'resolved' })).status).toBe(403)
    expect((await h.call('patch', `/incidents/${id}/status`, responder, { status: 'en_route' })).status).toBe(200)
    expect((await h.call('patch', `/incidents/${id}/status`, responder, { status: 'on_site' })).status).toBe(200)
    expect((await h.call('patch', `/incidents/${id}/status`, responder, { status: 'en_route' })).status).toBe(409)
    expect((await h.call('patch', `/incidents/${id}/status`, responder, { status: 'resolved' })).status).toBe(200)
    expect((await h.db.query(`select availability from responders where name='Demo Responder A1'`))[0].availability).toBe('available')
  })
  it('stores a photo only when the bytes are an image', async () => {
    const send = (b: Buffer) => h.api.post(`/api/v1/incidents/${id}/evidence`).set('Authorization', `Bearer ${citizen}`).set('Content-Type', 'image/png').send(b)
    expect((await send(Buffer.from('<script>alert(1)</script>'))).status).toBe(415)
    const ok = await send(Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(20)])); expect(ok.status).toBe(201)
    expect((await h.call('get', `/incidents/${id}/evidence/${ok.body.data.id}`, authority)).headers['content-type']).toBe('image/png')
  })
})

describe('offline sync, profile and evacuation', () => {
  it('records a synced report and ignores the repeat', async () => {
    const body = h.sos({ queuedOffline: true, createdOnDeviceAt: new Date(Date.now() - 90_000).toISOString(), location: { lat: 19.075, lng: 72.832 }, description: 'Lane flooded' })
    await h.call('post', '/incidents', citizen, body); await h.call('post', '/incidents', citizen, body); await h.idle()
    expect((await h.db.query('select result from offline_sync_records order by synced_at')).map((r) => r.result).sort()).toEqual(['created', 'duplicate_ignored'])
  })
  it('saves a profile', async () => {
    expect((await h.call('post', '/auth/profile', citizen, { fullName: 'Demo Citizen', phone: '', language: 'hi', householdSize: 4, homeLocation: { lat: 19.0603, lng: 72.8476 }, contacts: [{ name: 'Asha', phone: '+91 90000 00000' }] })).status).toBe(200)
    expect((await h.call('get', '/auth/me', citizen)).body.profile).toMatchObject({ language: 'hi', householdSize: 4, contacts: [{ name: 'Asha' }] })
  })
  it('ranks shelters by distance with PostGIS', async () => {
    const d = (await h.call('get', '/shelters?lat=19.0601&lng=72.8478&radiusM=5000', citizen)).body.items.map((x: any) => x.distanceM)
    expect(d.length).toBeGreaterThan(2); expect(d).toEqual([...d].sort((a, b) => a - b))
  })
})

describe('simulation', () => {
  it('runs the whole scenario', async () => {
    expect((await h.call('post', '/simulation/events', authority, { type: 'add_report' })).status).toBe(409)
    expect((await h.call('post', '/simulation/start', authority)).status).toBe(200); await h.idle()
    const risk = (await h.call('get', '/risk/overview', citizen)).body
    expect(risk.hazards[0].isSimulated).toBe(true)
    expect(risk.zones.find((z: any) => z.name === 'Bandra East').assessment.score).toBeGreaterThan(risk.zones.find((z: any) => z.name === 'Mahim').assessment.score)
    expect((await h.call('post', '/simulation/events', authority, { type: 'add_reports' })).status).toBe(200); await h.idle()
    const [c] = (await h.call('get', '/incidents/clusters', authority)).body.items
    expect(c).toMatchObject({ status: 'unverified', reportCount: 5, isSimulated: true }); expect(c.evidence.length).toBeGreaterThan(1)
    expect((await h.call('get', '/risk/overview', citizen)).body.hazards).toHaveLength(1)   // reports never become hazards by themselves
  }, 30_000)
  it('sends an advisory only after approval, in the reader\'s language', async () => {
    const drafts = () => h.call('get', '/advisories', citizen).then((r) => r.body.items.length)
    expect(await drafts()).toBe(0)
    const a = (await h.call('get', '/approvals?status=pending', authority)).body.items.find((x: any) => x.kind === 'public_advisory')
    await h.call('post', `/approvals/${a.id}/approve`, authority, { note: 'Text checked' }); await h.idle()
    expect(await drafts()).toBe(1)
    const n = (await h.call('get', '/notifications', citizen)).body.items.find((x: any) => x.type === 'emergency_warning')
    expect(n.isSimulated).toBe(true); expect(n.body).toMatch(/112/); expect(n.title).toMatch(/सुरक्षा/)
  })
  it('reset removes simulated records and keeps real ones', async () => {
    const real = (await h.db.query('select count(*)::int n from incidents where not is_simulated'))[0].n
    expect((await h.call('post', '/simulation/reset', authority)).status).toBe(200)
    expect((await h.db.query('select count(*) filter (where is_simulated)::int sim, count(*) filter (where not is_simulated)::int kept from incidents'))[0]).toEqual({ sim: 0, kept: real })
  })
  it('computes analytics from rows', async () => {
    const { status, body } = await h.call('get', '/analytics', authority)
    expect(status).toBe(200); expect(body.totals.total).toBe((await h.db.query('select count(*)::int n from incidents'))[0].n); expect(body.hours).toHaveLength(12); expect(body.pulse).toHaveLength(48)
  })
})

describe('dataset import', () => {
  const key = '8e0bd482-4aba-4d99-9cb9-ff124f6f1c2f'
  it('explains the missing key and imports a CSV', async () => {
    expect((await h.call('post', '/datasets/import', authority, { resourceKey: key })).body.error.code).toBe('KEY_REQUIRED')
    const csv = 'SUBDIVISION,YEAR,JAN,FEB,ANNUAL\nTest region,2001,1,NA,20\n'     // synthetic rows, only to test the importer
    expect((await h.call('post', '/datasets/import', authority, { resourceKey: key, csv })).body).toMatchObject({ rowsRead: 1, rowsWritten: 2 })
    expect((await h.call('post', '/datasets/import', authority, { resourceKey: key, csv: 'a,b\n1,2' })).status).toBe(422)
    const d = (await h.call('get', '/datasets', authority)).body.items.find((x: any) => x.resourceKey === key); expect(d).toMatchObject({ recordCount: 2, kind: 'historical' })
  })
})
