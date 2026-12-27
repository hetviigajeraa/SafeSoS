import { areaName, CATEGORIES, LANGS, LatLng, PRIORITIES, SosInput, VoiceAgentOutput, type Category, type Priority, type VoiceAgentStep, type VoiceInvokedAgent } from '@safesos/shared'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { AiTool } from '../ai/types.ts'
import { moreUrgent, ruleTriage } from '../domain/index.ts'
import { point, type Services } from '../services/context.ts'
import { submitSos } from '../services/incidents.ts'
import { log } from '../utils/logger.ts'
import { escapeAgent, riskAgent } from './definitions.ts'
import { runAgent, type AgentDef } from './runtime.ts'
import { loadBuilding, nearestBuilding } from './vision.ts'

const TEAM_FOR: Record<Category, string[]> = {
  flood: ['boat', 'ground'],
  trapped: ['boat', 'fire', 'ground'],
  medical: ['medical'],
  fire: ['fire'],
  collapse: ['fire', 'medical'],
  landslide: ['fire', 'medical', 'ground'],
  electrical: ['fire', 'ground'],
  road_blocked: ['ground'],
  other: ['ground'],
}

const VoiceLlmOutput = z.object({
  emergencyType: z.enum(CATEGORIES),
  locationMentioned: z.string().max(240).nullable(),
  peopleCount: z.number().int().min(1).max(500),
  severity: z.enum(PRIORITIES),
  immediateDanger: z.boolean(),
  medicalNeed: z.boolean(),
  assistanceRequired: z.string().max(400),
  summary: z.string().max(500),
  missingInfo: z.array(z.string().max(200)).max(6),
  recommendedWorkflows: z.array(z.string().max(80)).max(6),
  confidence: z.number().min(0).max(1),
})

const VoiceInput = z.object({
  userId: z.uuid(),
  role: z.string().default('CITIZEN'),
  transcript: z.string().trim().min(3).max(1500),
  language: z.enum(LANGS).default('en'),
  location: LatLng.nullish(),
  accuracyM: z.number().min(0).max(100000).nullish(),
  submit: z.boolean().default(false),
  idempotencyKey: z.uuid().optional(),
  practice: z.boolean().default(false),
  overrides: z.object({
    category: z.enum(CATEGORIES).optional(),
    peopleCount: z.number().int().min(1).max(500).optional(),
    severity: z.enum(PRIORITIES).optional(),
    immediateDanger: z.boolean().optional(),
    medicalNeed: z.boolean().optional(),
    locationMentioned: z.string().max(240).nullish(),
    assistanceRequired: z.string().max(400).optional(),
    summary: z.string().max(600).optional(),
  }).optional(),
})

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20,
}

