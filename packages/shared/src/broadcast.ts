import { z } from 'zod'
import { LatLng } from './index.ts'

/* -------------------------------------------------------------- vocabulary */
export const DISASTER_TYPES = ['flood', 'cyclone', 'earthquake', 'landslide', 'fire', 'tsunami', 'heatwave', 'chemical', 'collapse', 'other'] as const
export type DisasterType = (typeof DISASTER_TYPES)[number]
export const DISASTER_LABEL: Record<DisasterType, string> = { flood: 'Flood', cyclone: 'Cyclone', earthquake: 'Earthquake', landslide: 'Landslide', fire: 'Fire', tsunami: 'Tsunami', heatwave: 'Heatwave', chemical: 'Chemical leak', collapse: 'Building collapse', other: 'Emergency' }

/** Lowest to highest. The order is used to compare alerts. */
export const ALERT_SEVERITIES = ['advisory', 'watch', 'warning', 'emergency'] as const
export type AlertSeverity = (typeof ALERT_SEVERITIES)[number]
export const SEVERITY_LABEL: Record<AlertSeverity, string> = { advisory: 'Advisory', watch: 'Watch', warning: 'Warning', emergency: 'Emergency' }
export const SEVERITY_MEANS: Record<AlertSeverity, string> = { advisory: 'Be aware', watch: 'Be ready to act', warning: 'Act now to stay safe', emergency: 'Immediate danger to life' }

/** Starting points for the officer, who edits them before sending. */
export const STARTER_INSTRUCTIONS: Record<DisasterType, string[]> = {
  flood: ['Move to higher ground or an upper floor.', 'Do not walk or drive through flood water.', 'Switch off electricity at the mains if you can reach it safely.', 'Call 112 if you are trapped.'],
  cyclone: ['Stay indoors, away from windows.', 'Secure or bring in loose objects.', 'Keep drinking water, a torch and a charged phone ready.', 'Do not go out until officials say the storm has passed.'],
  earthquake: ['Drop, cover and hold on until the shaking stops.', 'Then move to open ground, away from buildings and wires.', 'Do not use lifts.', 'Expect aftershocks.'],
  landslide: ['Move away from the slope and from stream channels.', 'Do not cross fallen debris.', 'Stay away until officials say the area is safe.'],
  fire: ['Leave the area if officials tell you to.', 'Stay low if there is smoke.', 'Do not use lifts.', 'Call 112 if you cannot get out.'],
  tsunami: ['Move to high ground or inland now.', 'Do not go to the shore to watch.', 'Stay away until officials say it is safe to return.'],
  heatwave: ['Stay in the shade or indoors.', 'Drink water often, even if you are not thirsty.', 'Check on older people and children.'],
  chemical: ['Go indoors and close doors and windows.', 'Switch off fans and air conditioning.', 'Do not go near the site.', 'Wait for official instructions.'],
  collapse: ['Keep away from the site and nearby damaged buildings.', 'Leave roads clear for rescue vehicles.', 'Call 112 if you know someone is trapped.'],
  other: ['Follow the instructions of local officials.', 'Call 112 if you are in danger.'],
}

/* ------------------------------------------------------------------ inputs */
/** An official warning never carries a link. That is how a fake one tricks people. */
const LINK = /(https?:|www\.|\b[a-z0-9-]+\.(com|in|org|net|info|co|io|me|ly|xyz|gl)\b)/i
const plain = (min: number, max: number, what: string) => z.string().trim().min(min, `${what} needs at least ${min} characters.`).max(max, `${what} can have ${max} characters at most.`).refine((v) => !LINK.test(v), 'Alerts cannot contain links.')

