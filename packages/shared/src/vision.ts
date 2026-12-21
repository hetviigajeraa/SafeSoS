/** SafeSOS Vision: shared schemas for sessions, camera observations and the verified building registry. */
import { z } from 'zod'
import { CATEGORIES, LANGS, LatLng } from './index.ts'

export const OBSERVATION_CATEGORIES = ['smoke', 'flames', 'blocked_path', 'fallen_object', 'exit_sign', 'floodwater', 'damaged_path', 'electrical', 'crowding', 'other'] as const
export type ObservationCategory = (typeof OBSERVATION_CATEGORIES)[number]
export const OBSERVATION_LABEL: Record<ObservationCategory, string> = {
  smoke: 'Smoke', flames: 'Visible flames', blocked_path: 'Blocked door or corridor', fallen_object: 'Fallen object', exit_sign: 'Exit sign',
  floodwater: 'Floodwater', damaged_path: 'Damaged path', electrical: 'Electrical hazard', crowding: 'Crowding', other: 'Other',
}

/** Words that must put 112 and SOS on screen at once, before any AI answer. Used by the app and the server. */
const URGENT = /trapped|stuck|\bfires?\b|smoke|can'?t breathe|cannot breathe|bleeding|unconscious|injur|collaps|फँस|फंस|आग(?!े)|धुआ|धुएँ|धूर|अडकल|जखम|घायल|सांस|श्वास|बेहोश|बेशुद्ध/i
export const soundsUrgent = (text: string) => URGENT.test(text.normalize('NFC'))

/* --------------------------------------------------------------- buildings */
const key = z.string().trim().min(1).max(40)
const label = z.string().trim().min(1).max(120)
export const EXIT_KINDS = ['primary', 'secondary', 'fire_door', 'emergency_stair'] as const
export const EXIT_STATUSES = ['open', 'obstructed', 'restricted', 'unknown'] as const
export const Floor = z.object({
  id: key, label,
  rooms: z.array(z.object({ id: key, name: label })).max(300).default([]),
  stairs: z.array(z.object({ id: key, name: label, accessible: z.boolean().default(false), servesFloors: z.array(key).max(150).default([]) })).max(60).default([]),
  corridors: z.array(z.object({ id: key, name: label })).max(200).default([]),
})
export const BuildingExit = z.object({
  id: key, name: label, floor: key, kind: z.enum(EXIT_KINDS), leadsTo: z.string().trim().max(160).default(''),
  accessible: z.boolean().default(false), status: z.enum(EXIT_STATUSES).default('open'), note: z.string().trim().max(240).nullish(),
})
export const BuildingInput = z.object({
  name: label, address: z.string().trim().max(200).nullish(), location: LatLng,
  floors: z.array(Floor).min(1).max(150),
  exits: z.array(BuildingExit).max(300).default([]),
  assemblyPoints: z.array(z.object({ id: key, name: label, location: LatLng.nullish(), note: z.string().trim().max(240).nullish() })).max(60).default([]),
  restrictedAreas: z.array(z.object({ id: key, floor: key, name: label, reason: z.string().trim().max(240).default('') })).max(200).default([]),
  accessibility: z.string().trim().max(1000).nullish(),
  verification: z.enum(['verified', 'unverified']).default('verified'),
}).superRefine((b, ctx) => {
  const floors = new Set(b.floors.map((f) => f.id))
  if (floors.size !== b.floors.length) ctx.addIssue({ code: 'custom', path: ['floors'], message: 'Floor ids must be unique' })
  b.exits.forEach((e, i) => { if (!floors.has(e.floor)) ctx.addIssue({ code: 'custom', path: ['exits', i, 'floor'], message: `Exit "${e.name}" is on a floor that is not listed` }) })
  b.restrictedAreas.forEach((r, i) => { if (!floors.has(r.floor)) ctx.addIssue({ code: 'custom', path: ['restrictedAreas', i, 'floor'], message: `Area "${r.name}" is on a floor that is not listed` }) })
  const ids = b.exits.map((e) => e.id)
  if (new Set(ids).size !== ids.length) ctx.addIssue({ code: 'custom', path: ['exits'], message: 'Exit ids must be unique' })
})
export type BuildingInput = z.output<typeof BuildingInput>
export interface Building extends BuildingInput { id: string; isSimulated: boolean; verifiedAt: string | null; updatedAt: string; plans: string[]; distanceM?: number }

