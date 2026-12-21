import { SosInput, type Lang } from '@safesos/shared'
import { OBSERVATION_LABEL, type AgentMessageInfo, type BuildingInput, type Observation, type VisionEscapeInput, type VisionSession, type VisionSosInput, type VisionStart, type VisionTurnInput } from '@safesos/shared/vision'
import type { z } from 'zod'
import { runAgent } from '../agents/runtime.ts'
import { a2a, listBuildings, loadBuilding, nearestBuilding, stashFrame, visionAgent, visionEscape } from '../agents/vision.ts'
import { env } from '../config/env.ts'
import type { Db } from '../db/client.ts'
import { actorOf, type User } from '../middleware/auth.ts'
import { log } from '../utils/logger.ts'
import { HttpError, notFound } from '../utils/http.ts'
import { addEvidence, submitSos } from './incidents.ts'
import { audit, liveSimulation, point, type Services } from './context.ts'

const AI_NOTE = 'No AI provider is configured on this server (GEMINI_API_KEY is empty). Camera frames are not analysed. Answers are reviewed safety guidance, not AI.'

/* ----------------------------------------------------------------- sessions */
export async function startSession(s: Services, user: User, i: z.output<typeof VisionStart>) {
  const loc = i.consent.location ? (i.location ?? null) : null
  const buildingId = i.buildingId ?? (loc ? await nearestBuilding(s.db, loc, !!(await liveSimulation(s.db))) : null)
  const [{ id }] = await s.db.query<{ id: string }>(`insert into vision_sessions(user_id, language, consent, location, building_id, floor, mobility_need, retention_days, ai_engine)
    values ($1,$2,$3::jsonb, case when $4::float8 is null then null else ${point(4, 5)} end, $6,$7,$8,$9,$10) returning id`,
    [user.id, i.language, JSON.stringify(i.consent), loc?.lng ?? null, loc?.lat ?? null, buildingId, i.floor ?? null, i.mobilityNeed, i.retentionDays, s.visionAi?.label ?? null])
  await audit(s.db, actorOf(user), 'vision.session_started', 'vision_session', id, { consent: i.consent, retentionDays: i.retentionDays, ai: s.visionAi?.label ?? null })
  return getSession(s, user, id)
}

export async function getSession(s: Services, user: User, id: string): Promise<VisionSession> {
  const row = await s.db.asUser(user.id, async (q) => (await q.query<any>(`select id, status, language, consent, retention_days, building_id, floor, mobility_need, ai_engine, incident_id, started_at, ended_at, frames_analysed from vision_sessions where id=$1`, [id]))[0])
  if (!row) throw notFound('That session')
  // Read as the caller: staff on an escalated session see only what the person ticked in the SOS.
  const turns = await s.db.asUser(user.id, (q) => q.query<any>('select * from vision_turns where session_id=$1 order by created_at', [id]))
  const obs = await s.db.asUser(user.id, (q) => q.query<any>('select id, category, description, confidence::float8 confidence, needs_verification, where_in_view, engine, observed_at from vision_observations where session_id=$1 order by observed_at desc limit 50', [id]))
  const ended = row.ended_at ? new Date(row.ended_at) : null
  return {
    id, status: row.status, language: row.language, consent: row.consent, retentionDays: row.retention_days, buildingId: row.building_id, floor: row.floor, mobilityNeed: row.mobility_need,
    aiEngine: row.ai_engine, aiAvailable: !!s.visionAi, aiNote: s.visionAi ? null : AI_NOTE, incidentId: row.incident_id,
    startedAt: new Date(row.started_at).toISOString(), endedAt: ended?.toISOString() ?? null, expiresAt: ended ? new Date(+ended + row.retention_days * 86_400_000).toISOString() : null, framesAnalysed: row.frames_analysed,
    building: row.building_id ? await loadBuilding(s.db, row.building_id) : null,
    turns: turns.map((t) => ({ id: t.id, role: t.role, source: t.source, text: t.text, language: t.language, frameSent: t.frame_sent, engine: t.engine, safetyNote: t.safety_note, createdAt: new Date(t.created_at).toISOString() })),
    observations: obs.map((o): Observation => ({ id: o.id, category: o.category, description: o.description, confidence: o.confidence, needsVerification: o.needs_verification, whereInView: o.where_in_view, observedAt: new Date(o.observed_at).toISOString(), engine: o.engine })),
  }
}
export const mySessions = (s: Services, user: User) => s.db.asUser(user.id, (q) => q.query(`select v.id, v.status, v.language, v.started_at "startedAt", v.ended_at "endedAt", v.retention_days "retentionDays", v.incident_id "incidentId",
  (select count(*)::int from vision_turns t where t.session_id=v.id) turns, (select count(*)::int from vision_observations o where o.session_id=v.id) observations
  from vision_sessions v where v.user_id=$1 order by v.started_at desc limit 30`, [user.id]))