export const EXPIRY_MIN_MS = 5 * 60_000, EXPIRY_MAX_MS = 72 * 3_600_000
export const BroadcastInput = z.object({
  idempotencyKey: z.uuid(),
  disasterType: z.enum(DISASTER_TYPES),
  severity: z.enum(ALERT_SEVERITIES),
  areaName: plain(3, 120, 'The affected area'),
  center: LatLng,
  radiusM: z.number().int().min(200).max(25_000),
  message: plain(20, 600, 'The message'),
  instructions: z.array(plain(5, 200, 'Each instruction')).min(1, 'Add at least one safety instruction.').max(8, 'Use 8 instructions at most. People read short lists.'),
  expiresAt: z.iso.datetime(),
  drill: z.boolean().default(false),
  queuedOffline: z.boolean().default(false),
})
export type BroadcastInput = z.input<typeof BroadcastInput>
export const BroadcastConfirm = z.object({ areaName: z.string().trim().min(1).max(120) })
export const BroadcastCancel = z.object({ reason: z.string().trim().min(5).max(300) })
export const BroadcastSync = z.object({
  /** Rounded on the device, used for this one match and never stored. */
  location: LatLng.nullish(),
  receipts: z.array(z.object({ id: z.uuid(), deliveredAt: z.iso.datetime(), seenAt: z.iso.datetime().nullish() })).max(50).default([]),
})

/* ------------------------------------------------------------- the message */
/** Exactly what is signed. A device reads the alert from this text, so nothing outside the signature is shown as official. */
export const AlertContent = z.object({
  v: z.literal(1), id: z.uuid(), disasterType: z.enum(DISASTER_TYPES), severity: z.enum(ALERT_SEVERITIES), areaName: z.string(), center: LatLng, radiusM: z.number(),
  message: z.string(), instructions: z.array(z.string()), issuedAt: z.iso.datetime(), expiresAt: z.iso.datetime(), source: z.string(), drill: z.boolean(),
})
export type AlertContent = z.infer<typeof AlertContent>
export interface WireAlert { id: string; payload: string; signature: string; keyId: string; status: 'active' | 'cancelled'; cancelReason: string | null }
export interface PublicKeyInfo { keyId: string; jwk: JsonWebKeyLike }
export interface JsonWebKeyLike { kty?: string; crv?: string; x?: string; y?: string }
export interface SyncReply { alerts: WireAlert[]; key: PublicKeyInfo | null; confirmed: string[]; serverTime: string }

/**
 * Every matched person is in exactly one of these.
 * pending: no device has collected it. sent: the server gave it to a device that has not confirmed yet.
 * delivered: a device stored it, checked it and told the server. expired: the alert ended before any device confirmed.
 */
export interface DeliveryCounts { matched: number; pending: number; sent: number; delivered: number; expired: number; seen: number }
export type BroadcastStatus = 'awaiting_confirmation' | 'active' | 'expired' | 'cancelled' | 'discarded'
export interface Broadcast { id: string; status: BroadcastStatus; content: AlertContent; createdBy: string; mine: boolean; queuedOffline: boolean; createdAt: string; issuedAt: string | null; issuedBy: string | null; signed: boolean; cancelledAt: string | null; cancelReason: string | null; counts: DeliveryCounts; /** Before sending: people whose saved location is inside the area. */ wouldReach: number | null }

/* -------------------------------------------------------- mesh (simulation) */
export interface MeshNode { id: number; x: number; y: number; app: boolean }
export interface MeshHop { to: number; from: number; hop: number }
/**
 * A teaching model of relaying: each phone passes a message once to every phone in range, up to maxHops.
 * It moves no real data and stands for no real Bluetooth link.
 */
export function floodMesh(nodes: MeshNode[], o: { source: number; range: number; maxHops: number; accepts?: (n: MeshNode) => boolean }): MeshHop[] {
  const byId = new Map(nodes.map((n) => [n.id, n])), seen = new Set([o.source]), hops: MeshHop[] = []
  if (!byId.has(o.source)) return hops
  let edge = [o.source]
  for (let hop = 1; hop <= o.maxHops && edge.length; hop++) {
    const next: number[] = []
    for (const from of edge) for (const n of nodes) {
      const a = byId.get(from)!
      if (seen.has(n.id) || !n.app || Math.hypot(a.x - n.x, a.y - n.y) > o.range) continue
      seen.add(n.id); hops.push({ to: n.id, from, hop })
      if (o.accepts?.(n) ?? true) next.push(n.id)               // a phone that rejects the message does not pass it on
    }
    edge = next
  }
  return hops
}
