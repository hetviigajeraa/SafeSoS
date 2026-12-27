import { z } from 'zod'

/* ------------------------------------------------------------------ constants */
export const ROLES = ['CITIZEN', 'AUTHORITY', 'RESPONDER', 'ADMIN'] as const
export type Role = (typeof ROLES)[number]
export const STAFF_ROLES: Role[] = ['AUTHORITY', 'ADMIN']

export const CATEGORIES = ['flood', 'trapped', 'medical', 'fire', 'collapse', 'landslide', 'electrical', 'road_blocked', 'other'] as const
export type Category = (typeof CATEGORIES)[number]
export const CATEGORY_LABEL: Record<Category, string> = {
  flood: 'Flood', trapped: 'Trapped person', medical: 'Medical emergency', fire: 'Fire',
  collapse: 'Building collapse', landslide: 'Landslide', electrical: 'Electrical hazard', road_blocked: 'Road blocked', other: 'Other',
}

export const PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const
export type Priority = (typeof PRIORITIES)[number]
export const PRIORITY_LABEL: Record<Priority, string> = { P1: 'Critical', P2: 'High', P3: 'Moderate', P4: 'Low' }

export const INCIDENT_STATUSES = ['submitted', 'triaged', 'acknowledged', 'assigned', 'en_route', 'on_site', 'resolved', 'rejected'] as const
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number]
export const STATUS_LABEL: Record<IncidentStatus, string> = {
  submitted: 'Received by server', triaged: 'Assessed', acknowledged: 'Seen by authority', assigned: 'Responder assigned',
  en_route: 'Responder on the way', on_site: 'Responder on site', resolved: 'Resolved', rejected: 'Closed without response',
}
export const OPEN_STATUSES: IncidentStatus[] = ['submitted', 'triaged', 'acknowledged', 'assigned', 'en_route', 'on_site']

/** Allowed status transitions. The API is the only place that applies them. */
export const TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  submitted: ['triaged', 'acknowledged', 'assigned', 'rejected'],
  triaged: ['acknowledged', 'assigned', 'resolved', 'rejected'],
  acknowledged: ['assigned', 'resolved', 'rejected'],
  assigned: ['en_route', 'on_site', 'resolved', 'acknowledged'],
  en_route: ['on_site', 'resolved', 'acknowledged'],
  on_site: ['resolved'],
  resolved: [],
  rejected: ['acknowledged'],
}

export const AGENTS = ['escape', 'triage', 'risk', 'offline', 'advisory', 'vision', 'voice'] as const
export type AgentName = (typeof AGENTS)[number]
export const AGENT_LABEL: Record<AgentName, string> = {
  escape: 'Escape and evacuation', triage: 'Triage and command', risk: 'Predictive risk', offline: 'Offline resilience', advisory: 'Hyperlocal advisory', vision: 'Vision and voice copilot', voice: 'Emergency voice intelligence',
}
export const LANGS = ['en', 'hi', 'mr'] as const
export type Lang = (typeof LANGS)[number]

export * from './india.ts'
/** The Mumbai demo area. */
export const MUMBAI_CENTER: [number, number] = [19.0596, 72.8395]

/* -------------------------------------------------------------------- schemas */
export const LatLng = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
export type LatLng = z.infer<typeof LatLng>
const text = (min: number, max: number) => z.string().trim().min(min).max(max)

export const SosInput = z.object({
  idempotencyKey: z.uuid(),
  category: z.enum(CATEGORIES),
  description: z.string().trim().max(1000).default(''),
  location: LatLng,
  accuracyM: z.number().min(0).max(100000).nullish(),
  peopleCount: z.number().int().min(1).max(500).default(1),
  medicalNeed: z.boolean().default(false),
  createdOnDeviceAt: z.iso.datetime().optional(),
  queuedOffline: z.boolean().default(false),
  /** Only valid while a simulation runs. A report is never treated as practice unless the sender says so. */
  practice: z.boolean().default(false),
})
export type SosInput = z.input<typeof SosInput>