/** Owner only, and still open. Staff who can see an escalated session can read it but never speak in it. */
async function ownActive(s: Services, user: User, id: string) {
  const [v] = await s.db.query<{ user_id: string; status: string; consent: z.output<typeof VisionStart>['consent']; building_id: string | null; floor: string | null; mobility_need: boolean; incident_id: string | null; language: Lang }>(
    'select user_id, status, consent, building_id, floor, mobility_need, incident_id, language from vision_sessions where id=$1', [id])
  if (!v || v.user_id !== user.id) throw notFound('That session')
  if (v.status !== 'active') throw new HttpError(409, 'SESSION_ENDED', 'This session has ended. Start a new one.')
  return v
}

const recent = new Map<string, number[]>()
export async function takeTurn(s: Services, user: User, id: string, i: z.output<typeof VisionTurnInput>) {
  const v = await ownActive(s, user, id)
  if (i.source === 'frame' && !s.visionAi) throw new HttpError(503, 'AI_UNAVAILABLE', AI_NOTE)
  let frameKey: string | null = null
  if (i.frame && v.consent.cameraToAi && s.visionAi) {
    if (!i.frame.startsWith('/9j/')) throw new HttpError(415, 'UNSUPPORTED_FILE', 'Frames must be JPEG images.')
    const now = Date.now(), list = (recent.get(id) ?? []).filter((t) => now - t < 60_000)
    if (list.length >= 15) { if (i.source === 'frame') throw new HttpError(429, 'TOO_MANY_FRAMES', 'Camera frames are limited to 15 a minute.') } else { list.push(now); recent.set(id, list); frameKey = stashFrame(i.frame) }
  }
  return runAgent(s, visionAgent, i.source === 'frame' ? 'VisionFrame' : 'VisionTurn', {
    sessionId: id, userId: user.id, text: i.text, source: i.source, language: i.language ?? v.language, frameKey,
    location: v.consent.location ? (i.location ?? null) : null, floor: i.floor ?? v.floor, buildingId: i.buildingId ?? v.building_id, mobilityNeed: !!i.mobilityNeed || v.mobility_need, blockedExitIds: i.blockedExitIds,
  }, id)
}

export async function escapeOptions(s: Services, user: User, id: string, i: z.output<typeof VisionEscapeInput>) {
  const v = await ownActive(s, user, id)
  const obs = await s.db.query<{ category: string; confidence: number }>('select category, confidence::float8 confidence from vision_observations where session_id=$1 order by observed_at desc limit 12', [id])
  const messages: AgentMessageInfo[] = []
  const out = await visionEscape(s, { sessionId: id, userId: user.id, incidentId: v.incident_id, lang: i.language ?? v.language, location: v.consent.location ? (i.location ?? null) : null, shareLocation: v.consent.location, buildingId: i.buildingId ?? v.building_id, floor: i.floor ?? v.floor, blockedExitIds: i.blockedExitIds, mobilityNeed: !!i.mobilityNeed || v.mobility_need, stairsBlocked: false, observations: obs }, messages, null)
  await s.db.query(`insert into vision_turns(session_id, role, source, text, language, engine) values ($1,'system','agent',$2,$3,'escape agent')`,
    [id, `Exits and routes checked: ${out.indoor.exits.length} registered exits${out.outdoor ? `, outdoor route to ${out.outdoor.shelterName}` : ''}.`, v.language])
  await s.db.query('update vision_sessions set last_activity_at=now(), building_id=coalesce($2, building_id), floor=coalesce($3, floor) where id=$1', [id, i.buildingId ?? null, i.floor ?? null])
  return out
}

