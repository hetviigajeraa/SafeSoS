import { VERIFICATION_LABEL, type IncidentStatus, type Priority, type PriorityPatch, type SosInput, type StatusPatch, type VerificationPatch } from '@safesos/shared'
import type { z } from 'zod'
import { checkStatusRequest } from '../domain/index.ts'
import { actorOf, isStaff, type User } from '../middleware/auth.ts'
import { canSeeIncident, countEvidence, insertEvidence, lockIncident } from '../repositories/incidents.ts'
import { forbidden, HttpError, notFound } from '../utils/http.ts'
import { announce, changeStatus } from './approvals.ts'
import { audit, liveSimulation, point, type Services } from './context.ts'

type Sos = z.output<typeof SosInput>
export async function submitSos(s: Services, input: Sos, who: { userId: string | null; source: 'app' | 'offline_sync' | 'simulation'; role: string }) {
  const { lat, lng } = input.location
  if (input.practice && !(await liveSimulation(s.db))) throw new HttpError(409, 'NO_SIMULATION', 'The practice run has ended. If this is a real emergency, send it again as a real report.')
  const simulated = who.source === 'simulation' || input.practice
  const result = await s.db.tx(async (q) => {
    const [row] = await q.query<{ id: string }>(`insert into incidents(reporter_id, idempotency_key, category, description, location, accuracy_m, people_count, medical_need, is_simulated, area, jurisdiction)
      values ($1,$2,$3,$4,${point(5, 6)},$7,$8,$9,$10,
        coalesce((select name from geographic_risk_zones where st_dwithin(area, ${point(5, 6)}, 400) order by st_distance(area, ${point(5, 6)}), st_distance(st_centroid(area::geometry)::geography, ${point(5, 6)}) limit 1), 'Unmapped area'),
        case when $6::float8 between 18.85 and 19.35 and $5::float8 between 72.75 and 73.05 then 'Mumbai' else 'Unassigned' end)
      on conflict (idempotency_key) do nothing returning id`,
      [who.userId, input.idempotencyKey, input.category, input.description, lng, lat, input.accuracyM ?? null, input.peopleCount, input.medicalNeed, simulated])
    if (!row) {
      const [old] = await q.query<{ id: string; reporter_id: string | null }>('select id, reporter_id from incidents where idempotency_key=$1', [input.idempotencyKey])
      if (old.reporter_id !== who.userId) throw new HttpError(409, 'CONFLICT', 'That report key is already in use.')
      return { id: old.id, created: false }
    }
    await q.query(`insert into incident_reports(incident_id, reporter_id, description, location, source, created_on_device_at) values ($1,$2,$3,${point(4, 5)},$6,$7)`, [row.id, who.userId, input.description, lng, lat, who.source, input.createdOnDeviceAt ?? null])
    await q.query(`insert into incident_status_history(incident_id, to_status, actor_id, actor_kind, note) values ($1,'submitted',$2,$3,'Received by the SafeSOS server')`, [row.id, who.userId, who.source === 'simulation' ? 'system' : 'citizen'])
    await audit(q, { id: who.userId, role: who.role }, 'incident.submitted', 'incident', row.id, { source: who.source, simulated })
    return { id: row.id, created: true }
  })
  if (result.created) {
    await s.bus.emit('incident.created', { to: 'staff' }, { id: result.id, category: input.category })
    s.bus.publish('IncidentCreated', { incidentId: result.id, userId: who.userId, location: input.location, simulated, quiet: who.source === 'simulation' })
  }
  if (who.source === 'offline_sync' && who.userId) s.bus.publish('OfflineSynced', { userId: who.userId, idempotencyKey: input.idempotencyKey, incidentId: result.id, duplicate: !result.created, createdOnDeviceAt: input.createdOnDeviceAt ?? null })
  return result
}

const STATUS_TEXT: Partial<Record<IncidentStatus, [string, string]>> = {
  acknowledged: ['An authority has seen your report', 'Your report is being reviewed.'],
  en_route: ['A responder is on the way', 'Keep your phone on and stay visible if it is safe.'],
  on_site: ['A responder has arrived', 'A responder is at the reported location.'],
  resolved: ['Your report is resolved', 'The authority marked this incident as resolved.'],
  rejected: ['Your report was closed', 'The authority closed this report without a response. Send a new SOS if you still need help.'],
}