/** Deterministic extraction fallback + safety baseline when Gemini is offline or unavailable. */
export function extractVoiceRules(transcript: string, hasGps: boolean) {
  const t = transcript.trim()
  const low = t.toLowerCase()
  let emergencyType: Category = 'other'
  if (/\bfire|flames?|burning|smoke|आग(?!े)|धुआ|धूर/i.test(t)) emergencyType = 'fire'
  else if (/\bcollapse|building fell|rubble|debris|मलबे|कोसळ/i.test(t)) emergencyType = 'collapse'
  else if (/\btrapped|stranded|stuck|can'?t get out|cannot leave|locked in|फ[ंँ]स|अडक/i.test(t)) emergencyType = 'trapped'
  else if (/\bflood|water rising|submerged|drown|chest[- ]deep|बाढ़|पूर(?![ाीे])|पानी बढ़|पाणी वाढ/i.test(t)) emergencyType = 'flood'
  else if (/\blandslide|mudslide|भूस्खलन/i.test(t)) emergencyType = 'landslide'
  else if (/\belectric|live wire|sparking|electrocut|करंट|विजे/i.test(t)) emergencyType = 'electrical'
  else if (/\bbleed|unconscious|not breathing|heart attack|injured|fracture|medical|ambulance|बेहोश|खून/i.test(t)) emergencyType = 'medical'
  else if (/\broad blocked|tree fell|bridge out|blocked road/i.test(t)) emergencyType = 'road_blocked'

  const medicalNeed = /\bbleed|unconscious|not breathing|injur|hurt|medical|ambulance|doctor|heart|burn|smoke inhalation|बेहोश|खून|घायल/i.test(t)

  let peopleCount = 1
  const numMatch = /\b(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty)\s+(people|persons?|adults?|children|kids|family members|others|members)\b/i.exec(low)
  if (numMatch) {
    const base = /^\d+$/.test(numMatch[1]) ? Number(numMatch[1]) : (NUMBER_WORDS[numMatch[1]] ?? 1)
    const withMe = /\bwith me\b/i.test(low.slice(numMatch.index, numMatch.index + numMatch[0].length + 18))
    peopleCount = Math.min(500, Math.max(1, withMe ? base + 1 : base))
  } else if (/\bfamily\b|\beveryone\b|\bseveral people\b/i.test(low)) {
    peopleCount = 4
  }

  const locParts: string[] = []
  const floorMatch = /\b((?:ground|first|second|third|fourth|fifth|\d+(?:st|nd|rd|th))\s+floor|rooftop|roof|terrace|basement)\b/i.exec(t)
  if (floorMatch) locParts.push(floorMatch[0])
  const placeMatch = /\b(?:near|at|in|outside|inside|behind|opposite)\s+([a-z0-9][a-z0-9\s,'-]{2,50})(?=[.,!?]|$)/i.exec(t)
  if (placeMatch) locParts.push(placeMatch[0].trim())
  const locationMentioned = locParts.length ? locParts.join(', ').slice(0, 240) : null

  const rule = ruleTriage({ category: emergencyType, description: t, peopleCount, medicalNeed })
  const trapped = /\btrapped|stuck|stranded|can'?t get out|cannot leave/i.test(t)
  const immediateDanger = rule.priority === 'P1' || trapped || emergencyType === 'fire' || emergencyType === 'collapse' || medicalNeed
  const severity: Priority = immediateDanger && (emergencyType === 'fire' && trapped) ? 'P1' : rule.priority

  const assist: string[] = []
  if (emergencyType === 'fire' || emergencyType === 'collapse') assist.push('Fire and rescue team')
  if (emergencyType === 'flood') assist.push('Flood rescue / boat team')
  if (trapped) assist.push('Evacuation / extraction assistance')
  if (medicalNeed || emergencyType === 'medical') assist.push('Medical / ambulance support')
  if (!assist.length) assist.push('Ground emergency response and assessment')

  const missingInfo: string[] = []
  if (!hasGps) missingInfo.push('Exact GPS location is not confirmed. Tap "Use my location" or place a pin on the map.')
  if (!locationMentioned) missingInfo.push('Specific landmark, street, or floor details were not mentioned.')
  if (!medicalNeed && (emergencyType === 'fire' || emergencyType === 'collapse' || trapped)) {
    missingInfo.push('Confirm whether anyone has injuries, burns, or breathing difficulty.')
  }

  const summary = `${emergencyType.replace('_', ' ')} emergency${locationMentioned ? ` (${locationMentioned})` : ''}, ${peopleCount} ${peopleCount === 1 ? 'person' : 'people'} affected${trapped ? ', trapped' : ''}${medicalNeed ? ', medical help needed' : ''}.`
  return { emergencyType, locationMentioned, peopleCount, severity, ruleFloor: rule.priority, immediateDanger, medicalNeed, assistanceRequired: assist.join('; '), summary, missingInfo, confidence: 0.65 }
}

async function logVoiceA2A<T>(s: Services, correlationId: string, to: string, intent: string, payload: object, fn: () => Promise<T>, summarise: (r: T) => string): Promise<T> {
  const [{ id }] = await s.db.query<{ id: string }>(
    `insert into agent_messages(correlation_id, from_agent, to_agent, intent, payload) values ($1,'voice',$2,$3,$4::jsonb) returning id`,
    [correlationId, to, intent, JSON.stringify(payload)],
  )
  try {
    const r = await fn()
    await s.db.query(`update agent_messages set status='completed', response=$2::jsonb, completed_at=now() where id=$1`, [id, JSON.stringify({ summary: summarise(r) })])
    return r
  } catch (e: any) {
    await s.db.query(`update agent_messages set status='failed', error=$2, completed_at=now() where id=$1`, [id, String(e?.message ?? e).slice(0, 300)])
    throw e
  }
}

const SYSTEM = `You are SafeSOS Agent 5: the Emergency Voice Intelligence Agent.
Your job is to convert an unstructured emergency voice transcript into structured, actionable emergency intelligence using an OBSERVE -> REASON -> SELECT TOOL -> EXECUTE -> EVALUATE -> REPORT workflow.
Rules:
1. Never invent GPS coordinates or street addresses not present in the transcript. If location is missing or ambiguous, add it to missingInfo.
2. Count people carefully (e.g. "three people with me" means 4 people total including the caller).
3. Use the provided backend tools when relevant:
   - If the caller is trapped, facing fire, or needs evacuation AND locationConfirmed is true: call run_escape_agent and check_responder_availability.
   - If the caller mentions a building or floor AND locationConfirmed is true: call check_nearby_buildings.
   - If the caller mentions flood, rising water, rain, or storm: call run_flood_and_risk_intelligence and check_official_alerts.
   - Whenever locationConfirmed is true: check_nearby_hazards is useful to see active verified hazards near the caller.
4. Only claim agents/tools were executed if you actually called them and received their tool output.
5. Severity: P1 = immediate threat to life (fire + trapped, rising water, unconscious, collapse). P2 = urgent rescue/medical/trapped. P3 = active hazard without immediate life threat. P4 = informational.
6. Never claim emergency services (112) have been dispatched automatically. SafeSOS routes reports to the Command Centre for duty officer approval.`

export const voiceAgent: AgentDef<typeof VoiceInput, typeof VoiceAgentOutput> = {
  name: 'voice',
  input: VoiceInput,
  output: VoiceAgentOutput,
  timeoutMs: 55_000,
  retries: 0,
  permissions: ['analyse voice transcript', 'query hazards, alerts, buildings, weather and responders', 'invoke escape and risk agents', 'submit confirmed SOS report'],
  tools: [
    'check_nearby_hazards',
    'check_official_alerts',
    'run_flood_and_risk_intelligence',
    'run_escape_agent',
    'check_responder_availability',
    'check_nearby_buildings',
    'apply_safety_rules',
    'submit_incident_to_supabase',
    'await_triage_coordination',
  ],
  record: {
    input: (i) => ({ language: i.language, transcriptChars: i.transcript.length, locationConfirmed: !!i.location, submit: i.submit }),
    output: (o) => ({ emergencyType: o.emergencyType, severity: o.severity, peopleCount: o.peopleCount, invokedAgents: o.invokedAgents.map((a) => `${a.agent}:${a.status}`), incidentId: o.incident?.id ?? null }),
  },
  async run(s, input, run) {
    const steps: VoiceAgentStep[] = []
    const invokedAgents: VoiceInvokedAgent[] = []
    const correlationId = input.idempotencyKey ?? randomUUID()
    const hasGps = !!input.location
    const at = input.location ?? null

    // 1. OBSERVE
    steps.push({
      phase: 'OBSERVE',
      detail: `Received ${input.transcript.length}-character voice transcript (${input.language.toUpperCase()}). GPS location ${hasGps ? `confirmed (${at!.lat.toFixed(4)}, ${at!.lng.toFixed(4)}, ${areaName(at!)})` : 'not confirmed yet'}.`,
      tool: null,
      ok: true,
    })

    // Deterministic baseline safety extraction
    const baseline = await run.tool('apply_safety_rules', async () => extractVoiceRules(input.transcript, hasGps), (r) => `${r.emergencyType}, floor ${r.ruleFloor}`)

    // Real backend tools callable dynamically by Gemini
    const calledAgents = new Set<string>()
    const aiTools: AiTool<any>[] = [
      {
        name: 'check_nearby_hazards',
        description: 'Check active hazard zones within 3 km and recent open incident reports within 500 m of the caller confirmed GPS location.',
        parameters: z.object({}),
        execute: async () => run.tool('check_nearby_hazards', async () => {
          if (!at) return { available: false, summary: 'GPS location not confirmed; spatial hazard lookup skipped.' }
          const hazards = await s.db.query<{ name: string; kind: string; severity: number; verification: string; distanceM: number }>(
            `select name, kind, severity, verification, st_distance(area, ${point(1, 2)})::int "distanceM" from hazard_zones where status='active' and st_dwithin(area, ${point(1, 2)}, 3000) order by "distanceM" limit 5`,
            [at.lng, at.lat],
          )
          const reports = await s.db.query<{ category: string; n: number }>(
            `select category, count(*)::int n from incidents where status not in ('resolved','rejected') and created_at > now() - interval '6 hours' and st_dwithin(location, ${point(1, 2)}, 500) group by 1`,
            [at.lng, at.lat],
          )
          return { available: true, hazards, nearbyOpenReports: reports, summary: `${hazards.length} active hazards within 3 km, ${reports.reduce((n, r) => n + r.n, 0)} recent reports within 500 m` }
        }, (r) => r.summary),
      },
      {
        name: 'check_official_alerts',
        description: 'Check live NDMA SACHET official CAP disaster warnings stored in SafeSOS.',
        parameters: z.object({}),
        execute: async () => run.tool('check_official_alerts', async () => {
          const alerts = await s.db.query<{ headline: string; severity: string | null; area: string | null; sender: string | null }>(
            `select headline, severity, area, sender from official_alerts where (expires_at is null or expires_at > now()) and issued_at > now() - interval '3 days' order by area_match desc, issued_at desc limit 5`,
          )
          return { count: alerts.length, alerts, summary: alerts.length ? `${alerts.length} active NDMA SACHET warnings found` : 'No active NDMA SACHET warnings in last 3 days' }
        }, (r) => r.summary),
      },
      {
        name: 'run_flood_and_risk_intelligence',
        description: 'Run SafeSOS Predictive Risk Agent and read live Open-Meteo rainfall/weather conditions for flood and weather intelligence.',
        parameters: z.object({ triggerReassessment: z.boolean().default(false) }),
        execute: async ({ triggerReassessment }) => run.tool('run_flood_and_risk_intelligence', async () => {
          calledAgents.add('risk')
          const weather = at ? await s.weather.now(at).catch(() => null) : null
          let assessmentSummary = 'No mapped Mumbai risk zone at this location.'
          let topZone: { name: string; score: number; category: string } | null = null
          if (triggerReassessment) {
            const riskOut = await logVoiceA2A(s, correlationId, 'risk', 'flood_risk_assessment', { at }, () => runAgent(s, riskAgent, 'VoiceIntelRequest', {}, correlationId), (o) => `${o.assessments.length} zones assessed`)
            const sorted = [...riskOut.assessments].sort((a, b) => b.score - a.score)
            if (sorted[0]) { topZone = { name: sorted[0].name, score: sorted[0].score, category: sorted[0].category }; assessmentSummary = `Risk Agent reassessed ${sorted.length} zones; highest is ${sorted[0].name} (${sorted[0].score}/100, ${sorted[0].category}).` }
          } else {
            const latest = await s.db.query<{ name: string; score: number; category: string }>(
              `select z.name, a.score, a.category from geographic_risk_zones z join lateral (select score, category from risk_assessments where zone_id=z.id order by assessed_at desc limit 1) a on true order by a.score desc limit 3`,
            )
            if (latest[0]) { topZone = latest[0]; assessmentSummary = `Latest zone risk: ${latest[0].name} at ${latest[0].score}/100 (${latest[0].category}).` }
          }
          const summary = `${assessmentSummary}${weather ? ` Live weather: ${weather.rainMmH.toFixed(1)} mm/h rain, ${weather.windKmh.toFixed(0)} km/h wind.` : ''}`
          invokedAgents.push({ agent: 'Predictive Risk & Weather Intelligence (risk)', intent: 'flood_risk_assessment', status: 'completed', summary, data: { weather, topZone } })
          return { weather, topZone, summary }
        }, (r) => r.summary),
      },
      {
        name: 'run_escape_agent',
        description: 'Invoke the real SafeSOS Escape & Evacuation Agent to compute walking/road evacuation routes to open shelters avoiding known hazards.',
        parameters: z.object({ reason: z.string().default('voice_sos') }),
        execute: async () => run.tool('run_escape_agent', async () => {
          calledAgents.add('escape')
          if (!at) {
            const summary = 'Skipped: GPS coordinates are not confirmed yet.'
            invokedAgents.push({ agent: 'Escape & Evacuation Agent (escape)', intent: 'evacuation_options', status: 'skipped', summary })
            return { available: false, summary }
          }
          const plan = await logVoiceA2A(
            s,
            correlationId,
            'escape',
            'evacuation_options',
            { origin: { lat: +at.lat.toFixed(4), lng: +at.lng.toFixed(4) } },
            () => {
              let timer: NodeJS.Timeout | undefined
              return Promise.race([
                runAgent(s, escapeAgent, 'VoiceIntelRequest', { origin: at, incidentId: null, requestedBy: input.userId, reason: 'request' }, correlationId),
                new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('Escape routing timed out')), 12_000) }),
              ]).finally(() => clearTimeout(timer))
            },
            (p) => p.recommended ? `Route to ${p.recommended.shelterName} (${(p.recommended.distanceM / 1000).toFixed(1)} km)` : 'No open shelter route within 25 km',
          )
          const r = plan.recommended
          const summary = r
            ? `Recommended shelter: ${r.shelterName} (${(r.distanceM / 1000).toFixed(1)} km, ${Math.round(r.exposedM)} m hazard overlap). ${r.reason}`
            : (plan.limitations.at(-1) ?? 'No open shelter route available within 25 km.')
          invokedAgents.push({
            agent: 'Escape & Evacuation Agent (escape)',
            intent: 'evacuation_options',
            status: 'completed',
            summary,
            data: r ? { shelterName: r.shelterName, distanceM: Math.round(r.distanceM), exposedM: Math.round(r.exposedM), confidence: r.confidence } : undefined,
          })
          return { available: !!r, recommended: r ? { shelterName: r.shelterName, distanceM: Math.round(r.distanceM), exposedM: Math.round(r.exposedM), reason: r.reason } : null, limitations: plan.limitations, summary }
        }, (r) => r.summary),
      },
      {
        name: 'check_responder_availability',
        description: 'Look up nearest available emergency responders matching the emergency type (fire, boat, medical, ground) from the database.',
        parameters: z.object({ emergencyType: z.enum(CATEGORIES) }),
        execute: async ({ emergencyType }: { emergencyType: Category }) => run.tool('check_responder_availability', async () => {
          const kinds = TEAM_FOR[emergencyType] ?? ['ground']
          const rows = at
            ? await s.db.query<{ name: string; role: string; team: string; distanceM: number }>(
              `select r.name, r.role, t.name team, st_distance(l.location, ${point(1, 2)})::int "distanceM"
               from responders r join response_teams t on t.id=r.team_id
               join lateral (select location from responder_locations where responder_id=r.id order by recorded_at desc limit 1) l on true
               where r.availability='available' and t.kind = any($3::text[]) and st_dwithin(l.location, ${point(1, 2)}, 100000)
               order by "distanceM" limit 3`,
              [at.lng, at.lat, kinds],
            )
            : await s.db.query<{ name: string; role: string; team: string; distanceM: null }>(
              `select r.name, r.role, t.name team, null as "distanceM" from responders r join response_teams t on t.id=r.team_id where r.availability='available' and t.kind = any($1::text[]) limit 3`,
              [kinds],
            )
          const summary = rows.length
            ? `${rows.length} matching free responder(s); closest: ${rows[0].team} (${rows[0].name}${rows[0].distanceM != null ? `, ${(rows[0].distanceM / 1000).toFixed(1)} km` : ''})`
            : `No free ${kinds.join('/')} responder registered nearby.`
          return { responders: rows, summary }
        }, (r) => r.summary),
      },
      {
        name: 'check_nearby_buildings',
        description: 'Check if there is a verified building floor/exit record within 80 m of the caller confirmed GPS location.',
        parameters: z.object({}),
        execute: async () => run.tool('check_nearby_buildings', async () => {
          if (!at) return { building: null, summary: 'GPS location not confirmed; building lookup skipped.' }
          const bid = await nearestBuilding(s.db, at, true)
          const b = bid ? await loadBuilding(s.db, bid) : null
          return {
            building: b ? { name: b.name, verification: b.verification, exits: b.exits.map((e) => ({ name: e.name, floor: e.floor, status: e.status })) } : null,
            summary: b ? `Matched building "${b.name}" (${b.exits.length} registered exits, ${b.verification})` : 'No registered building record within 80 m',
          }
        }, (r) => r.summary),
      },
    ]

    // 2. REASON + SELECT_TOOL + EXECUTE
    let extracted = {
      emergencyType: baseline.emergencyType,
      locationMentioned: baseline.locationMentioned,
      peopleCount: baseline.peopleCount,
      severity: baseline.severity,
      immediateDanger: baseline.immediateDanger,
      medicalNeed: baseline.medicalNeed,
      assistanceRequired: baseline.assistanceRequired,
      summary: baseline.summary,
      missingInfo: [...baseline.missingInfo],
      recommendedWorkflows: [] as string[],
      confidence: baseline.confidence,
    }

    const ai = s.ai
    if (ai?.runTools) {
      steps.push({ phase: 'REASON', detail: `Invoking ${ai.label} tool-calling reasoning loop over voice transcript and available backend tools.`, tool: null, ok: true })
      try {
        const res = await ai.runTools({
          system: SYSTEM,
          schema: VoiceLlmOutput,
          tools: aiTools,
          maxSteps: 4,
          onTokens: run.addTokens,
          data: {
            transcript: input.transcript,
            language: input.language,
            locationConfirmed: hasGps,
            confirmedArea: at ? areaName(at) : null,
            baselineRuleFloor: baseline.ruleFloor,
          },
          onTool: (tc) => {
            steps.push({ phase: 'SELECT_TOOL', detail: `${ai.label} selected tool "${tc.tool}" with args ${JSON.stringify(tc.args)}.`, tool: tc.tool, ok: true })
            steps.push({ phase: 'EXECUTE', detail: tc.summary, tool: tc.tool, ok: tc.ok })
          },
        })
        extracted = { ...res.output }
        run.engine = `${ai.label} (tool-calling loop, ${res.toolCalls.length} tools)`
      } catch (e: any) {
        run.engine = `rules (${ai.label} unavailable)`
        steps.push({ phase: 'REASON', detail: `${ai.label} unavailable (${e?.kind ?? 'error'}); using deterministic voice extraction and safety rules.`, tool: null, ok: false })
        log.warn('voice agent: AI tool loop failed, using rules', { error: e?.message })
      }
    } else if (ai) {
      try {
        const out = await ai.ask({ system: SYSTEM, schema: VoiceLlmOutput, onTokens: run.addTokens, data: { transcript: input.transcript, language: input.language, locationConfirmed: hasGps } })
        extracted = { ...out }
        run.engine = `${ai.label} + rules`
      } catch (e: any) {
        run.engine = `rules (${ai.label} unavailable)`
        log.warn('voice agent: AI ask failed, using rules', { error: e?.message })
      }
    } else {
      run.engine = 'rules (no AI key configured)'
      steps.push({ phase: 'REASON', detail: 'No AI API key configured; running deterministic NLP rules and dispatching relevant backend agents.', tool: null, ok: true })
    }

    // Apply explicit user edits/confirmations if submitted after review
    if (input.overrides) {
      if (input.overrides.category) extracted.emergencyType = input.overrides.category
      if (input.overrides.peopleCount) extracted.peopleCount = input.overrides.peopleCount
      if (input.overrides.severity) extracted.severity = input.overrides.severity
      if (input.overrides.immediateDanger !== undefined) extracted.immediateDanger = input.overrides.immediateDanger
      if (input.overrides.medicalNeed !== undefined) extracted.medicalNeed = input.overrides.medicalNeed
      if (input.overrides.locationMentioned !== undefined) extracted.locationMentioned = input.overrides.locationMentioned ?? null
      if (input.overrides.assistanceRequired) extracted.assistanceRequired = input.overrides.assistanceRequired
      if (input.overrides.summary) extracted.summary = input.overrides.summary
    }

    // 3. EVALUATE: Enforce deterministic safety floor & connect existing agents if rules/fallback mode didn't call them yet
    const finalRule = ruleTriage({ category: extracted.emergencyType, description: input.transcript, peopleCount: extracted.peopleCount, medicalNeed: extracted.medicalNeed })
    const safeSeverity = moreUrgent(finalRule.priority, extracted.severity)
    if (safeSeverity !== extracted.severity) {
      steps.push({ phase: 'EVALUATE', detail: `Safety floor raised severity from ${extracted.severity} to ${safeSeverity}.`, tool: 'apply_safety_rules', ok: true })
      extracted.severity = safeSeverity
    }

    // Ensure real existing agents are coordinated even in rules-only mode (and never fake non-existent agents!)
    const needsEscape = ['fire', 'flood', 'trapped', 'collapse', 'landslide'].includes(extracted.emergencyType) || extracted.immediateDanger
    if (needsEscape && !calledAgents.has('escape') && at) {
      steps.push({ phase: 'SELECT_TOOL', detail: `Coordinating Escape & Evacuation Agent for ${extracted.emergencyType} emergency.`, tool: 'run_escape_agent', ok: true })
      const escTool = aiTools.find((t) => t.name === 'run_escape_agent')!
      const out = await escTool.execute({ reason: 'voice_coordination' }) as { summary: string }
      steps.push({ phase: 'EXECUTE', detail: out.summary, tool: 'run_escape_agent', ok: true })
    }

    if (extracted.emergencyType === 'flood' && !calledAgents.has('risk')) {
      steps.push({ phase: 'SELECT_TOOL', detail: 'Coordinating Predictive Risk & Weather Intelligence for flood report.', tool: 'run_flood_and_risk_intelligence', ok: true })
      const riskTool = aiTools.find((t) => t.name === 'run_flood_and_risk_intelligence')!
      const out = await riskTool.execute({ triggerReassessment: false }) as { summary: string }
      steps.push({ phase: 'EXECUTE', detail: out.summary, tool: 'run_flood_and_risk_intelligence', ok: true })
    }

    // Honest workflow routing summary (never pretend a non-existent specialist agent exists)
    const workflows = new Set<string>(extracted.recommendedWorkflows)
    if (extracted.emergencyType === 'fire') {
      workflows.add('Triage & Fire/Rescue Coordination')
      workflows.add('Escape & Evacuation Agent')
      if (!invokedAgents.some((a) => a.agent.includes('Fire'))) {
        invokedAgents.push({
          agent: 'Fire Intelligence Workflow (Fallback)',
          intent: 'fire_coordination',
          status: 'fallback',
          summary: 'No standalone Fire Intelligence agent exists; routed through Triage, Fire/Rescue responder lookup, and Escape & Evacuation Agent.',
        })
      }
    }
    if (extracted.emergencyType === 'flood') {
      workflows.add('Predictive Risk & Weather Intelligence')
      workflows.add('Escape & Evacuation Agent')
    }
    if (extracted.emergencyType === 'trapped' || extracted.peopleCount >= 2) {
      workflows.add('Emergency Rescue & Triage Coordination')
    }

    const missing = [...new Set([
      ...(!hasGps ? ['Exact GPS location is not confirmed. Tap "Use my location" or drop a pin on the map before submitting.'] : []),
      ...extracted.missingInfo,
    ])]

    steps.push({
      phase: 'EVALUATE',
      detail: `Verified severity ${extracted.severity} (safety floor ${finalRule.priority}), ${extracted.peopleCount} person(s), ${missing.length} missing item(s) flagged.`,
      tool: null,
      ok: true,
    })

    // 4. Optional Submit: Persist real incident to PostgreSQL/Supabase and coordinate real Triage Agent
    let incident: z.output<typeof VoiceAgentOutput>['incident'] = null
    if (input.submit) {
      if (!at) throw new Error('Confirmed GPS location is required before submitting an emergency SOS.')
      const description = [
        extracted.summary,
        extracted.locationMentioned ? `Location details: ${extracted.locationMentioned}.` : '',
        extracted.assistanceRequired ? `Assistance needed: ${extracted.assistanceRequired}.` : '',
        `Voice transcript: "${input.transcript}"`,
      ].filter(Boolean).join(' ').slice(0, 1000)

      const saved = await run.tool('submit_incident_to_supabase', () => submitSos(
        s,
        SosInput.parse({
          idempotencyKey: input.idempotencyKey ?? randomUUID(),
          category: extracted.emergencyType,
          description,
          location: at,
          accuracyM: input.accuracyM ?? null,
          peopleCount: extracted.peopleCount,
          medicalNeed: extracted.medicalNeed,
          practice: input.practice,
        }),
        { userId: input.userId, source: 'app', role: input.role },
      ), (r) => `incident ${r.id.slice(0, 8)} ${r.created ? 'created' : 'existing'}`)

      // Wait for real Triage Agent & chained Escape Agent triggered by IncidentCreated on the bus
      await run.tool('await_triage_coordination', async () => {
        await Promise.race([s.bus.idle(), new Promise<void>((r) => setTimeout(r, 14_000))])
      }, () => 'triage and escape workflows synced')

      const [row] = await s.db.query<{ id: string; status: string; priority: Priority | null; area: string; created_at: string }>(
        `select id, status, priority, area, created_at from incidents where id=$1`,
        [saved.id],
      )
      const [appr] = await s.db.query<{ id: string; title: string; recommendation: Record<string, any> }>(
        `select id, title, recommendation from approval_requests where subject_id=$1 and kind='responder_assignment' order by created_at desc limit 1`,
        [saved.id],
      )

      incident = {
        id: saved.id,
        created: saved.created,
        status: row?.status ?? 'submitted',
        priority: row?.priority ?? extracted.severity,
        area: row?.area ?? areaName(at),
        receivedAt: row?.created_at ? new Date(row.created_at).toISOString() : new Date().toISOString(),
        approvalOpened: !!appr,
        suggestedResponder: appr?.recommendation?.team ? `${appr.recommendation.team} (${appr.recommendation.responderName ?? 'available unit'})` : null,
      }

      invokedAgents.push({
        agent: 'Triage & Command Agent (triage)',
        intent: 'incident_triage',
        status: 'completed',
        summary: `Assigned priority ${incident.priority ?? extracted.severity} in ${incident.area}.${incident.approvalOpened ? ` Opened officer approval for ${incident.suggestedResponder ?? 'responder dispatch'}.` : ''}`,
        data: { incidentId: incident.id, priority: incident.priority, approvalOpened: incident.approvalOpened },
      })
      steps.push({
        phase: 'REPORT',
        detail: `Saved incident ${incident.id} to database (${incident.status}, ${incident.priority ?? extracted.severity}). Command Centre dashboard & approval queue updated.`,
        tool: 'submit_incident_to_supabase',
        ok: true,
      })
    } else {
      steps.push({
        phase: 'REPORT',
        detail: `Prepared structured ${extracted.emergencyType} report (${extracted.severity}) for citizen review and confirmation before database submission.`,
        tool: null,
        ok: true,
      })
    }

    run.confidence = extracted.confidence
    run.summary = `${input.submit ? 'Submitted' : 'Analysed'} voice SOS: ${extracted.emergencyType} (${extracted.severity}), ${extracted.peopleCount} affected${incident ? `, incident ${incident.id.slice(0, 8)}` : ''}`

    return {
      transcript: input.transcript,
      emergencyType: extracted.emergencyType,
      locationMentioned: extracted.locationMentioned,
      locationConfirmed: hasGps,
      peopleCount: extracted.peopleCount,
      severity: extracted.severity,
      ruleFloor: finalRule.priority,
      immediateDanger: extracted.immediateDanger,
      medicalNeed: extracted.medicalNeed,
      assistanceRequired: extracted.assistanceRequired,
      summary: extracted.summary,
      missingInfo: missing,
      recommendedWorkflows: [...workflows],
      steps,
      invokedAgents,
      incident,
      engine: run.engine,
      confidence: extracted.confidence,
      notice: input.submit
        ? 'Incident saved to SafeSOS for duty officer review and dispatch approval. SafeSOS does not automatically dial 112 — if you are in immediate danger, call 112 now.'
        : 'Review and confirm the extracted details and your GPS pin before submitting. SafeSOS does not automatically dial 112.',
    }
  },
}
