import { OPEN_STATUSES, type Cluster, type Incident, type IncidentQuery, type IncidentStatus, type Priority } from '@safesos/shared'
import type { z } from 'zod'
import type { Sql } from '../db/client.ts'
import { latlng, point } from '../services/context.ts'

/** SQL only. Every function takes the connection, so the caller decides between user (RLS) and service access. */
export const INCIDENT_COLS = `i.id, i.reporter_id "reporterId", i.category, i.description, ${latlng('i.location')} location, i.accuracy_m "accuracyM", i.area, i.priority, i.priority_reason "priorityReason",
  i.priority_confirmed "priorityConfirmed", i.confidence, i.status, i.people_count "peopleCount", i.medical_need "medicalNeed", i.is_simulated "isSimulated", i.cluster_id "clusterId", i.duplicate_of "duplicateOf",
  i.verification, i.verified_at "verifiedAt", i.summary, i.created_at "createdAt", i.updated_at "updatedAt", i.acknowledged_at "acknowledgedAt", i.resolved_at "resolvedAt",
  public.incident_responder_name(i.id) "responderName"`

export async function listIncidents(q: Sql, f: z.output<typeof IncidentQuery>, userId: string) {
  const w: string[] = [], p: unknown[] = []
  const add = (sql: string, v: unknown) => { p.push(v); w.push(sql.replaceAll('?', `$${p.length}`)) }
  if (f.status) add('i.status=?', f.status)
  if (f.open) add(f.open === 'true' ? 'i.status = any(?::text[])' : 'not (i.status = any(?::text[]))', OPEN_STATUSES)
  if (f.priority) add('i.priority=?', f.priority)
  if (f.category) add('i.category=?', f.category)
  if (f.area) add('i.area=?', f.area)
  if (f.from) add('i.created_at >= ?', f.from)
  if (f.to) add('i.created_at <= ?', f.to)
  if (f.verification) add('i.verification=?', f.verification)
  if (f.simulated) add('i.is_simulated=?', f.simulated === 'true')
  if (f.mine === 'true') add('i.reporter_id=?', userId)
  if (f.q) add('(position(lower(?) in lower(i.description)) > 0 or position(lower(?) in lower(i.area)) > 0 or position(lower(?) in i.id::text) > 0)', f.q)
  const where = w.length ? `where ${w.join(' and ')}` : ''
  // sort and order are fixed enum values checked by the schema, never raw input
  const items = await q.query<Incident>(`select ${INCIDENT_COLS} from incidents i ${where} order by i.${f.sort} ${f.order} nulls last, i.created_at desc, i.id limit ${f.pageSize} offset ${(f.page - 1) * f.pageSize}`, p)
  const [{ n }] = await q.query<{ n: number }>(`select count(*)::int n from incidents i ${where}`, p)
  return { items, total: n }
}
export const nearbyIncidents = (q: Sql, at: { lat: number; lng: number; radiusM: number }) =>
  q.query<Incident & { distanceM: number }>(`select ${INCIDENT_COLS}, st_distance(i.location, ${point(1, 2)})::int "distanceM" from incidents i where st_dwithin(i.location, ${point(1, 2)}, $3) order by "distanceM" limit 100`, [at.lng, at.lat, at.radiusM])
export const findIncident = async (q: Sql, id: string) => (await q.query<Incident>(`select ${INCIDENT_COLS} from incidents i where i.id=$1`, [id]))[0] ?? null
export const canSeeIncident = async (q: Sql, id: string) => (await q.query('select 1 from incidents where id=$1', [id])).length > 0
export const lockIncident = async (q: Sql, id: string) => (await q.query<{ status: IncidentStatus; priority: Priority | null; verification: string; reporter_id: string | null }>('select status, priority, verification, reporter_id from incidents where id=$1 for update', [id]))[0] ?? null

