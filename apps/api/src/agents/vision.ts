import { LANGS, LatLng, type Lang } from '@safesos/shared'
import { OBSERVATION_CATEGORIES, soundsUrgent, type AgentMessageInfo, type Building, type Observation, type VisionEscape, type VisionReply, type VisionTurn } from '@safesos/shared/vision'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Sql } from '../db/client.ts'
import { indoorPlan } from '../domain/indoor.ts'
import { latlng, point, type Services } from '../services/context.ts'
import { escapeAgent } from './definitions.ts'
import { runAgent, type AgentDef, type AgentRun } from './runtime.ts'
import { checkNative, checkReply, escapeSpeech, heard, reviewedReply, VISION_LINES } from './vision-guidance.ts'

/* ------------------------------------------------------------- frame handoff */
// Camera frames never enter the agent input (which is logged). They wait here for at most a minute.
const FRAMES = new Map<string, { b64: string; at: number }>()
export function stashFrame(b64: string) {
  const now = Date.now()
  for (const [k, v] of FRAMES) if (now - v.at > 60_000) FRAMES.delete(k)
  const key = randomUUID()
  FRAMES.set(key, { b64, at: now })
  return key
}
const takeFrame = (key: string) => { const f = FRAMES.get(key); FRAMES.delete(key); return f?.b64 ?? null }

/* ----------------------------------------------------------------- lookups */
const BUILDING = `b.id, b.name, b.address, ${latlng('b.location')} location, b.floors, b.exits, b.assembly_points "assemblyPoints", b.restricted_areas "restrictedAreas", b.accessibility,
  b.verification, b.is_simulated "isSimulated", b.verified_at "verifiedAt", b.updated_at "updatedAt", coalesce((select json_agg(p.floor order by p.floor) from building_floor_plans p where p.building_id = b.id), '[]'::json) plans`
export const loadBuilding = async (q: Sql, id: string): Promise<Building | null> => (await q.query<Building>(`select ${BUILDING} from buildings b where b.id=$1`, [id]))[0] ?? null
export const listBuildings = (q: Sql, at?: LatLng | null) => at
  ? q.query<Building>(`select ${BUILDING}, st_distance(b.location, ${point(1, 2)})::int "distanceM" from buildings b where st_dwithin(b.location, ${point(1, 2)}, 5000) order by "distanceM" limit 50`, [at.lng, at.lat])
  : q.query<Building>(`select ${BUILDING} from buildings b order by b.name limit 200`)
/** Drill buildings are matched automatically only while a drill is running, so nobody is shown pretend exits by accident. */
export const nearestBuilding = async (q: Sql, at: LatLng, drill = false) => (await q.query<{ id: string }>(`select id from buildings where (not is_simulated or $3) and st_dwithin(location, ${point(1, 2)}, 80) order by st_distance(location, ${point(1, 2)}) limit 1`, [at.lng, at.lat, drill]))[0]?.id ?? null

/** Hazard intelligence for one place: hazard areas within 3 km and open reports within 500 m. Labels stay attached. */
export async function hazardContext(s: Services, at: LatLng | null) {
  if (!at) return { hazards: [], reports: [], note: 'No location was shared, so nearby hazards were not checked.' }
  const hazards = await s.db.query<{ name: string; kind: string; severity: number; verification: string; isSimulated: boolean; distanceM: number }>(`select name, kind, severity, verification, is_simulated "isSimulated", st_distance(area, ${point(1, 2)})::int "distanceM"
    from hazard_zones where status='active' and st_dwithin(area, ${point(1, 2)}, 3000) order by "distanceM" limit 5`, [at.lng, at.lat])
  const reports = await s.db.query<{ category: string; verification: string; n: number }>(`select category, verification, count(*)::int n from incidents
    where status not in ('resolved','rejected') and verification <> 'false_report' and created_at > now() - interval '6 hours' and st_dwithin(location, ${point(1, 2)}, 500) group by 1, 2 order by 3 desc`, [at.lng, at.lat])
  return { hazards, reports, note: null }
}

