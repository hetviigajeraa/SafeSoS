import type { Approval, Responder, Shelter } from '@safesos/shared'
import type { Sql } from '../db/client.ts'
import { latlng, point } from '../services/context.ts'

/* ---------------------------------------------------------------- shelters */
const SHELTER = `id, name, ${latlng('location')} location, address, capacity, available, accessibility, status, verification, is_simulated "isSimulated", updated_at "updatedAt"`
export const listShelters = (q: Sql, at?: { lat: number; lng: number; radiusM: number }) => at
  ? q.query<Shelter>(`select ${SHELTER}, st_distance(location, ${point(1, 2)})::int "distanceM" from shelters where st_dwithin(location, ${point(1, 2)}, $3) order by status = 'open' desc, "distanceM"`, [at.lng, at.lat, at.radiusM])
  : q.query<Shelter>(`select ${SHELTER} from shelters order by name`)
export async function shelterDetail(q: Sql, id: string) {
  const [shelter] = await q.query<Shelter>(`select ${SHELTER} from shelters where id=$1`, [id])
  return shelter ? { shelter, history: await q.query(`select available, recorded_at "at" from shelter_capacity where shelter_id=$1 order by recorded_at desc limit 20`, [id]) } : null
}

/* -------------------------------------------------------------- evacuation */
const ROUTE = `e.id, e.rank, e.shelter_id "shelterId", sh.name "shelterName", e.distance_m "distanceM", e.duration_s "durationS", e.exposed_m "exposedM", e.hazards, e.score, e.confidence, e.reason, e.provider, e.verified, e.steps, e.reports, e.mode, e.eta_source "etaSource", e.superseded, e.is_simulated "isSimulated", st_asgeojson(e.geometry)::json geometry, e.created_at "createdAt"`
export async function routeDetail(q: Sql, id: string) {
  const [route] = await q.query(`select ${ROUTE} from evacuation_routes e join shelters sh on sh.id=e.shelter_id where e.id=$1`, [id])
  return route ? { route, segments: await q.query(`select seq, exposure, st_asgeojson(geometry)::json geometry from route_segments where route_id=$1 order by seq`, [id]) } : null
}
export const listPlans = (q: Sql) => q.query(`select ${ROUTE}, e.incident_id "incidentId", i.area, i.category from evacuation_routes e join shelters sh on sh.id=e.shelter_id left join incidents i on i.id=e.incident_id where e.rank=1 and not e.superseded order by e.created_at desc limit 60`)

/* -------------------------------------------------------------- responders */
const RESPONDER = `select r.id, r.name, r.role, t.name team, t.kind "teamKind", r.availability, r.is_simulated "isSimulated", l.loc location, l.recorded_at "locationAt",
    (select json_build_object('id', a.id, 'incidentId', a.incident_id, 'status', a.status) from responder_assignments a where a.responder_id=r.id and a.status in ('confirmed','en_route','on_site') limit 1) assignment
  from responders r left join response_teams t on t.id=r.team_id left join lateral (select ${latlng('location')} loc, location, recorded_at from responder_locations where responder_id=r.id order by recorded_at desc, id desc limit 1) l on true`
export const listResponders = (q: Sql) => q.query<Responder>(`${RESPONDER} order by t.name, r.name`)
export const availableResponders = (q: Sql, incidentId?: string) => incidentId
  ? q.query<Responder>(`select x.*, st_distance(st_setsrid(st_makepoint((x.location->>'lng')::float8, (x.location->>'lat')::float8),4326)::geography, i.location)::int "distanceM" from (${RESPONDER} where r.availability='available') x, incidents i where i.id=$1 order by "distanceM"`, [incidentId])
  : q.query<Responder>(`${RESPONDER} where r.availability='available' order by r.name`)
export const responderByUser = async (q: Sql, userId: string) => (await q.query<Responder>(`${RESPONDER} where r.user_id=$1`, [userId]))[0] ?? null
export const deployments = (q: Sql) => q.query(`select a.id, r.name, t.name team, a.status, a.created_at "createdAt", a.updated_at "updatedAt", a.incident_id "incidentId", i.area, i.category, i.priority, i.is_simulated "isSimulated" from responder_assignments a join responders r on r.id=a.responder_id left join response_teams t on t.id=r.team_id join incidents i on i.id=a.incident_id order by a.created_at desc limit 60`)