export async function setStatus(s: Services, user: User, id: string, i: z.output<typeof StatusPatch>) {
  const staff = isStaff(user)
  const seen = await s.db.asUser(user.id, async (q) => ({
    incident: await canSeeIncident(q, id),
    assigned: staff || (await q.query(`select 1 from responder_assignments where incident_id=$1 and status in ('confirmed','en_route','on_site')`, [id])).length > 0,
  }))
  if (!seen.incident) throw notFound('That incident')
  if (!seen.assigned) throw forbidden()
  const changed = await s.db.tx(async (q) => {
    const current = await lockIncident(q, id)
    const check = checkStatusRequest(current!.status, i.status, staff ? 'staff' : 'responder')
    if (!check.ok) throw check.reason === 'forbidden' ? forbidden(check.message) : new HttpError(409, check.reason === 'needs_assignment' ? 'USE_ASSIGNMENT' : 'INVALID_TRANSITION', check.message)
    if (i.status === 'en_route' || i.status === 'on_site') {
      const moved = await q.query<{ id: string; old: string }>(`update responder_assignments a set status=$2, updated_at=now() from (select id, status old from responder_assignments where incident_id=$1 and status in ('confirmed','en_route','on_site') for update) o where a.id=o.id returning a.id, o.old`, [id, i.status])
      for (const m of moved) await q.query('insert into response_status_history(assignment_id, from_status, to_status, actor_id) values ($1,$2,$3,$4)', [m.id, m.old, i.status, user.id])
    }
    const done = await changeStatus(q, id, i.status, { id: user.id, kind: staff ? 'authority' : 'responder' }, i.note ?? null)
    if (done) await audit(q, actorOf(user), 'incident.status_changed', 'incident', id, { from: current!.status, to: i.status, note: i.note })
    return done
  })
  if (changed) {
    const t = STATUS_TEXT[i.status]
    if (t) await announce(s, id, t[0], t[1])
    await s.bus.emit('responder.updated', { to: 'staff' })
  }
  return { id, status: i.status }
}

/** A person can raise or lower the priority. The reason is kept, and later AI output does not overwrite it. */
export async function setPriority(s: Services, user: User, id: string, i: z.output<typeof PriorityPatch>) {
  if (!(await s.db.asUser(user.id, (q) => canSeeIncident(q, id)))) throw notFound('That incident')
  await s.db.tx(async (q) => {
    const current = (await lockIncident(q, id))!
    if (current.status === 'resolved' || current.status === 'rejected') throw new HttpError(409, 'INCIDENT_CLOSED', 'This incident is closed. Its priority can no longer change.')
    await q.query('update incidents set priority=$2, priority_reason=$3, priority_confirmed=true, updated_at=now() where id=$1', [id, i.priority, i.reason])
    await q.query('insert into incident_priority_history(incident_id, from_priority, to_priority, actor_id, reason) values ($1,$2,$3,$4,$5)', [id, current.priority, i.priority, user.id, i.reason])
    await audit(q, actorOf(user), 'incident.priority_changed', 'incident', id, { from: current.priority, to: i.priority as Priority, reason: i.reason })
  })
  await s.bus.emit('incident.updated', { to: 'staff' }, { id, priority: i.priority })
  return { id, priority: i.priority }
}

/** The only way an incident becomes verified. It needs a signed-in authority and a written reason. */
export async function setVerification(s: Services, user: User, id: string, i: z.output<typeof VerificationPatch>) {
  if (!(await s.db.asUser(user.id, (q) => canSeeIncident(q, id)))) throw notFound('That incident')
  await s.db.tx(async (q) => {
    const current = (await lockIncident(q, id))!
    if (current.verification === i.verification) throw new HttpError(409, 'NO_CHANGE', `This incident is already marked ${VERIFICATION_LABEL[i.verification].toLowerCase()}.`)
    const clear = i.verification === 'unverified'
    await q.query('update incidents set verification=$2, verified_by=$3, verified_at=case when $4 then null else now() end, verification_note=$5, updated_at=now() where id=$1', [id, i.verification, clear ? null : user.id, clear, i.note])
    await audit(q, actorOf(user), 'incident.verification_changed', 'incident', id, { from: current.verification, to: i.verification, note: i.note })
    if (current.status === 'submitted' || current.status === 'triaged') await changeStatus(q, id, 'acknowledged', { id: user.id, kind: 'authority' }, 'Evidence reviewed')
  })
  await s.bus.emit('incident.updated', { to: 'staff' }, { id, verification: i.verification })
  return { id, verification: i.verification }
}

/** The file type comes from the bytes. The name and header a client sends are ignored. */
const MAGIC: [string, (b: Buffer) => boolean][] = [
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/png', (b) => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))],
  ['image/webp', (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'],
]
export async function addEvidence(s: Services, user: User, id: string, body: unknown) {
  if (!(await s.db.asUser(user.id, (q) => canSeeIncident(q, id)))) throw notFound('That incident')
  const type = Buffer.isBuffer(body) ? MAGIC.find(([, test]) => test(body))?.[0] : undefined
  if (!type) throw new HttpError(415, 'UNSUPPORTED_FILE', 'Add a JPEG, PNG or WebP photo.')
  if ((await countEvidence(s.db, id)) >= 5) throw new HttpError(409, 'TOO_MANY_PHOTOS', 'An incident can have up to 5 photos.')
  const e = await insertEvidence(s.db, id, user.id, type, body as Buffer)
  await s.bus.emit('incident.updated', { to: 'staff' }, { id })
  return e
}