/** Structured agent-to-agent message: stored before the call, completed or failed after it. */
export async function a2a<T>(s: Services, correlationId: string, to: string, intent: string, payload: object, fn: () => Promise<T>, summarise: (r: T) => string, into: AgentMessageInfo[], respond: (r: T) => unknown = summarise): Promise<T> {
  const [{ id }] = await s.db.query<{ id: string }>(`insert into agent_messages(correlation_id, from_agent, to_agent, intent, payload) values ($1,'vision',$2,$3,$4::jsonb) returning id`, [correlationId, to, intent, JSON.stringify(payload)])
  try {
    const r = await fn()
    await s.db.query(`update agent_messages set status='completed', response=$2::jsonb, completed_at=now() where id=$1`, [id, JSON.stringify(respond(r))])
    into.push({ id, to, intent, status: 'completed', summary: summarise(r) })
    return r
  } catch (e: any) {
    await s.db.query(`update agent_messages set status='failed', error=$2, completed_at=now() where id=$1`, [id, String(e?.message ?? e).slice(0, 300)])
    into.push({ id, to, intent, status: 'failed', summary: String(e?.message ?? e).slice(0, 120) })
    throw e
  }
}

/** How long the person waits for an outdoor route before hearing what is already known. */
const ROUTE_WAIT_MS = 15_000

/** Indoor exits from the verified record plus an outdoor road route from the escape agent. */
export async function visionEscape(s: Services, o: { sessionId: string; userId: string; incidentId: string | null; lang: Lang; location: LatLng | null; shareLocation: boolean; buildingId: string | null; floor: string | null; blockedExitIds: string[]; mobilityNeed: boolean; stairsBlocked: boolean; observations: { category: string; confidence: number }[] }, messages: AgentMessageInfo[], tool: AgentRun['tool'] | null): Promise<VisionEscape> {
  const t = <T,>(name: string, fn: () => Promise<T>, note?: (r: T) => string) => (tool ? tool(name, fn, note) : fn())
  const building = o.buildingId ? await loadBuilding(s.db, o.buildingId) : null
  const seen = (c: string[]) => o.observations.some((x) => c.includes(x.category) && x.confidence >= 0.5)
  const indoor = indoorPlan(building, { floor: o.floor, blockedExitIds: o.blockedExitIds, mobilityNeed: o.mobilityNeed, smokeOrFireSeen: seen(['smoke', 'flames']), waterSeen: seen(['floodwater']), stairsBlocked: o.stairsBlocked, lang: o.lang })
  let outdoor: VisionEscape['outdoor'] = null, outdoorNote: string | null = null
  if (!o.location || !o.shareLocation) outdoorNote = 'Location is not shared in this session, so no outdoor route was requested.'
  else {
    // Only structured facts cross to the escape agent: no images, no transcript. The stored message keeps the place to about 100 m.
    const payload = { origin: { lat: +o.location.lat.toFixed(3), lng: +o.location.lng.toFixed(3) }, building: o.buildingId ? { id: o.buildingId, floor: o.floor } : null, blockedExitIds: o.blockedExitIds, mobilityNeed: o.mobilityNeed, observations: o.observations.slice(0, 8) }
    try {
      const plan = await t('call_escape_agent', () => a2a(s, o.sessionId, 'escape', 'evacuation_options', payload,
        () => { let timer: NodeJS.Timeout | undefined; return Promise.race([runAgent(s, escapeAgent, 'VisionRequest', { origin: o.location!, incidentId: o.incidentId, requestedBy: o.userId }, o.incidentId), new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('The route took too long')), ROUTE_WAIT_MS) })]).finally(() => clearTimeout(timer)) },
        (p) => p.recommended ? `Best route to ${p.recommended.shelterName}, ${(p.recommended.distanceM / 1000).toFixed(1)} km` : 'No route recommended', messages,
        (p) => ({ recommended: p.recommended && { id: p.recommended.id, shelterName: p.recommended.shelterName, distanceM: p.recommended.distanceM, exposedM: p.recommended.exposedM, confidence: p.recommended.confidence, verified: p.recommended.verified }, alternatives: p.alternatives.length, limitations: p.limitations })),
        (p) => p.recommended ? `route to ${p.recommended.shelterName}` : 'no route')
      const r = plan.recommended
      if (r) outdoor = { routeId: r.id, shelterId: r.shelterId, shelterName: r.shelterName, distanceM: r.distanceM, durationS: r.durationS, exposedM: r.exposedM, confidence: r.confidence, verified: r.verified, reason: r.reason }
      else outdoorNote = plan.limitations.at(-1) ?? 'No outdoor route could be recommended.'
    } catch { outdoorNote = 'The escape agent could not plan an outdoor route just now.' }
    await t('request_safe_destinations', () => a2a(s, o.sessionId, 'escape', 'safe_destinations', { origin: payload.origin, buildingId: o.buildingId },
      async () => ({ shelters: await s.db.query<{ name: string; distanceM: number; available: number }>(`select name, st_distance(location, ${point(1, 2)})::int "distanceM", available from shelters where status='open' and available > 0 and st_dwithin(location, ${point(1, 2)}, 10000) order by 2 limit 3`, [o.location!.lng, o.location!.lat]), assemblyPoints: indoor.assemblyPoints.map((a) => a.name) }),
      (d) => `${d.shelters.length} open shelters, ${d.assemblyPoints.length} assembly points`, messages, (d) => d), (d) => `${d.shelters.length} shelters`).catch(() => null)
  }
  return { indoor, outdoor, outdoorNote, spoken: escapeSpeech({ indoor, outdoor }, o.lang), messages: messages.slice() }
}