export async function incidentDetail(q: Sql, id: string, staff: boolean) {
  const incident = await findIncident(q, id)
  if (!incident) return null
  return {
    incident,
    history: await q.query(`select to_status "status", actor_kind "actor", note, created_at "createdAt" from incident_status_history where incident_id=$1 order by created_at, id`, [id]),
    evidence: await q.query(`select id, content_type "contentType", byte_size "byteSize", created_at "createdAt" from incident_evidence where incident_id=$1 order by created_at`, [id]),
    classification: (await q.query(`select priority, rule_floor "ruleFloor", reason, signals, confidence, engine, created_at "createdAt" from incident_classifications where incident_id=$1 order by created_at desc limit 1`, [id]))[0] ?? null,
    routes: await q.query(`select e.id, e.rank, e.shelter_id "shelterId", sh.name "shelterName", e.distance_m "distanceM", e.duration_s "durationS", e.exposed_m "exposedM", e.hazards, e.score, e.confidence, e.reason, e.provider, e.verified, st_asgeojson(e.geometry)::json geometry, e.created_at "createdAt" from evacuation_routes e join shelters sh on sh.id=e.shelter_id where e.incident_id=$1 and not e.superseded order by e.rank`, [id]),
    approvals: staff ? await q.query(`select id, kind, status, title, decision_note "decisionNote", decided_at "decidedAt" from approval_requests where subject_id=$1 order by created_at desc`, [id]) : [],
    priorityHistory: staff ? await q.query(`select from_priority "from", to_priority "to", reason, created_at "createdAt" from incident_priority_history where incident_id=$1 order by created_at desc`, [id]) : [],
    related: staff && incident.clusterId ? await q.query(`select i.id, i.category, i.description, i.priority, i.status, i.verification, i.duplicate_of "duplicateOf", i.created_at "createdAt" from incidents i where i.cluster_id=$1 and i.id <> $2 order by i.created_at limit 30`, [incident.clusterId, id]) : [],
  }
}

/* ---------------------------------------------------------------- clusters */
export const listClusters = (q: Sql) => q.query<Cluster>(`select c.id, c.category, ${latlng('c.centroid')} location, c.radius_m "radiusM", c.report_count "reportCount", c.priority, c.confidence, c.status, c.evidence, c.is_simulated "isSimulated", c.first_report_at "firstReportAt", c.last_report_at "lastReportAt",
    m.duplicates, m.verified "verifiedReports", m.categories
  from incident_clusters c join lateral (select coalesce(sum(n) filter (where dup), 0)::int duplicates, coalesce(sum(n) filter (where ver), 0)::int verified, jsonb_object_agg(category, total) categories, bool_or(open) open from
    (select category, duplicate_of is not null dup, verification='verified' ver, status not in ('resolved','rejected') open, count(*) n, sum(count(*)) over (partition by category) total from incidents where cluster_id=c.id group by 1,2,3,4) g) m on m.open
  where c.status <> 'dismissed' order by c.last_report_at desc limit 200`)
export const setClusterStatus = async (q: Sql, id: string, status: string, userId: string) =>
  (await q.query('update incident_clusters set status=$2, verified_by=$3, verified_at=now() where id=$1 returning id', [id, status, userId])).length > 0

/* ---------------------------------------------------------------- evidence */
export const countEvidence = async (q: Sql, id: string) => (await q.query<{ n: number }>('select count(*)::int n from incident_evidence where incident_id=$1', [id]))[0].n
export const insertEvidence = async (q: Sql, id: string, userId: string, type: string, data: Buffer) =>
  (await q.query<{ id: string }>('insert into incident_evidence(incident_id, uploaded_by, content_type, byte_size, data) values ($1,$2,$3,$4,$5) returning id', [id, userId, type, data.length, data]))[0]
export const readEvidence = async (q: Sql, id: string, evidenceId: string) => (await q.query<{ content_type: string; data: Uint8Array }>('select content_type, data from incident_evidence where id=$1 and incident_id=$2', [evidenceId, id]))[0] ?? null
