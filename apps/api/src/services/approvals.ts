import type { AgentName, ApprovalKind, IncidentStatus } from '@safesos/shared'
import { STATUS_LABEL } from '@safesos/shared'
import { canTransition } from '../domain/index.ts'
import type { Sql } from '../db/client.ts'
import { HttpError, notFound } from '../utils/http.ts'
import { audit, notify, point, staffIds, type Services } from './context.ts'

export interface Actor { id: string; role: string }
interface NewApproval { kind: ApprovalKind; affectedArea?: string | null; consequences?: string[]; subjectId: string; title: string; recommendation: object; evidence: string[]; confidence: number; reason: string; agent: AgentName; simulated: boolean }

/** Agents can only ask. Nothing below `decide` runs without a signed-in authority user. */
export async function openApproval(s: Services, a: NewApproval) {
  const [row] = await s.db.query<{ id: string }>(`insert into approval_requests(kind, subject_id, title, recommendation, evidence, confidence, reason, agent, is_simulated, affected_area, consequences)
    values ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9,$10,$11::jsonb) on conflict (kind, subject_id) where status='pending' do nothing returning id`,
    [a.kind, a.subjectId, a.title, JSON.stringify(a.recommendation), JSON.stringify(a.evidence), a.confidence, a.reason, a.agent, a.simulated, a.affectedArea ?? null, JSON.stringify(a.consequences ?? CONSEQUENCES[a.kind])])
  if (!row) return null
  await s.db.query('insert into agent_recommendations(kind, subject_id, payload, reason, confidence, evidence) values ($1,$2,$3::jsonb,$4,$5,$6::jsonb)', [a.kind, a.subjectId, JSON.stringify(a.recommendation), a.reason, a.confidence, JSON.stringify(a.evidence)])
  await s.bus.emit('approval.requested', { to: 'staff' }, { id: row.id, kind: a.kind, title: a.title })
  return row.id
}

/** What happens if a person approves each kind. Shown on every card so the decision is informed. */
const CONSEQUENCES: Record<ApprovalKind, string[]> = {
  responder_assignment: ['The responder is marked as assigned and gets the incident on their device.', 'The reporter is told that help is assigned.', 'The responder is unavailable for other incidents until this one ends.'],
  critical_escalation: ['The report group is marked verified and its priority is confirmed.', 'Verified groups count towards crisis mode for nearby citizens.'],
  public_advisory: ['The message is sent to citizens whose saved home or open report is within 3 km of the hazard.', 'It appears in the app as a SafeSOS advisory, below official warnings.', 'A sent message cannot be recalled.'],
  preparedness_action: ['The decision is recorded and shown to every duty officer.', 'Nothing is moved automatically. Staff carry out the action through their normal channels.'],
}

/** Neither approve nor reject: keeps the request open and flags it for a second person. */
export async function requestReview(s: Services, approvalId: string, note: string, actor: Actor) {
  const [a] = await s.db.query<{ kind: string }>(`update approval_requests set review_requested_by=$2, review_requested_at=now(), review_note=$3 where id=$1 and status='pending' returning kind`, [approvalId, actor.id, note])
  if (!a) throw new HttpError(409, 'ALREADY_DECIDED', 'This request is no longer waiting for a decision.')
  await s.db.query(`insert into approval_history(approval_id, action, actor_id, original, final, note) select id, 'review_requested', $2, recommendation, recommendation, $3 from approval_requests where id=$1`, [approvalId, actor.id, note])
  await audit(s.db, actor, 'approval.review_requested', a.kind, approvalId, { note })
  await s.bus.emit('approval.requested', { to: 'staff' }, { id: approvalId, kind: a.kind, review: true })
  return { id: approvalId, status: 'pending' as const, reviewRequested: true }
}