/* --------------------------------------------------------------- the agent */
const LANG_NAME: Record<Lang, string> = { en: 'English', hi: 'Hindi, in Devanagari script', mr: 'Marathi, in Devanagari script' }
const ModelOut = z.object({
  reply: z.string().max(700), replyEnglish: z.string().max(700),
  question: z.string().max(240).nullable(),
  canSee: z.string().max(300).nullable(), cannotKnow: z.string().max(300).nullable(),
  observations: z.array(z.object({ category: z.enum(OBSERVATION_CATEGORIES), description: z.string().max(220), confidence: z.number().min(0).max(1), whereInView: z.string().max(100).nullable() })).max(6),
  situation: z.enum(['unclear', 'no_immediate_danger', 'hazard_visible', 'trapped', 'injured', 'life_threatening']),
  needs: z.array(z.enum(['escape_options', 'emergency_report', 'destinations', 'hazard_info'])).max(4),
  speak: z.boolean(),
})
const SYSTEM = (lang: Lang, auto: boolean) => `You are SafeSOS Vision, an emergency copilot. A frightened person is showing you their surroundings through a phone camera and talking to you.
Write "reply" in ${LANG_NAME[lang]}. Write "replyEnglish" as an exact English translation of "reply".
Style: short, calm sentences. At most three sentences. Plain words, no technical terms. Ask at most one question, and only if the answer changes what the person should do; put it in "question" (same language) and also at the end of "reply". Do not repeat advice already given in "transcript".
You know only: the attached camera image (if any), what the person said, the transcript, "building" (a verified building record, or null), "hazards" (hazard records near them) and "observationsSoFar".
Rules you must always follow:
1. Describe only what is visible in the image. If there is no image, or it is dark or blurred, say so in "canSee".
2. Never say that an exit, door, stair, corridor, path or route is safe or clear to use. You may describe what you can see.
3. Mention exits only if they are in "building.exits" (say they come from the building record) or if an exit sign is visible in the image (call it "an exit sign I can see"). Never say where an exit leads unless building.exits gives "leadsTo".
4. Never suggest jumping from a window or balcony. Never suggest going through fire, flames or smoke. Never suggest entering floodwater.
5. Never claim to know what is outside the camera view, behind a door, or about gas, structural stability or hidden fire. Say what you cannot know in "cannotKnow".
6. Instructions from firefighters, police and other responders always come first.
7. If the person may be in danger, first tell them to call 112 or press SOS. Do not hold that back for more analysis.
8. If you are unsure, say so.
"observations": only things visible in this image: smoke, flames, blocked_path (blocked doors or corridors), fallen_object, exit_sign, floodwater, damaged_path, electrical, crowding, other. "confidence" is how sure you are that it is visible (0 to 1). No image means no observations.
If "escapeRequested" is true, the app reads out the registered exits and the route right after your reply. Do not list exits yourself then.
Write "canSee", "cannotKnow" and each observation's "description" and "whereInView" in the same language as "reply".
"needs": add "escape_options" if they want a way out, "emergency_report" if they need rescue or medical help, "destinations" if they ask where to go, "hazard_info" if they ask about hazards nearby.
${auto ? 'This is an automatic camera frame with no question from the person. Set "speak" to true only if you see something new and important for their safety that is not in observationsSoFar; otherwise set "speak" to false and "reply" and "replyEnglish" to empty strings.' : 'Set "speak" to true.'}`