/** The person chose to send an SOS. Only what they ticked leaves the session. */
export async function sessionSos(s: Services, user: User, id: string, i: z.output<typeof VisionSosInput>) {
  const v = await ownActive(s, user, id)
  const parts = [i.note]
  if (i.shareObservations) {
    const obs = await s.db.query<{ category: keyof typeof OBSERVATION_LABEL; confidence: number }>('select category, confidence::float8 confidence from vision_observations where session_id=$1 order by observed_at desc limit 6', [id])
    if (obs.length) parts.push(`Camera observations by SafeSOS Vision AI, not verified: ${obs.map((o) => `${OBSERVATION_LABEL[o.category]} (${Math.round(o.confidence * 100)}%)`).join(', ')}.`)
  }
  if (i.shareTranscript) {
    const said = (await s.db.query<{ text: string }>(`select text from vision_turns where session_id=$1 and role='user' order by created_at desc limit 4`, [id])).reverse()
    if (said.length) parts.push(`The person said: ${said.map((t) => `"${t.text}"`).join(' ')}`)
  }
  if (v.mobility_need) parts.push('The person said they have difficulty walking.')
  const description = parts.filter(Boolean).join(' ').slice(0, 1000)
  const messages: AgentMessageInfo[] = []
  const r = await a2a(s, id, 'triage', 'emergency_report', { category: i.category, sharedObservations: i.shareObservations, sharedTranscript: i.shareTranscript, photo: !!i.frame, peopleCount: i.peopleCount, medicalNeed: i.medicalNeed },
    () => submitSos(s, SosInput.parse({ idempotencyKey: i.idempotencyKey, category: i.category, description, location: i.location, peopleCount: i.peopleCount, medicalNeed: i.medicalNeed }), { userId: user.id, source: 'app', role: actorOf(user).role }),
    (x) => `Incident ${x.id.slice(0, 8)} ${x.created ? 'created' : 'already sent'}`, messages, (x) => x)
  let photo = false
  if (i.frame) { try { await addEvidence(s, user, r.id, Buffer.from(i.frame, 'base64')); photo = true } catch (e) { log.warn('vision sos photo not attached', { error: String(e) }) } }
  await s.db.query('update vision_sessions set incident_id=$2, share_transcript=share_transcript or $3, share_observations=share_observations or $4, last_activity_at=now() where id=$1', [id, r.id, i.shareTranscript, i.shareObservations])
  await s.db.query(`insert into vision_turns(session_id, role, source, text, language, engine) values ($1,'system','agent',$2,$3,'triage agent')`, [id, `SOS sent to the authority${photo ? ' with one photo' : ''}. The triage agent is reviewing it.`, v.language])
  return { incidentId: r.id, created: r.created, photo, messages }
}

export async function endSession(s: Services, user: User, id: string) {
  const [v] = await s.db.query<{ user_id: string; retention_days: number }>('select user_id, retention_days from vision_sessions where id=$1', [id])
  if (!v || v.user_id !== user.id) throw notFound('That session')
  await s.db.query(`update vision_sessions set status='ended', ended_at=coalesce(ended_at, now()), end_reason=coalesce(end_reason, 'ended by the person') where id=$1`, [id])
  if (v.retention_days === 0) await s.db.query('delete from vision_sessions where id=$1', [id])
  await audit(s.db, actorOf(user), 'vision.session_ended', 'vision_session', id, { deletedNow: v.retention_days === 0 })
  return { ended: true, deleted: v.retention_days === 0 }
}
export async function deleteSession(s: Services, user: User, id: string) {
  const rows = await s.db.query<{ id: string }>('delete from vision_sessions where id=$1 and user_id=$2 returning id', [id, user.id])
  if (!rows.length) throw notFound('That session')
  await audit(s.db, actorOf(user), 'vision.session_deleted', 'vision_session', id)
  return { deleted: true }
}

/** Ends idle sessions and deletes everything past the retention each person chose. */
export async function purgeVision(db: Db) {
  await db.query(`update vision_sessions set status='ended', ended_at=now(), end_reason='inactive for 2 hours' where status='active' and last_activity_at < now() - interval '2 hours'`)
  const gone = await db.query<{ id: string }>(`delete from vision_sessions where status <> 'active' and ended_at + make_interval(days => retention_days) <= now() returning id`)
  if (gone.length) log.info('vision sessions deleted by retention', { count: gone.length })
  return gone.length
}
export function startVisionRetention(s: Services) {
  void purgeVision(s.db).catch((e) => log.warn('vision purge failed', { error: String(e) }))
  setInterval(() => void purgeVision(s.db).catch((e) => log.warn('vision purge failed', { error: String(e) })), 3_600_000).unref()
}
export const visionConfig = (s: Services) => ({ aiAvailable: !!s.visionAi, aiEngine: s.visionAi?.label ?? null, aiNote: s.visionAi ? null : AI_NOTE, frameSeconds: env.VISION_FRAME_SECONDS })

