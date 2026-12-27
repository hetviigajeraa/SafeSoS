import type { Integration, ProfileInput, ShelterPatch } from '@safesos/shared'
import type { z } from 'zod'
import { env, mode } from '../config/env.ts'
import { SACHET_INDEX } from '../data-sources/sachet.ts'
import { actorOf, isStaff, type User } from '../middleware/auth.ts'
import * as geo from '../repositories/intelligence.ts'
import { setClusterStatus } from '../repositories/incidents.ts'
import { HttpError, forbidden, notFound } from '../utils/http.ts'
import { moveResponder } from './approvals.ts'
import { audit, liveSimulation, point, type Services } from './context.ts'

export const CENTER = { lat: 19.0596, lng: 72.8395 }

export async function saveProfile(s: Services, userId: string, i: z.output<typeof ProfileInput>) {
  await s.db.tx(async (q) => {
    await q.query('update profiles set full_name=$2, phone=$3, language=$4, updated_at=now() where id=$1', [userId, i.fullName, i.phone, i.language])
    await q.query(`update citizen_profiles set household_size=$2, mobility_needs=$3, home_location = case when $4::float8 is null then null else ${point(4, 5)} end, updated_at=now() where user_id=$1`, [userId, i.householdSize, i.mobilityNeeds, i.homeLocation?.lng ?? null, i.homeLocation?.lat ?? null])
    await q.query('delete from emergency_contacts where user_id=$1', [userId])
    for (const c of i.contacts) await q.query('insert into emergency_contacts(user_id, name, phone, relation) values ($1,$2,$3,$4)', [userId, c.name, c.phone, c.relation])
  })
}

export async function updateShelter(s: Services, user: User, id: string, i: z.output<typeof ShelterPatch>) {
  await s.db.tx(async (q) => {
    const [x] = await q.query<{ capacity: number }>('select capacity from shelters where id=$1 for update', [id])
    if (!x) throw notFound('That shelter')
    if (i.available > x.capacity) throw new HttpError(422, 'VALIDATION_ERROR', 'The submitted information is invalid.', { available: `This shelter holds ${x.capacity} people` })
    await q.query('update shelters set available=$2, status=$3, updated_at=now() where id=$1', [id, i.available, i.status === 'closed' ? 'closed' : i.available === 0 ? 'full' : 'open'])
    await q.query('insert into shelter_capacity(shelter_id, available, recorded_by) values ($1,$2,$3)', [id, i.available, user.id])
    await audit(q, actorOf(user), 'shelter.updated', 'shelter', id, i)
  })
  await s.bus.emit('shelter.updated', { to: 'all' }, { id })
}

export async function reviewCluster(s: Services, user: User, id: string, status: 'verified' | 'dismissed') {
  await s.db.tx(async (q) => {
    if (!(await setClusterStatus(q, id, status, user.id))) throw notFound('That report group')
    // A review here also settles the escalation the triage agent may have opened for the same group.
    await q.query(`update approval_requests set status=$2, decided_by=$3, decided_at=now(), decision_note='Decided from Crowd Intelligence' where kind='critical_escalation' and subject_id=$1 and status='pending'`, [id, status === 'verified' ? 'approved' : 'rejected', user.id])
    await audit(q, actorOf(user), `cluster.${status}`, 'cluster', id)
  })
  await s.bus.emit('cluster.updated', { to: 'staff' }, { id })
  await s.bus.emit('approval.decided', { to: 'staff' }, { subjectId: id })
}

export async function updateResponderLocation(s: Services, user: User, id: string, at: { lat: number; lng: number }) {
  const [x] = await s.db.query<{ user_id: string | null }>('select user_id from responders where id=$1', [id])
  if (!x) throw notFound('That responder')
  if (x.user_id !== user.id && !isStaff(user)) throw forbidden()
  await moveResponder(s, id, at.lat, at.lng)
}
export async function setAvailability(s: Services, user: User, id: string, availability: 'available' | 'off_duty') {
  await s.db.tx(async (q) => {
    const [x] = await q.query<{ user_id: string | null; availability: string; name: string }>('select user_id, availability, name from responders where id=$1 for update', [id])
    if (!x) throw notFound('That responder')
    if (x.user_id !== user.id && !isStaff(user)) throw forbidden()
    if (x.availability === 'assigned') throw new HttpError(409, 'RESPONDER_BUSY', `${x.name} has an active assignment. Finish it first.`)
    await q.query('update responders set availability=$2 where id=$1', [id, availability])
    await audit(q, actorOf(user), 'responder.availability_changed', 'responder', id, { from: x.availability, to: availability })
  })
  await s.bus.emit('responder.updated', { to: 'staff' }, { id })
}