export async function changeStatus(q: Sql, incidentId: string, to: IncidentStatus, actor: { id: string | null; kind: string }, note: string | null = null) {
  const [i] = await q.query<{ status: IncidentStatus }>('select status from incidents where id=$1 for update', [incidentId])
  if (!i) throw notFound('That incident')
  if (i.status === to) return false
  if (!canTransition(i.status, to)) throw new HttpError(409, 'INVALID_TRANSITION', `An incident cannot go from "${STATUS_LABEL[i.status]}" to "${STATUS_LABEL[to]}".`)
  await q.query(`update incidents set status=$2, updated_at=now(), acknowledged_at = case when $2 <> 'rejected' then coalesce(acknowledged_at, now()) else acknowledged_at end, resolved_at = case when $2 in ('resolved','rejected') then now() else null end where id=$1`, [incidentId, to])
  await q.query('insert into incident_status_history(incident_id, from_status, to_status, actor_id, actor_kind, note) values ($1,$2,$3,$4,$5,$6)', [incidentId, i.status, to, actor.id, actor.kind, note])
  if (to === 'resolved' || to === 'rejected' || to === 'acknowledged') {
    const done = to === 'resolved' ? 'completed' : 'cancelled'
    const ended = await q.query<{ responder_id: string }>(`update responder_assignments set status=$2, updated_at=now() where incident_id=$1 and status in ('confirmed','en_route','on_site') returning responder_id`, [incidentId, done])
    if (ended.length) await q.query(`update responders set availability='available' where id = any($1::uuid[])`, [ended.map((e) => e.responder_id)])
  }
  return true
}
/** Tells the reporter and every open dashboard about a change. */
export async function announce(s: Services, incidentId: string, title: string, body: string, severity = 2, type: 'incident_status' | 'responder_assignment' = 'incident_status') {
  const [i] = await s.db.query('select reporter_id, status, is_simulated from incidents where id=$1', [incidentId])
  if (!i) return
  await s.bus.emit('incident.updated', { to: 'staff' }, { id: incidentId, status: i.status })
  if (i.reporter_id) {
    await s.bus.emit('incident.updated', { to: 'user', userId: i.reporter_id }, { id: incidentId, status: i.status })
    await notify(s, [i.reporter_id], { type, title, body, severity, incidentId, simulated: i.is_simulated })
  }
}

async function assign(q: Sql, incidentId: string, responderId: string, approvalId: string, actor: Actor) {
  const [r] = await q.query(`select r.id, r.name, r.user_id, r.availability, t.name team from responders r left join response_teams t on t.id=r.team_id where r.id=$1 for update of r`, [responderId])
  if (!r) throw notFound('That responder')
  if (r.availability !== 'available') throw new HttpError(409, 'RESPONDER_BUSY', `${r.name} is no longer available. Choose someone else.`)
  const [a] = await q.query<{ id: string }>('insert into responder_assignments(incident_id, responder_id, approval_id, assigned_by) values ($1,$2,$3,$4) returning id', [incidentId, responderId, approvalId, actor.id])
  await q.query(`insert into response_status_history(assignment_id, to_status, actor_id) values ($1,'confirmed',$2)`, [a.id, actor.id])
  await q.query(`update responders set availability='assigned' where id=$1`, [responderId])
  await q.query('update incidents set priority_confirmed=true where id=$1', [incidentId])
  await changeStatus(q, incidentId, 'assigned', { id: actor.id, kind: 'authority' }, `${r.team ?? r.name} assigned`)
  return { responder: r }
}

export async function decide(s: Services, approvalId: string, decision: 'approved' | 'rejected', d: { note: string; responderId?: string; content?: Record<string, string> }, actor: Actor) {
  const out = await s.db.tx(async (q) => {
    const [a] = await q.query('select * from approval_requests where id=$1 for update', [approvalId])
    if (!a) throw notFound('That approval request')
    if (a.status !== 'pending') throw new HttpError(409, 'ALREADY_DECIDED', `This request was already ${a.status}.`)
    const final = { ...a.recommendation, ...(d.responderId ? { responderId: d.responderId } : {}), ...(d.content ? { content: d.content } : {}) }
    let result: any = {}
    if (decision === 'approved') {
      if (a.kind === 'responder_assignment') {
        if (!final.responderId) throw new HttpError(422, 'RESPONDER_REQUIRED', 'Choose a responder before approving.', { responderId: 'Choose a responder' })
        result = await assign(q, a.subject_id, final.responderId, approvalId, actor)
        final.responderName = result.responder.name
      } else if (a.kind === 'critical_escalation') {
        await q.query(`update incident_clusters set status='verified', verified_by=$2, verified_at=now() where id=$1`, [a.subject_id, actor.id])
        await q.query('update incidents set priority_confirmed=true where cluster_id=$1', [a.subject_id])
      } else if (a.kind === 'preparedness_action') {
        // Recorded as a decision for the duty officer. It does not move people or resources by itself.
      } else await q.query(`update advisory_records set status='approved', approved_by=$2, approved_at=now(), content=$3::jsonb where id=$1`, [a.subject_id, actor.id, JSON.stringify(final.content)])
    } else if (a.kind === 'public_advisory') await q.query(`update advisory_records set status='rejected' where id=$1`, [a.subject_id])
    else if (a.kind === 'critical_escalation') await q.query(`update incident_clusters set status='dismissed', verified_by=$2, verified_at=now() where id=$1`, [a.subject_id, actor.id])
    else if ((await q.query<{ status: string }>('select status from incidents where id=$1', [a.subject_id]))[0]?.status === 'triaged') await changeStatus(q, a.subject_id, 'acknowledged', { id: actor.id, kind: 'authority' }, 'Assignment not approved yet')
    await q.query('update approval_requests set status=$2, decided_by=$3, decided_at=now(), decision_note=$4 where id=$1', [approvalId, decision, actor.id, d.note])
    await q.query('insert into approval_history(approval_id, action, actor_id, original, final, note) values ($1,$2,$3,$4::jsonb,$5::jsonb,$6)', [approvalId, decision, actor.id, JSON.stringify(a.recommendation), JSON.stringify(final), d.note])
    await audit(q, actor, `approval.${decision}`, a.kind, approvalId, { subject: a.subject_id, note: d.note, changed: JSON.stringify(final) !== JSON.stringify(a.recommendation) })
    return { a, final, result }
  })
  const { a, final, result } = out
  await s.bus.emit('approval.decided', { to: 'staff' }, { id: approvalId, kind: a.kind, status: decision })
  if (decision === 'approved' && a.kind === 'responder_assignment') {
    await announce(s, a.subject_id, 'A responder has been assigned', `${result.responder.team ?? 'A responder'} is assigned to your report. Stay where you are if it is safe, and keep your phone on.`, 3, 'responder_assignment')
    await s.bus.emit('responder.updated', { to: 'staff' }, { id: final.responderId })
    if (result.responder.user_id) {
      await notify(s, [result.responder.user_id], { type: 'responder_assignment', title: 'New assignment', body: a.title, severity: 3, incidentId: a.subject_id, simulated: a.is_simulated })
      await s.bus.emit('responder.updated', { to: 'user', userId: result.responder.user_id }, {})
    }
  }
  if (a.kind === 'critical_escalation') await s.bus.emit('cluster.updated', { to: 'staff' }, { id: a.subject_id })
  if (a.kind === 'preparedness_action' && decision === 'approved') {
    await notify(s, await staffIds(s), { type: 'authority_approval', title: `Approved: ${a.title}`, body: `${final.action ?? a.reason} Note: ${d.note}`, severity: 3, simulated: a.is_simulated })
    await s.bus.emit('risk.updated', { to: 'staff' })
  }
  if (a.kind === 'public_advisory' && decision === 'approved') s.bus.background(sendAdvisory(s, a.subject_id))
  return { id: approvalId, status: decision }
}