/* --------------------------------------------------------------- buildings */
const IMAGE: [string, (b: Buffer) => boolean][] = [
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/png', (b) => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))],
  ['image/webp', (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'],
]
export const buildings = (s: Services, user: User, at: { lat?: number; lng?: number }) => s.db.asUser(user.id, (q) => listBuildings(q, at.lat !== undefined && at.lng !== undefined ? { lat: at.lat, lng: at.lng } : null))
export async function building(s: Services, user: User, id: string) {
  const b = await s.db.asUser(user.id, (q) => loadBuilding(q, id))
  if (!b) throw notFound('That building')
  return b
}
export async function saveBuilding(s: Services, user: User, id: string | null, b: BuildingInput) {
  const args = [b.name, b.address ?? null, b.location.lng, b.location.lat, JSON.stringify(b.floors), JSON.stringify(b.exits), JSON.stringify(b.assemblyPoints), JSON.stringify(b.restrictedAreas), b.accessibility ?? null, b.verification, user.id]
  const [row] = id
    ? await s.db.query<{ id: string }>(`update buildings set name=$1, address=$2, location=${point(3, 4)}, floors=$5::jsonb, exits=$6::jsonb, assembly_points=$7::jsonb, restricted_areas=$8::jsonb, accessibility=$9, verification=$10,
        verified_by=case when $10='verified' then $11::uuid else null end, verified_at=case when $10='verified' then now() else null end, updated_by=$11, updated_at=now() where id=$12 returning id`, [...args, id])
    : await s.db.query<{ id: string }>(`insert into buildings(name, address, location, floors, exits, assembly_points, restricted_areas, accessibility, verification, verified_by, verified_at, updated_by)
        values ($1,$2,${point(3, 4)},$5::jsonb,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10, case when $10='verified' then $11::uuid else null end, case when $10='verified' then now() else null end, $11) returning id`, args)
  if (!row) throw notFound('That building')
  await audit(s.db, actorOf(user), id ? 'building.updated' : 'building.created', 'building', row.id, { exits: b.exits.length, floors: b.floors.length, verification: b.verification })
  await s.bus.emit('building.updated', { to: 'all' }, { id: row.id })
  return (await loadBuilding(s.db, row.id))!
}
export async function savePlan(s: Services, user: User, id: string, floor: string, body: unknown) {
  const b = await loadBuilding(s.db, id)
  if (!b) throw notFound('That building')
  if (!b.floors.some((f) => f.id === floor)) throw new HttpError(422, 'VALIDATION_ERROR', `Floor "${floor}" is not listed for this building.`)
  const type = Buffer.isBuffer(body) ? IMAGE.find(([, test]) => test(body))?.[0] : undefined
  if (!type) throw new HttpError(415, 'UNSUPPORTED_FILE', 'Upload a JPEG, PNG or WebP floor plan.')
  const data = body as Buffer
  await s.db.query(`insert into building_floor_plans(building_id, floor, content_type, byte_size, data, uploaded_by) values ($1,$2,$3,$4,$5,$6)
    on conflict (building_id, floor) do update set content_type=excluded.content_type, byte_size=excluded.byte_size, data=excluded.data, uploaded_by=excluded.uploaded_by, created_at=now()`, [id, floor, type, data.length, data, user.id])
  await audit(s.db, actorOf(user), 'building.plan_uploaded', 'building', id, { floor, bytes: data.length })
  return { floor, contentType: type, bytes: data.length }
}
export async function readPlan(s: Services, user: User, id: string, floor: string) {
  const [p] = await s.db.asUser(user.id, (q) => q.query<{ content_type: string; data: Uint8Array }>('select content_type, data from building_floor_plans where building_id=$1 and floor=$2', [id, floor]))
  if (!p) throw notFound('That floor plan')
  return p
}