export const IncidentQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  sort: z.enum(['created_at', 'priority', 'updated_at', 'status']).default('created_at'),
  order: z.enum(['asc', 'desc']).default('desc'),
  status: z.enum(INCIDENT_STATUSES).optional(),
  open: z.enum(['true', 'false']).optional(),
  priority: z.enum(PRIORITIES).optional(),
  category: z.enum(CATEGORIES).optional(),
  area: z.string().max(80).optional(),
  from: z.iso.datetime().optional(),
  to: z.iso.datetime().optional(),
  q: z.string().trim().max(80).optional(),
  verification: z.enum(['unverified', 'verified', 'false_report']).optional(),
  simulated: z.enum(['true', 'false']).optional(),
  mine: z.enum(['true', 'false']).optional(),
})
export const PriorityPatch = z.object({ priority: z.enum(PRIORITIES), reason: text(5, 300) })
export const VerificationPatch = z.object({ verification: z.enum(['verified', 'false_report', 'unverified']), note: text(5, 300) })
export const HAZARD_KINDS = ['flood', 'fire', 'landslide', 'cyclone', 'collapse', 'other'] as const
export const HazardInput = z.object({ kind: z.enum(HAZARD_KINDS), name: text(3, 100), severity: z.number().int().min(1).max(4), center: LatLng, radiusM: z.number().min(50).max(5000), source: text(3, 200) })
export const ShelterPatch = z.object({ available: z.number().int().min(0), status: z.enum(['open', 'closed']).default('open') })
export const DatasetImport = z.object({ resourceKey: z.string().min(3).max(80), csv: z.string().max(3_500_000).optional() })
export const StatusPatch = z.object({ status: z.enum(INCIDENT_STATUSES), note: z.string().trim().max(500).optional() })
export const NearbyQuery = z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180), radiusM: z.coerce.number().min(50).max(20000).default(3000) })
/** What an administrator sets for one account. A responder is an existing crew record, or a new one. */
export const PersonAccess = z.object({
  authority: z.boolean(), jurisdiction: z.string().trim().min(2).max(80).nullable().default(null),
  responder: z.union([z.object({ id: z.uuid() }), z.object({ name: z.string().trim().min(2).max(80), role: z.string().trim().min(2).max(60), teamId: z.uuid() })]).nullable(),
}).refine((v) => !v.authority || !!v.jurisdiction, { path: ['jurisdiction'], message: 'Enter the area this officer covers' })
export interface Person { id: string; email: string; fullName: string; roles: Role[]; jurisdiction: string | null; responder: { id: string; name: string; role: string; team: string | null } | null }
export const AssignInput = z.object({ incidentId: z.uuid(), responderId: z.uuid(), note: z.string().trim().max(500).optional() })
export const DecisionInput = z.object({ note: text(3, 500), responderId: z.uuid().optional(), content: z.object({ en: text(10, 1200), hi: text(5, 1500), mr: text(5, 1500) }).optional() })
export const EvacInput = z.object({ origin: LatLng, incidentId: z.uuid().optional(), shelterId: z.uuid().optional(), reason: z.enum(['request', 'off_route', 'hazard_change']).default('request') })
export const AUDIENCES = ['residents', 'travellers', 'vulnerable'] as const
export type Audience = (typeof AUDIENCES)[number]
export const AdvisoryInput = z.object({ hazardZoneId: z.uuid(), audience: z.enum(AUDIENCES).default('residents'), languages: z.array(z.enum(LANGS)).min(1).max(3).default(['en', 'hi', 'mr']) })
export const ReviewInput = z.object({ note: text(3, 500) })
export const ProfileInput = z.object({
  fullName: text(2, 80),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number').or(z.literal('')).default(''),
  language: z.enum(LANGS).default('en'),
  householdSize: z.number().int().min(1).max(30).default(1),
  mobilityNeeds: z.string().trim().max(300).default(''),
  homeLocation: LatLng.nullish(),
  contacts: z.array(z.object({ name: text(2, 80), phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number'), relation: z.string().trim().max(40).default('') })).max(5).default([]),
})
export type ProfileInput = z.input<typeof ProfileInput>
export const SignUpInput = z.object({ email: z.email().max(200), password: z.string().min(10, 'Use at least 10 characters').max(200), fullName: text(2, 80) })
export const SignInInput = z.object({ email: z.email().max(200), password: z.string().min(1).max(200) })

export const SIM_EVENTS = ['add_hazard', 'add_report', 'add_reports', 'add_stranded', 'add_responder', 'update_shelter', 'connectivity_loss', 'connectivity_restore'] as const
export type SimEvent = (typeof SIM_EVENTS)[number]
export const SimEventInput = z.object({ type: z.enum(SIM_EVENTS) })

/* ---------------------------------------------------------- agent output schemas */
export const TriageLlmOutput = z.object({
  category: z.enum(CATEGORIES),
  priority: z.enum(PRIORITIES),
  reason: z.string().max(400),
  signals: z.array(z.string().max(60)).max(8),
  summary: z.string().max(240),
  peopleCount: z.number().int().min(1).max(500).nullable(),
  confidence: z.number().min(0).max(1),
})
export const AdvisoryLlmOutput = z.object({ en: z.string().max(700), hi: z.string().max(900), mr: z.string().max(900) })
export const TriageOutput = z.object({
  incidentId: z.uuid(), category: z.enum(CATEGORIES), priority: z.enum(PRIORITIES), reason: z.string().min(5), summary: z.string(), signals: z.array(z.string()),
  ruleFloor: z.enum(PRIORITIES), confidence: z.number().min(0).max(1), clusterId: z.uuid().nullable(), possibleDuplicateOf: z.uuid().nullable(),
  suggestedResponderId: z.uuid().nullable(), requiresApproval: z.boolean(),
})
export const RouteOption = z.object({
  id: z.uuid(), rank: z.number().int(), shelterId: z.uuid(), shelterName: z.string(), distanceM: z.number(), durationS: z.number(),
  exposedM: z.number(), hazards: z.array(z.object({ id: z.uuid(), name: z.string(), severity: z.number(), exposedM: z.number() })),
  score: z.number(), confidence: z.number(), reason: z.string(), geometry: z.object({ type: z.literal('LineString'), coordinates: z.array(z.array(z.number())) }),
  provider: z.string(), verified: z.boolean(),
  /** How the person moves: a walking network, a road network with walking time estimated, or no network at all. */
  mode: z.enum(['foot', 'road_estimate', 'straight']).default('foot'),
  etaSource: z.string().default('Routing engine'),
  steps: z.array(z.object({ text: z.string(), type: z.string(), modifier: z.string().nullable(), name: z.string(), distanceM: z.number(), durationS: z.number(), at: z.tuple([z.number(), z.number()]) })).default([]),
  /** Citizen reports near the line. Unverified unless the authority confirmed them, and never treated as confirmed hazards. */
  reports: z.array(z.object({ id: z.uuid(), category: z.string(), verification: z.string(), distanceM: z.number(), blocking: z.boolean(), at: z.string(), location: LatLng.optional() })).default([]),
  shelterAvailable: z.number().nullable().default(null),
})
export type RouteOption = z.infer<typeof RouteOption>
export const EscapeOutput = z.object({ recommended: RouteOption.nullable(), alternatives: z.array(RouteOption), dataFreshness: z.iso.datetime(), hazardsUpdatedAt: z.string().nullable().default(null), origin: LatLng.optional(), limitations: z.array(z.string()), guidance: z.array(z.string()).default([]) })
export type EscapeOutput = z.infer<typeof EscapeOutput>
export const RiskFactor = z.object({ key: z.string(), label: z.string(), value: z.string(), score: z.number(), weight: z.number(), source: z.string() })
export type RiskFactor = z.infer<typeof RiskFactor>
export const IsolationInfo = z.object({ level: z.enum(['none', 'watch', 'elevated', 'high']), points: z.number(), reasons: z.array(z.string()), missing: z.array(z.string()) })
export type IsolationInfo = z.infer<typeof IsolationInfo>
export const RiskOutput = z.object({ assessments: z.array(z.object({ zoneId: z.uuid(), name: z.string(), score: z.number(), category: z.string(), factors: z.array(RiskFactor), confidence: z.number(), limitations: z.array(z.string()), isolation: IsolationInfo })), preparednessRequests: z.number().int() })
export const AdvisoryOutput = z.object({ advisoryId: z.uuid(), severity: z.number(), content: AdvisoryLlmOutput, audience: z.enum(AUDIENCES), languages: z.array(z.enum(LANGS)), checks: z.array(z.string()), sources: z.array(z.object({ name: z.string(), url: z.string() })), requiresApproval: z.literal(true) })
export const OfflineOutput = z.object({ idempotencyKey: z.uuid(), incidentId: z.uuid(), result: z.enum(['created', 'duplicate_ignored']), delayS: z.number() })

export const VoiceAnalyzeInput = z.object({
  transcript: text(3, 1500),
  language: z.enum(LANGS).default('en'),
  location: LatLng.nullish(),
  accuracyM: z.number().min(0).max(100000).nullish(),
})
export type VoiceAnalyzeInput = z.input<typeof VoiceAnalyzeInput>

export const VoiceSubmitInput = z.object({
  idempotencyKey: z.uuid(),
  transcript: text(3, 1500),
  language: z.enum(LANGS).default('en'),
  category: z.enum(CATEGORIES),
  location: LatLng,
  accuracyM: z.number().min(0).max(100000).nullish(),
  locationMentioned: z.string().trim().max(240).nullish(),
  peopleCount: z.number().int().min(1).max(500).default(1),
  severity: z.enum(PRIORITIES),
  immediateDanger: z.boolean().default(false),
  medicalNeed: z.boolean().default(false),
  assistanceRequired: z.string().trim().max(400).default(''),
  summary: z.string().trim().max(600).default(''),
  practice: z.boolean().default(false),
})
export type VoiceSubmitInput = z.input<typeof VoiceSubmitInput>

export const VoiceAgentStep = z.object({
  phase: z.enum(['OBSERVE', 'REASON', 'SELECT_TOOL', 'EXECUTE', 'EVALUATE', 'REPORT']),
  detail: z.string(),
  tool: z.string().nullable().default(null),
  ok: z.boolean().default(true),
})
export type VoiceAgentStep = z.infer<typeof VoiceAgentStep>

export const VoiceInvokedAgent = z.object({
  agent: z.string(),
  intent: z.string(),
  status: z.enum(['completed', 'fallback', 'skipped', 'failed']),
  summary: z.string(),
  data: z.record(z.string(), z.unknown()).optional(),
})
export type VoiceInvokedAgent = z.infer<typeof VoiceInvokedAgent>

export const VoiceAgentOutput = z.object({
  transcript: z.string(),
  emergencyType: z.enum(CATEGORIES),
  locationMentioned: z.string().nullable(),
  locationConfirmed: z.boolean(),
  peopleCount: z.number().int().min(1).max(500),
  severity: z.enum(PRIORITIES),
  ruleFloor: z.enum(PRIORITIES),
  immediateDanger: z.boolean(),
  medicalNeed: z.boolean(),
  assistanceRequired: z.string(),
  summary: z.string(),
  missingInfo: z.array(z.string()),
  recommendedWorkflows: z.array(z.string()),
  steps: z.array(VoiceAgentStep),
  invokedAgents: z.array(VoiceInvokedAgent),
  incident: z.object({
    id: z.uuid(),
    created: z.boolean(),
    status: z.string(),
    priority: z.enum(PRIORITIES).nullable(),
    area: z.string(),
    receivedAt: z.string(),
    approvalOpened: z.boolean(),
    suggestedResponder: z.string().nullable(),
  }).nullable(),
  engine: z.string(),
  confidence: z.number().min(0).max(1),
  notice: z.string(),
})
export type VoiceAgentOutput = z.infer<typeof VoiceAgentOutput>

export function riskCategory(score: number): 'Low' | 'Moderate' | 'High' | 'Severe' {
  return score >= 75 ? 'Severe' : score >= 50 ? 'High' : score >= 25 ? 'Moderate' : 'Low'
}

/* ------------------------------------------------------------------ API types */
export type Verification = 'unverified' | 'verified' | 'false_report'
export const VERIFICATION_LABEL: Record<Verification, string> = { unverified: 'Unverified', verified: 'Verified', false_report: 'False report' }
export interface Incident {
  id: string; reporterId: string | null; category: Category; description: string; location: LatLng; accuracyM: number | null
  area: string; priority: Priority | null; priorityReason: string | null; priorityConfirmed: boolean; confidence: number | null; status: IncidentStatus
  peopleCount: number; medicalNeed: boolean; isSimulated: boolean; clusterId: string | null; duplicateOf: string | null
  verification: Verification; verifiedAt: string | null; summary: string | null
  createdAt: string; updatedAt: string; acknowledgedAt: string | null; resolvedAt: string | null; responderName: string | null
}
export interface Cluster { id: string; category: Category; location: LatLng; radiusM: number; reportCount: number; priority: Priority; confidence: number; status: 'unverified' | 'verified' | 'dismissed'; evidence: string[]; isSimulated: boolean; firstReportAt: string; lastReportAt: string; duplicates: number; verifiedReports: number; categories: Partial<Record<Category, number>> }
export interface Shelter { id: string; name: string; location: LatLng; address: string; capacity: number; available: number; accessibility: string[]; status: 'open' | 'full' | 'closed'; verification: string; isSimulated: boolean; updatedAt: string; distanceM?: number }
export interface Responder { id: string; name: string; role: string; team: string | null; teamKind: string | null; availability: 'available' | 'assigned' | 'off_duty'; location: LatLng | null; locationAt: string | null; isSimulated: boolean; assignment: { id: string; incidentId: string; status: string } | null; distanceM?: number }
export interface HazardZone { id: string; name: string; kind: string; severity: number; verification: string; source: string; status: string; geometry: { type: 'Polygon'; coordinates: number[][][] }; isSimulated: boolean; startsAt: string }
export interface RiskZone { id: string; name: string; geometry: { type: 'Polygon'; coordinates: number[][][] }; population: number | null; populationSource: string | null; isSimulated: boolean; assessment: { score: number; category: string; factors: RiskFactor[]; confidence: number; limitations: string[]; assessedAt: string; isolation: IsolationInfo | null } | null }
export type ApprovalKind = 'responder_assignment' | 'critical_escalation' | 'public_advisory' | 'preparedness_action'
export interface Approval { id: string; kind: ApprovalKind; executionId: string | null; affectedArea: string | null; consequences: string[]; reviewRequestedAt: string | null; reviewNote: string | null; subjectId: string; title: string; recommendation: Record<string, any>; evidence: string[]; confidence: number; reason: string; dataFreshness: string; status: 'pending' | 'approved' | 'rejected'; agent: string; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null; isSimulated: boolean; createdAt: string }
export interface AppNotification { id: string; type: string; title: string; body: string; severity: number; incidentId: string | null; isSimulated: boolean; readAt: string | null; createdAt: string }
export interface AgentExecution { id: string; agent: AgentName; trigger: string; status: string; engine: string; confidence: number | null; durationMs: number; attempts: number; error: string | null; summary: string | null; tokens: number | null; isSimulated: boolean; createdAt: string; tools: { tool: string; ok: boolean; ms: number; note: string | null }[]; approvalIds: string[] }
export interface AgentInfo { name: AgentName; label: string; purpose: string; inputs: string[]; outputs: string[]; permissions: string[]; tools: string[]; usesAi: boolean; runs: number; failed: number; avgMs: number | null; running: number; latest: AgentExecution | null }
export interface OfficialAlert { id: string; source: string; headline: string; language: string; event: string | null; severity: string | null; urgency: string | null; sender: string | null; area: string | null; instruction: string | null; areaMatch: boolean; issuedAt: string; expiresAt: string | null; link: string; fetchedAt: string }
export interface Integration { key: string; name: string; state: 'live' | 'configured' | 'needs_setup' | 'error' | 'off'; detail: string; lastOkAt: string | null }
export interface TimelineEntry { status: IncidentStatus; actor: string; note: string | null; createdAt: string }
export interface Advisory { id: string; severity: number; area: string; audience: string; languages: Lang[]; hazardKind: string | null; content: Record<Lang, string>; sources: { name: string; url: string }[]; status: string; isSimulated: boolean; createdAt: string; approvedAt: string | null }
export interface Me { id: string; email: string; roles: Role[]; profile: ProfileInput }
export interface ApiSuccess<T> { success: true; data: T; meta: Record<string, unknown> }
export interface ApiError { success: false; error: { code: string; message: string; details: { field: string; message: string }[] } }
export interface DomainEvent { type: string; at: string; payload: Record<string, unknown> }