/* --------------------------------------------------------------- approvals */
export const listApprovals = (q: Sql, status?: string) => q.query<Approval>(`select id, kind, subject_id "subjectId", title, recommendation, evidence, confidence, reason, data_freshness "dataFreshness", status, agent, decided_by "decidedBy", decided_at "decidedAt", decision_note "decisionNote", is_simulated "isSimulated", created_at "createdAt", execution_id "executionId", affected_area "affectedArea", consequences, review_requested_at "reviewRequestedAt", review_note "reviewNote" from approval_requests where $1::text is null or status=$1 order by status='pending' desc, created_at desc limit 100`, [status ?? null])

/* ----------------------------------------------------- advisories, notices */
export const listAdvisories = (q: Sql) => q.query(`select id, severity, area, audience, languages, hazard_kind "hazardKind", content, sources, status, is_simulated "isSimulated", created_at "createdAt", approved_at "approvedAt" from advisory_records order by created_at desc limit 50`)
export const listNotifications = (q: Sql) => q.query(`select id, type, title, body, severity, incident_id "incidentId", is_simulated "isSimulated", read_at "readAt", created_at "createdAt" from notifications order by created_at desc limit 60`)
export const markRead = (q: Sql, userId: string, ids?: string[]) => q.query('update notifications set read_at=now() where user_id=$1 and read_at is null and ($2::uuid[] is null or id = any($2::uuid[]))', [userId, ids ?? null])
export const listOfficialAlerts = (q: Sql, areaOnly: boolean) => q.query(`select id, source, headline, language, event, severity, urgency, sender, area, instruction, area_match "areaMatch", issued_at "issuedAt", expires_at "expiresAt", link, fetched_at "fetchedAt" from official_alerts
  where (expires_at is null or expires_at > now()) and issued_at > now() - interval '3 days' and (area_match or not $1) order by area_match desc, issued_at desc limit 200`, [areaOnly])

/* ----------------------------------------------------------------- agents */
const RUN = `id, agent, trigger_event "trigger", status, engine, confidence, duration_ms "durationMs", attempts, error, summary, ai_tokens tokens, is_simulated "isSimulated", created_at "createdAt", tools, approval_ids "approvalIds"`
export const listRuns = (q: Sql, agent?: string) => q.query(`select ${RUN} from agent_executions where $1::text is null or agent=$1 order by created_at desc limit 60`, [agent ?? null])
export const runDetail = async (q: Sql, id: string) => (await q.query(`select ${RUN}, input, output, correlation_id "correlationId" from agent_executions where id=$1`, [id]))[0] ?? null
export const agentStats = (q: Sql) => q.query(`select a.agent, a.runs, a.failed, a.running, a."avgMs", (select row_to_json(l) from (select ${RUN} from agent_executions where agent=a.agent order by created_at desc limit 1) l) latest from (select agent, count(*)::int runs, count(*) filter (where status='failed')::int failed, count(*) filter (where status in ('requested','running') and created_at > now() - interval '2 minutes')::int running, avg(duration_ms) filter (where status in ('succeeded','requires_approval'))::int "avgMs" from agent_executions group by agent) a`)
export const listAudit = (q: Sql, f: { page: number; pageSize: number; entity?: string }) => q.query(`select id::text, actor_role "actorRole", action, entity, entity_id "entityId", detail, created_at "createdAt", count(*) over()::int total from audit_logs where $1::text is null or entity=$1 order by id desc limit $2 offset $3`, [f.entity ?? null, f.pageSize, (f.page - 1) * f.pageSize])

/* ---------------------------------------------------------------- account */
export const readProfile = async (q: Sql, userId: string) => (await q.query(`select p.full_name "fullName", p.phone, p.language, c.household_size "householdSize", c.mobility_needs "mobilityNeeds", case when c.home_location is null then null else ${latlng('c.home_location')} end "homeLocation",
  coalesce((select json_agg(json_build_object('name', name, 'phone', phone, 'relation', relation) order by created_at) from emergency_contacts where user_id=p.id), '[]'::json) contacts from profiles p left join citizen_profiles c on c.user_id=p.id where p.id=$1`, [userId]))[0]