export async function createHazard(s: Services, user: User, i: Parameters<typeof geo.insertHazard>[1]) {
  const { id } = await s.db.tx(async (q) => { const h = await geo.insertHazard(q, i, user.id); await audit(q, actorOf(user), 'hazard.created', 'hazard', h.id, { kind: i.kind, severity: i.severity, source: i.source }); return h })
  await s.bus.emit('hazard.updated', { to: 'all' }, { id })
  s.bus.publish('HazardChanged', { hazardZoneId: id, active: true })
  return { id }
}
export async function endHazard(s: Services, user: User, id: string) {
  await s.db.tx(async (q) => { const h = await geo.clearHazard(q, id, user.id); if (!h) throw notFound('That active hazard'); await audit(q, actorOf(user), 'hazard.cleared', 'hazard', id, { name: h.name }) })
  await s.bus.emit('hazard.updated', { to: 'all' }, { id })
  s.bus.publish('HazardChanged', { hazardZoneId: id, active: false })
}

export async function riskOverview(s: Services, user: User, at: { lat: number; lng: number } | null) {
  const weather = await s.weather.now(at ? { lat: Math.round(at.lat * 10) / 10, lng: Math.round(at.lng * 10) / 10 } : CENTER).catch(() => null), sim = await liveSimulation(s.db)
  return s.db.asUser(user.id, async (q) => {
    const zones = await geo.listZones(q), scores = zones.flatMap((z) => (z.assessment ? [z.assessment.score] : []))
    return {
      score: scores.length ? Math.max(...scores) : null, zones, hazards: await geo.listHazards(q), here: at ? await geo.riskAt(q, at) : null, weather,
      simulatedRainMmH: sim ? await geo.simulatedRain(q) : null, simulation: sim && { status: sim.status, connectivityOk: sim.connectivity_ok, startedAt: sim.started_at },
    }
  })
}

/** What is really connected right now. "live" needs a recorded success, not just a setting. */
export async function integrations(s: Services, user: User): Promise<Integration[]> {
  const { feeds, lastAi } = await s.db.asUser(user.id, async (q) => ({ feeds: await geo.sourceStatuses(q), lastAi: (await q.query<{ at: string; engine: string }>(`select created_at at, engine from agent_executions where engine like '%${s.ai?.label ?? 'none'}%' order by created_at desc limit 1`))[0] }))
  const feed = (key: string, name: string, detail: string): Integration => {
    const f = feeds.find((x) => x.key === key), failing = f?.lastErrorAt && (!f.lastOkAt || f.lastErrorAt > f.lastOkAt)
    return { key, name, state: failing ? 'error' : f?.lastOkAt ? 'live' : 'configured', detail: failing ? `Last attempt failed: ${f!.lastError}` : detail, lastOkAt: f?.lastOkAt ?? null }
  }
  const aiDown = lastAi?.engine.includes('unavailable')
  return [
    mode === 'supabase' ? { key: 'db', name: 'Supabase PostgreSQL, Auth and Realtime', state: 'live', detail: 'Connected.', lastOkAt: new Date().toISOString() }
      : { key: 'db', name: 'Embedded PostgreSQL + PostGIS', state: 'live', detail: 'Development database with the same migrations and row level security. Add the Supabase settings to switch.', lastOkAt: new Date().toISOString() },
    s.ai ? { key: 'ai', name: `${s.ai.label} (${env.GEMINI_MODEL})`, state: !lastAi ? 'configured' : aiDown ? 'error' : 'live', detail: !lastAi ? 'Key is set. No agent has called it yet.' : aiDown ? 'The last call failed. Agents used rules and templates.' : 'Used by the triage and advisory agents.', lastOkAt: aiDown ? null : lastAi?.at ?? null }
      : { key: 'ai', name: 'Gemini', state: 'needs_setup', detail: 'GEMINI_API_KEY is not set. Triage runs on rules and advisories on reviewed templates.', lastOkAt: null },
    feed('sachet', 'NDMA SACHET warnings', `Official alerts in the Common Alerting Protocol, from ${new URL(SACHET_INDEX).host}.`),
    feed('open-meteo', 'Open-Meteo weather', 'Current model conditions for the place each person chooses, to the nearest 10 km. Not a rain gauge.'),
    { key: 'routing', name: 'OSRM road routing', state: 'configured', detail: `Called when someone plans a route, using ${new URL(env.ROUTING_API_URL).host}.`, lastOkAt: null },
    s.dataGovKey ? { key: 'datagov', name: 'data.gov.in API', state: 'configured', detail: 'Key is set. Run an import from Data Sources.', lastOkAt: null } : { key: 'datagov', name: 'data.gov.in API', state: 'needs_setup', detail: 'DATA_GOV_API_KEY is not set. CSV files from data.gov.in can still be uploaded.', lastOkAt: null },
    s.signer ? { key: 'broadcast', name: 'Emergency broadcasts (in the app)', state: 'configured', detail: 'Signed alerts reach signed-in devices when SafeSOS is open and online. A device keeps them for offline reading.', lastOkAt: null }
      : { key: 'broadcast', name: 'Emergency broadcasts (in the app)', state: 'needs_setup', detail: 'BROADCAST_SIGNING_KEY is not set, so official alerts cannot be sent.', lastOkAt: null },
    { key: 'mesh', name: 'Bluetooth mesh and cell broadcast', state: 'off', detail: 'Not connected. The mesh page is a simulation; a web app cannot relay over Bluetooth.', lastOkAt: null },
    { key: 'push', name: 'Push and SMS delivery', state: 'off', detail: 'Not built. Notices are stored and shown in the app only.', lastOkAt: null },
  ]
}