/* ------------------------------------------------------------------ session */
const base64 = z.string().max(700_000).regex(/^[A-Za-z0-9+/]+=*$/, 'Frame must be base64')
export const RETENTION_DAYS = [0, 1, 7, 30] as const
export const VisionStart = z.object({
  language: z.enum(LANGS),
  consent: z.object({ cameraToAi: z.boolean(), voice: z.boolean(), location: z.boolean(), keepFrames: z.boolean() }),
  retentionDays: z.number().int().refine((n) => (RETENTION_DAYS as readonly number[]).includes(n), 'Choose 0, 1, 7 or 30 days'),
  location: LatLng.nullish(),
  buildingId: z.uuid().nullish(),
  floor: key.nullish(),
  mobilityNeed: z.boolean().default(false),
})
export const VisionTurnInput = z.object({
  text: z.string().trim().max(600).default(''),
  source: z.enum(['voice', 'text', 'frame']),
  frame: base64.nullish(),
  language: z.enum(LANGS).optional(),
  location: LatLng.nullish(),
  floor: key.nullish(),
  buildingId: z.uuid().nullish(),
  mobilityNeed: z.boolean().optional(),
  blockedExitIds: z.array(key).max(60).default([]),
}).refine((t) => t.source === 'frame' ? !!t.frame : t.text.length > 0, 'Say or type something, or send a camera frame')
export const VisionEscapeInput = z.object({ location: LatLng.nullish(), floor: key.nullish(), buildingId: z.uuid().nullish(), blockedExitIds: z.array(key).max(60).default([]), mobilityNeed: z.boolean().optional(), language: z.enum(LANGS).optional() })
export const VisionSosInput = z.object({
  idempotencyKey: z.uuid(), category: z.enum(CATEGORIES), location: LatLng, note: z.string().trim().max(500).default(''),
  shareObservations: z.boolean(), shareTranscript: z.boolean(), frame: base64.nullish(),
  peopleCount: z.number().int().min(1).max(500).default(1), medicalNeed: z.boolean().default(false),
})

export interface Observation { id: string; category: ObservationCategory; description: string; confidence: number; needsVerification: boolean; whereInView: string | null; observedAt: string; engine: string }
export interface VisionTurn { id: string; role: 'user' | 'assistant' | 'system'; source: string; text: string; language: string; frameSent: boolean; engine: string | null; safetyNote: string | null; createdAt: string }
export interface IndoorExit { id: string; name: string; floor: string; kind: (typeof EXIT_KINDS)[number]; leadsTo: string; accessible: boolean; status: (typeof EXIT_STATUSES)[number]; caution: string | null; reportedBlocked: boolean; sameFloor: boolean }
export interface IndoorPlan {
  building: { id: string; name: string; verification: string; isSimulated: boolean; verifiedAt: string | null } | null
  floor: string | null; exits: IndoorExit[]; stairs: { id: string; name: string; accessible: boolean }[]
  assemblyPoints: { id: string; name: string; note: string | null }[]; excluded: { name: string; reason: string }[]; guidance: string[]
}
export interface AgentMessageInfo { id: string; to: string; intent: string; status: string; summary: string | null }
export interface VisionEscape {
  indoor: IndoorPlan
  outdoor: { routeId: string; shelterId: string; shelterName: string; distanceM: number; durationS: number; exposedM: number; confidence: number; verified: boolean; reason: string } | null
  outdoorNote: string | null
  /** Reviewed sentences built from the record and the route, in the person's language. This is what gets spoken. */
  spoken: string
  messages: AgentMessageInfo[]
}
export interface VisionReply {
  /** Null when an automatic frame found nothing new worth saying. */
  turn: VisionTurn | null; userTurn: VisionTurn | null
  question: string | null; canSee: string | null; cannotKnow: string | null
  speak: boolean; urgent: boolean
  /** Why the AI did not answer this turn, or null. The interface must not say it is analysing while this is set. */
  aiError: string | null
  mobilityNeed: boolean
  observations: Observation[]
  escape: VisionEscape | null
  messages: AgentMessageInfo[]
}
export interface VisionSession {
  id: string; status: 'active' | 'ended' | 'failed'; language: string; consent: z.output<typeof VisionStart>['consent']; retentionDays: number
  buildingId: string | null; floor: string | null; mobilityNeed: boolean; aiEngine: string | null; aiAvailable: boolean; aiNote: string | null
  incidentId: string | null; startedAt: string; endedAt: string | null; expiresAt: string | null; framesAnalysed: number
  building: Building | null; turns: VisionTurn[]; observations: Observation[]
}
