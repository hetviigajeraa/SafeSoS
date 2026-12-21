import { randomBytes } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { recoverInterrupted } from '../../apps/api/src/agents/orchestrator.ts'
import { hashPassword } from '../../apps/api/src/middleware/auth.ts'
import { harness, type Harness } from './harness.ts'

let h: Harness, admin: string, adminId: string, authority: string, citizen: string, teamId: string
const people = async () => (await h.call('get', '/admin/people', admin)).body as { people: { id: string; email: string; roles: string[]; responder: { id: string; name: string } | null }[]; crew: { id: string; name: string }[]; teams: { id: string; kind: string }[] }
const access = (id: string, body: object) => h.call('patch', `/admin/people/${id}`, admin, body)
beforeAll(async () => {
  h = await harness(); [authority, citizen] = [await h.as('AUTHORITY'), await h.as('CITIZEN')]
  const password = randomBytes(12).toString('hex')
  await h.db.query(`update auth.users set encrypted_password=$1 where email='admin@safesos.test'`, [await hashPassword(password)])
  const { body } = await h.call('post', '/auth/local/login', undefined, { email: 'admin@safesos.test', password })
  admin = body.token; adminId = body.user.id
  teamId = (await people()).teams.find((t) => t.kind === 'medical')!.id
}, 60_000)

describe('people and access', () => {
  it('only an administrator can see or change access', async () => {
    for (const t of [citizen, authority]) { expect((await h.call('get', '/admin/people', t)).status).toBe(403); expect((await h.call('patch', `/admin/people/${adminId}`, t, { authority: true, jurisdiction: 'Mumbai', responder: null })).status).toBe(403) }
  })
  it('a new person becomes a responder, goes on duty and is dispatched', async () => {
    const p = await h.signUp('medic@example.test')
    expect((await h.call('get', '/responders/me', p.token)).status).toBe(403)
    expect((await access(p.user.id, { authority: false, responder: { name: 'Test Medic', role: 'Paramedic', teamId } })).status).toBe(200)
    const mine = (await h.call('get', '/responders/me', p.token)).body.responder
    expect(mine).toMatchObject({ name: 'Test Medic', team: 'Bravo Medical', availability: 'off_duty', isSimulated: false })
    await h.call('patch', `/responders/${mine.id}/availability`, p.token, { availability: 'available' })
    await h.call('patch', `/responders/${mine.id}/location`, p.token, { lat: 19.0601, lng: 72.8478 })
    const sos = (await h.call('post', '/incidents', citizen, h.sos({ category: 'medical', description: 'Man has collapsed and is not breathing', medicalNeed: true }))).body.id; await h.idle()
    const ask = (await h.call('get', '/approvals', authority)).body.items.find((a: any) => a.subjectId === sos)
    expect(ask.recommendation.responderName).toBe('Test Medic')
    expect((await h.call('post', `/approvals/${ask.id}/approve`, authority, { note: 'Closest medic', responderId: mine.id })).status).toBe(200)
    expect((await h.call('get', '/responders/me', p.token)).body.incidents.map((i: any) => i.id)).toEqual([sos])
    expect((await h.call('get', `/incidents/${sos}`, citizen)).body.incident.responderName).toBe('Test Medic')       // the reporter sees who is coming
    const [leak] = await h.db.asUser((await h.signUp('stranger@example.test')).user.id, (q) => q.query('select public.incident_responder_name($1) n', [sos]))
    expect(leak.n).toBeNull()
    const busy = await access(p.user.id, { authority: false, responder: null })          // cannot be removed in the middle of a call
    expect(busy.status).toBe(409)
    expect((await h.call('get', '/responders/me', p.token)).status).toBe(200)
  })
  it('authority access starts and stops at once', async () => {
    const p = await h.signUp('officer@example.test')
    expect((await access(p.user.id, { authority: true, responder: null })).status).toBe(422)             // an officer needs an area
    expect((await access(p.user.id, { authority: true, jurisdiction: 'Pune', responder: null })).status).toBe(200)
    expect((await h.call('get', '/approvals', p.token)).status).toBe(200)
    expect((await access(p.user.id, { authority: false, responder: null })).status).toBe(200)
    expect((await h.call('get', '/approvals', p.token)).status).toBe(403)
    const [log] = await h.db.query(`select count(*)::int n from audit_logs where action='access.changed' and entity_id=$1`, [p.user.id])
    expect(log.n).toBe(2)
  })
  it('unlinking a real responder takes them off duty, and a taken record is refused', async () => {
    const a = await h.signUp('one@example.test'), b = await h.signUp('two@example.test')
    await access(a.user.id, { authority: false, responder: { name: 'Shared Record', role: 'Rescuer', teamId } })
    const rec = (await h.call('get', '/responders/me', a.token)).body.responder
    await h.call('patch', `/responders/${rec.id}/availability`, a.token, { availability: 'available' })
    expect((await access(b.user.id, { authority: false, responder: { id: rec.id } })).status).toBe(409)
    expect((await access(a.user.id, { authority: false, responder: null })).status).toBe(200)
    expect((await h.call('get', '/responders', authority)).body.items.find((r: any) => r.id === rec.id).availability).toBe('off_duty')
    expect((await access(b.user.id, { authority: false, responder: { id: rec.id } })).status).toBe(200)
    expect((await people()).people.find((p) => p.email === 'two@example.test')!.responder!.id).toBe(rec.id)
  })
  it('an administrator cannot change their own access or grant the admin role', async () => {
    expect((await access(adminId, { authority: false, responder: null })).status).toBe(409)
    const p = await h.signUp('climber@example.test')
    await access(p.user.id, { authority: false, responder: null, admin: true, roles: ['ADMIN'] })
    expect((await h.call('get', '/auth/me', p.token)).body.roles).toEqual(['CITIZEN'])
  })
})

describe('after a restart', () => {
  it('closes runs that were cut off and triages a report that was missed', async () => {
    const id = (await h.call('post', '/incidents', citizen, h.sos({ location: { lat: 19.07, lng: 72.86 } }))).body.id; await h.idle()
    await h.db.query(`update incidents set status='submitted', priority=null, created_at=now() - interval '10 minutes' where id=$1`, [id])
    const [run] = await h.db.query(`insert into agent_executions(agent, trigger_event, input, status, created_at) values ('risk','Schedule','{}','running', now() - interval '10 minutes') returning id`)
    const [fresh] = await h.db.query(`insert into agent_executions(agent, trigger_event, input, status) values ('risk','Schedule','{}','running') returning id`)
    expect(await recoverInterrupted(h.s)).toEqual({ closed: 1, retriaged: 1 }); await h.idle()
    expect((await h.db.query('select status from agent_executions where id=$1', [run.id]))[0].status).toBe('failed')
    expect((await h.db.query('select status from agent_executions where id=$1', [fresh.id]))[0].status).toBe('running')
    expect((await h.db.query('select status, priority from incidents where id=$1', [id]))[0]).toMatchObject({ status: 'triaged', priority: expect.stringMatching(/^P[12]$/) })
  })
})