/** Only people whose saved home is within 3 km, or who have an open report there, get the message. */
async function sendAdvisory(s: Services, advisoryId: string) {
  const [v] = await s.db.query('select v.*, h.area zone from advisory_records v left join hazard_zones h on h.id=v.hazard_zone_id where v.id=$1', [advisoryId])
  const people = await s.db.query<{ id: string; language: string }>(`select distinct p.id, p.language from profiles p join hazard_zones h on h.id=$1
    left join citizen_profiles c on c.user_id=p.id left join incidents i on i.reporter_id=p.id and i.status not in ('resolved','rejected')
    join user_roles r on r.user_id=p.id and r.role='CITIZEN' where st_dwithin(c.home_location, h.area, 3000) or st_dwithin(i.location, h.area, 3000)`, [v.hazard_zone_id])
  const title: Record<string, string> = { en: 'Safety advisory for your area', hi: 'आपके क्षेत्र के लिए सुरक्षा सूचना', mr: 'तुमच्या भागासाठी सुरक्षा सूचना' }
  for (const p of people) await notify(s, [p.id], { type: 'emergency_warning', title: title[p.language], body: v.content[p.language] ?? v.content.en, severity: v.severity, simulated: v.is_simulated })
  await s.bus.emit('advisory.published', { to: 'all' }, { id: advisoryId, recipients: people.length })
}

/** A person assigning by hand still leaves a full approval record. */
export async function assignManually(s: Services, i: { incidentId: string; responderId: string; note?: string }, actor: Actor) {
  const [inc] = await s.db.query('select id, area, is_simulated from incidents where id=$1', [i.incidentId])
  if (!inc) throw notFound('That incident')
  const [open] = await s.db.query<{ id: string }>(`select id from approval_requests where kind='responder_assignment' and subject_id=$1 and status='pending'`, [i.incidentId])
  const id = open?.id ?? await openApproval(s, { kind: 'responder_assignment', subjectId: i.incidentId, agent: 'triage', simulated: inc.is_simulated, confidence: 1, title: `Manual assignment for ${inc.area}`, reason: 'Started by an authority user, not by AI.', recommendation: { responderId: i.responderId, manual: true }, evidence: [] })
  return decide(s, id!, 'approved', { note: i.note || 'Assigned manually', responderId: i.responderId }, actor)
}

export async function moveResponder(s: Services, responderId: string, lat: number, lng: number) {
  await s.db.query(`insert into responder_locations(responder_id, location) values ($1, ${point(2, 3)})`, [responderId, lng, lat])
  await s.bus.emit('responder.updated', { to: 'staff' }, { id: responderId })
}
export { staffIds }