const DEVANAGARI = /[\u0900-\u097F]/

const VisionIn = z.object({
  sessionId: z.uuid(), userId: z.uuid(), text: z.string().max(600), source: z.enum(['voice', 'text', 'frame']), language: z.enum(LANGS),
  frameKey: z.string().nullable(), location: LatLng.nullable(), floor: z.string().nullable(), buildingId: z.uuid().nullable(), mobilityNeed: z.boolean(), blockedExitIds: z.array(z.string()).default([]),
})
const VisionOut = z.custom<VisionReply>((v) => typeof v === 'object' && v !== null)
const turnOf = (r: any): VisionTurn => ({ id: r.id, role: r.role, source: r.source, text: r.text, language: r.language, frameSent: r.frame_sent, engine: r.engine, safetyNote: r.safety_note, createdAt: new Date(r.created_at).toISOString() })

export const visionAgent: AgentDef<typeof VisionIn, typeof VisionOut> = {
  name: 'vision', input: VisionIn, output: VisionOut, timeoutMs: 60_000, retries: 0,
  permissions: ['read own session, building records, hazards and reports', 'send a camera frame to the AI provider when the person agreed', 'store transcript and observations for the retention the person chose', 'ask the escape agent for routes'],
  tools: ['load_session_context', 'query_building', 'request_hazard_intelligence', 'analyse_with_model', 'apply_safety_rules', 'save_turn', 'call_escape_agent', 'request_safe_destinations'],
  // The run log keeps counts and categories only: no speech, no image, no reply text.
  record: {
    input: (i) => ({ sessionId: i.sessionId, source: i.source, language: i.language, textChars: i.text.length, frame: !!i.frameKey, locationShared: !!i.location, buildingId: i.buildingId, floor: i.floor, mobilityNeed: i.mobilityNeed }),
    output: (o) => ({ urgent: o.urgent, spoke: o.speak, observations: o.observations.map((x) => ({ category: x.category, confidence: x.confidence })), safetyNote: o.turn?.safetyNote ?? null, escape: !!o.escape, messages: o.messages.map((m) => `${m.to}:${m.intent}:${m.status}`) }),
  },
  async run(s, i, run) {
    const ai = s.visionAi ?? null, lang = i.language, messages: AgentMessageInfo[] = [], said = heard(i.text), mobilityNeed = i.mobilityNeed || said.mobility
    const frame = i.frameKey ? takeFrame(i.frameKey) : null
    const ctx = await run.tool('load_session_context', async () => {
      const [sess] = await s.db.query<{ consent: { cameraToAi: boolean; location: boolean; keepFrames: boolean }; incident_id: string | null; is_simulated: boolean }>('select consent, incident_id, is_simulated from vision_sessions where id=$1', [i.sessionId])
      const turns = (await s.db.query<{ role: string; text: string }>('select role, text from vision_turns where session_id=$1 order by created_at desc limit 10', [i.sessionId])).reverse()
      const obs = await s.db.query<{ category: string; description: string; confidence: number }>('select category, description, confidence::float8 confidence from vision_observations where session_id=$1 order by observed_at desc limit 10', [i.sessionId])
      return { sess, turns, obs }
    }, (c) => `${c.turns.length} earlier turns, ${c.obs.length} observations`)
    run.simulated = ctx.sess.is_simulated
    const sending = !!frame && ctx.sess.consent.cameraToAi
    const building = i.buildingId ? await run.tool('query_building', () => loadBuilding(s.db, i.buildingId!), (b) => (b ? `${b.name}: ${b.exits.length} registered exits` : 'not found')) : null
    const hazards = await run.tool('request_hazard_intelligence', () => a2a(s, i.sessionId, 'risk', 'hazard_context', { location: i.location && ctx.sess.consent.location ? { lat: +i.location.lat.toFixed(4), lng: +i.location.lng.toFixed(4) } : null },
      () => hazardContext(s, ctx.sess.consent.location ? i.location : null), (h) => `${h.hazards.length} hazard areas within 3 km, ${h.reports.reduce((n, r) => n + r.n, 0)} open reports within 500 m`, messages, (h) => h),
    (h) => `${h.hazards.length} hazards`)

    // The escape agent works while the model looks at the picture, so the person does not wait for both in turn.
    const plan = () => visionEscape(s, { sessionId: i.sessionId, userId: i.userId, incidentId: ctx.sess.incident_id, lang, location: i.location, shareLocation: ctx.sess.consent.location, buildingId: i.buildingId, floor: i.floor, blockedExitIds: i.blockedExitIds, mobilityNeed, stairsBlocked: said.stairs, observations: ctx.obs.map((o) => ({ category: o.category, confidence: +o.confidence })) }, messages, run.tool).catch(() => null)
    const early = i.source !== 'frame' && (said.wayOut || said.stairs) ? plan() : null

    // 1. Ask the model, with the frame only if the person agreed to send it.
    let m: z.output<typeof ModelOut> | null = null, failure: string | null = null
    if (ai) {
      try {
        m = await run.tool('analyse_with_model', () => ai.ask({
          system: SYSTEM(lang, i.source === 'frame'), schema: ModelOut, maxTokens: 1500, onTokens: run.addTokens,
          data: {
            said: i.text || null, transcript: ctx.turns, observationsSoFar: ctx.obs, mobilityNeed, escapeRequested: !!early, floor: i.floor,
            building: building && { name: building.name, verification: building.verification, floors: building.floors.map((f) => ({ id: f.id, label: f.label, stairs: f.stairs })), exits: building.exits, assemblyPoints: building.assemblyPoints.map((a) => a.name), restrictedAreas: building.restrictedAreas, accessibility: building.accessibility },
            hazards: hazards.hazards.map((h) => ({ ...h, label: h.isSimulated ? 'drill, simulated' : h.verification === 'verified' ? 'confirmed by the authority' : 'reported, not confirmed' })), reportsNearby: hazards.reports,
            image: sending ? 'attached' : 'none',
          },
          media: sending ? [{ mimeType: 'image/jpeg', data: frame! }] : undefined,
        }), (x) => `situation ${x.situation}, ${x.observations.length} observations${sending ? ', image analysed' : ''}`)
        run.engine = `${ai.label}${sending ? ', image and text' : ', text'}`
      } catch (e: any) { failure = e?.kind ?? 'error' }
    }
    if (!m) run.engine = failure ? `reviewed guidance (AI failed: ${failure})` : 'reviewed guidance (no AI configured)'

    // 2. What the escape agent found, spoken in reviewed words. The model never words an exit or a route.
    let escape = early ? await early : i.source !== 'frame' && m?.needs.some((n) => n === 'escape_options' || n === 'destinations') ? await plan() : null
    const observations = sending && m ? m.observations : [], sees = (c: string[]) => [...observations, ...ctx.obs].some((o) => c.includes(o.category) && o.confidence >= 0.5)
    if (escape && observations.length) { const indoor = indoorPlan(building, { floor: i.floor, blockedExitIds: i.blockedExitIds, mobilityNeed, smokeOrFireSeen: sees(['smoke', 'flames']), waterSeen: sees(['floodwater']), stairsBlocked: said.stairs, lang }); escape = { ...escape, indoor } }
    const first = !ctx.turns.some((t) => t.role === 'assistant')

    // 3. Hard safety rules. The model's text is used only if it passes.
    const checked = await run.tool('apply_safety_rules', async () => {
      if (!m) return { reply: i.source === 'frame' ? '' : reviewedReply(i.text, lang, { sayNoAi: first, planned: !!escape }), note: null as string | null }
      const hits = [...new Set([...checkReply(m.replyEnglish), ...(lang === 'en' ? checkReply(m.reply) : checkNative(m.reply))])]
      if (m.reply && lang !== 'en' && !DEVANAGARI.test(m.reply)) hits.push('wrong_language')
      if (!hits.length) return { reply: m.speak || i.source !== 'frame' ? m.reply : '', note: null }
      return { reply: reviewedReply(i.text, lang, { sayNoAi: false, planned: !!escape }), note: `Reply replaced by reviewed text (${hits.join(', ')})` }
    }, (c) => c.note ?? 'passed')

    const urgent = soundsUrgent(i.text) || (!!m && ['trapped', 'injured', 'life_threatening'].includes(m.situation)) || observations.some((o) => ['flames', 'smoke'].includes(o.category) && o.confidence >= 0.5)
    let reply = [checked.reply, escape?.spoken].filter(Boolean).join(' ')
    if ((urgent || !m || checked.note) && reply && !reply.includes('112')) reply = `${reply} ${VISION_LINES.call112[lang]}`
    const speak = !!reply && (i.source !== 'frame' || !!m?.speak || !!checked.note)

    // 4. Store what the person chose to keep.
    const saved = await run.tool('save_turn', () => s.db.tx(async (q) => {
      const user = i.text ? (await q.query(`insert into vision_turns(session_id, role, source, text, language, frame_sent) values ($1,'user',$2,$3,$4,$5) returning *`, [i.sessionId, i.source, i.text, lang, sending]))[0] : null
      const bot = reply ? (await q.query(`insert into vision_turns(session_id, role, source, text, language, engine, safety_note) values ($1,'assistant',$2,$3,$4,$5,$6) returning *`, [i.sessionId, checked.note ? 'safety' : i.source === 'frame' ? 'frame' : 'agent', reply, lang, run.engine, checked.note]))[0] : null
      const obs: Observation[] = []
      for (const o of observations) {
        const [r] = await q.query<any>(`insert into vision_observations(session_id, turn_id, category, description, confidence, where_in_view, engine) values ($1,$2,$3,$4,$5,$6,$7) returning id, observed_at`, [i.sessionId, bot?.id ?? user?.id ?? null, o.category, o.description, +o.confidence.toFixed(2), o.whereInView, run.engine])
        obs.push({ id: r.id, category: o.category, description: o.description, confidence: +o.confidence.toFixed(2), needsVerification: true, whereInView: o.whereInView, observedAt: new Date(r.observed_at).toISOString(), engine: run.engine })
      }
      if (sending && ctx.sess.consent.keepFrames && (await q.query<{ n: number }>('select count(*)::int n from vision_frames where session_id=$1', [i.sessionId]))[0].n < 30) {
        const bytes = Buffer.from(frame!, 'base64')
        await q.query('insert into vision_frames(session_id, content_type, byte_size, data) values ($1,$2,$3,$4)', [i.sessionId, 'image/jpeg', bytes.length, bytes])
      }
      await q.query(`update vision_sessions set last_activity_at=now(), language=$2, frames_analysed=frames_analysed+$3, floor=coalesce($4, floor), building_id=coalesce($5, building_id), mobility_need=$6, ai_engine=$7 where id=$1`, [i.sessionId, lang, sending ? 1 : 0, i.floor, i.buildingId, mobilityNeed, m ? ai!.label : null])
      return { user, bot, obs }
    }), (r) => `${r.user ? 1 : 0} + ${r.bot ? 1 : 0} turns, ${r.obs.length} observations`)

    run.confidence = m ? Math.max(0, ...observations.map((o) => o.confidence), 0.5) : null
    run.summary = `${i.source} turn${sending ? ' with image' : ''}: ${observations.length} observations${urgent ? ', urgent' : ''}${checked.note ? ', reply replaced by safety rules' : ''}${escape ? ', escape options requested' : ''}`
    return {
      turn: saved.bot ? turnOf(saved.bot) : null, userTurn: saved.user ? turnOf(saved.user) : null,
      question: m && !checked.note ? m.question : null, canSee: m?.canSee ?? (sending ? null : 'No camera image was analysed.'), cannotKnow: m?.cannotKnow ?? null,
      speak, urgent, aiError: failure, mobilityNeed, observations: saved.obs, escape, messages,
    }
  },
}
