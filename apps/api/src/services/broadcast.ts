import { ALERT_SEVERITIES, EXPIRY_MAX_MS, EXPIRY_MIN_MS, type AlertContent, type Broadcast, type BroadcastInput, type BroadcastSync, type DeliveryCounts, type SyncReply, type WireAlert } from '@safesos/shared/broadcast'
import type { LatLng } from '@safesos/shared'
import type { z } from 'zod'
import { env } from '../config/env.ts'
import type { Row, Sql } from '../db/client.ts'
import { actorOf, type User } from '../middleware/auth.ts'
import { forbidden, HttpError, notFound } from '../utils/http.ts'
import { audit, latlng, point, type Services } from './context.ts'

type Input = z.output<typeof import('@safesos/shared/broadcast').BroadcastInput>
const LEVELS = `array[${ALERT_SEVERITIES.map((v) => `'${v}'`).join(',')}]`
/** The same box the incidents table uses. */
const jurisdictionAt = (p: LatLng) => (p.lat >= 18.85 && p.lat <= 19.35 && p.lng >= 72.75 && p.lng <= 73.05 ? 'Mumbai' : 'Unassigned')
const COLS = `a.id, a.status, a.disaster_type, a.severity, a.area_name, ${latlng('a.center')} center, a.radius_m, a.message, a.instructions, a.jurisdiction, a.is_drill, a.queued_offline, a.expires_at, a.created_at, a.created_by, a.issued_by, a.issued_at, a.payload, a.cancelled_at, a.cancel_reason,
  coalesce(c.full_name, 'Removed account') creator, i.full_name issuer`
const FROM = `broadcast_alerts a left join profiles c on c.id=a.created_by left join profiles i on i.id=a.issued_by`
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null)

/** An officer sends alerts only for their own jurisdiction. The database holds the roles; the client is never asked. */
async function assertArea(q: Sql, user: User, jurisdiction: string) {
  const [row] = await q.query(`select 1 from user_roles where user_id=$1 and role in ('AUTHORITY','ADMIN') and (role='ADMIN' or jurisdiction is null or jurisdiction=$2)`, [user.id, jurisdiction])
  if (!row) throw forbidden(jurisdiction === 'Unassigned' ? 'The centre of this alert is outside the area your account is responsible for.' : `Your account cannot send alerts for ${jurisdiction}.`)
}
function assertExpiry(expiresAt: string) {
  const left = +new Date(expiresAt) - Date.now()
  if (left < EXPIRY_MIN_MS - 60_000) throw new HttpError(422, 'ALERT_EXPIRED', 'This alert has expired or is about to. Set a later expiry.', { expiresAt: 'Choose an expiry at least 5 minutes from now.' })
  if (left > EXPIRY_MAX_MS + 60_000) throw new HttpError(422, 'VALIDATION_ERROR', 'The expiry is too far away.', { expiresAt: 'An alert can last 72 hours at most. Send a new one if the danger continues.' })
}

const NONE: DeliveryCounts = { matched: 0, pending: 0, sent: 0, delivered: 0, expired: 0, seen: 0 }
async function countsFor(q: Sql, ids: string[]): Promise<Map<string, DeliveryCounts>> {
  if (!ids.length) return new Map()
  const rows = await q.query<DeliveryCounts & { id: string }>(`select a.id, count(*)::int matched,
      count(*) filter (where r.delivered_at is not null)::int delivered,
      count(*) filter (where r.delivered_at is null and not live)::int expired,
      count(*) filter (where r.delivered_at is null and live and r.sent_at is not null)::int sent,
      count(*) filter (where r.delivered_at is null and live and r.sent_at is null)::int pending,
      count(*) filter (where r.seen_at is not null)::int seen
    from broadcast_alerts a cross join lateral (select a.status='active' and a.expires_at > now() live) l join broadcast_recipients r on r.alert_id=a.id where a.id = any($1::uuid[]) group by a.id`, [ids])
  return new Map(rows.map(({ id, ...c }) => [id, c]))
}
const homesInside = async (q: Sql, id: string) => (await q.query<{ n: number }>(`select count(*)::int n from citizen_profiles c join broadcast_alerts a on a.id=$1 where st_dwithin(c.home_location, a.center, a.radius_m)`, [id]))[0].n

const source = (name: string, jurisdiction: string) => `${name}, SafeSOS authority account${jurisdiction === 'Unassigned' ? '' : `, ${jurisdiction}`}`
const content = (r: Row, issuer: string, issuedAt: string): AlertContent => ({
  v: 1, id: r.id, disasterType: r.disaster_type, severity: r.severity, areaName: r.area_name, center: r.center, radiusM: r.radius_m, message: r.message, instructions: r.instructions,
  issuedAt, expiresAt: iso(r.expires_at)!, source: source(issuer, r.jurisdiction), drill: r.is_drill,
})
async function present(s: Services, user: User, r: Row, counts?: DeliveryCounts): Promise<Broadcast> {
  const waiting = r.status === 'awaiting_confirmation'
  return {
    id: r.id, status: r.status !== 'cancelled' && r.status !== 'discarded' && +new Date(r.expires_at) <= Date.now() ? 'expired' : r.status,
    content: r.payload ? JSON.parse(r.payload) : content(r, r.creator, iso(r.created_at)!), createdBy: r.creator, mine: r.created_by === user.id, queuedOffline: r.queued_offline, createdAt: iso(r.created_at)!,
    issuedAt: iso(r.issued_at), issuedBy: r.issuer, signed: !!r.payload, cancelledAt: iso(r.cancelled_at), cancelReason: r.cancel_reason, counts: counts ?? NONE, wouldReach: waiting ? await homesInside(s.db, r.id) : null,
  }
}
async function one(s: Services, user: User, id: string): Promise<Broadcast> {
  const [r] = await s.db.asUser(user.id, (q) => q.query(`select id from broadcast_alerts where id=$1`, [id]))          // visibility is decided by RLS
  if (!r) throw notFound('That alert')
  const [full] = await s.db.query(`select ${COLS} from ${FROM} where a.id=$1`, [id])
  return present(s, user, full, (await countsFor(s.db, [id])).get(id))
}

export async function listBroadcasts(s: Services, user: User) {
  const ids = (await s.db.asUser(user.id, (q) => q.query<{ id: string }>(`select id from broadcast_alerts where status <> 'discarded' and public.staff_for(jurisdiction) order by created_at desc limit 50`))).map((r) => r.id)
  const [rows, counts, [unplaced]] = [await s.db.query(`select ${COLS} from ${FROM} where a.id = any($1::uuid[]) order by a.created_at desc`, [ids]), await countsFor(s.db, ids), await s.db.query<{ n: number }>('select count(*)::int n from citizen_profiles where home_location is null')]
  return { items: await Promise.all(rows.map((r) => present(s, user, r, counts.get(r.id)))), withoutLocation: unplaced.n, canSend: !!s.signer, twoPerson: env.BROADCAST_TWO_PERSON }
}

/** Step one. Nothing reaches the public yet. Repeating a request with the same key returns the first result. */
export async function createBroadcast(s: Services, user: User, i: Input): Promise<{ alert: Broadcast; repeated: boolean }> {
  const jurisdiction = jurisdictionAt(i.center)
  await assertArea(s.db, user, jurisdiction)
  const [seen] = await s.db.query('select id from broadcast_alerts where created_by=$1 and idempotency_key=$2', [user.id, i.idempotencyKey])
  if (seen) return { alert: await one(s, user, seen.id), repeated: true }
  assertExpiry(i.expiresAt)
  const [row] = await s.db.query<{ id: string }>(`insert into broadcast_alerts(idempotency_key, created_by, disaster_type, severity, area_name, center, radius_m, message, instructions, jurisdiction, is_drill, queued_offline, expires_at)
    values ($1,$2,$3,$4,$5,${point(7, 6)},$8,$9,$10::jsonb,$11,$12,$13,$14) on conflict (created_by, idempotency_key) do nothing returning id`,
  [i.idempotencyKey, user.id, i.disasterType, i.severity, i.areaName, i.center.lat, i.center.lng, i.radiusM, i.message, JSON.stringify(i.instructions), jurisdiction, i.drill, i.queuedOffline, i.expiresAt])
  if (!row) return { alert: await one(s, user, (await s.db.query('select id from broadcast_alerts where created_by=$1 and idempotency_key=$2', [user.id, i.idempotencyKey]))[0].id), repeated: true }
  await audit(s.db, actorOf(user), 'broadcast.prepared', 'broadcast_alert', row.id, { type: i.disasterType, severity: i.severity, area: i.areaName, drill: i.drill, queuedOffline: i.queuedOffline })
  await s.bus.emit('broadcast.updated', { to: 'staff' }, { id: row.id })
  return { alert: await one(s, user, row.id), repeated: false }
}

/** Step two: a person has read the preview and typed the area name. Signs the alert, matches people and opens delivery. */
export async function confirmBroadcast(s: Services, user: User, id: string, typedArea: string): Promise<Broadcast> {
  await one(s, user, id)
  if (!s.signer) throw new HttpError(503, 'NOT_CONFIGURED', 'This server has no alert signing key, so it cannot send official alerts. Set BROADCAST_SIGNING_KEY.')
  const signer = s.signer
  await s.db.tx(async (q) => {
    await q.query(`select pg_advisory_xact_lock(hashtext('safesos.broadcast'))`)                                         // one at a time, so two officers cannot both pass the checks below
    const [r] = await q.query(`select ${COLS} from ${FROM} where a.id=$1`, [id])
    await assertArea(q, user, r.jurisdiction)
    if (r.status !== 'awaiting_confirmation') throw new HttpError(409, 'ALREADY_DECIDED', r.status === 'active' ? 'This alert has already been sent.' : 'This alert was already withdrawn.')
    assertExpiry(iso(r.expires_at)!)
    if (typedArea.toLowerCase() !== r.area_name.trim().toLowerCase()) throw new HttpError(422, 'VALIDATION_ERROR', 'The area name does not match.', { areaName: `Type the affected area exactly: ${r.area_name}` })
    if (env.BROADCAST_TWO_PERSON && r.created_by === user.id) throw forbidden('Another authorised officer must confirm this alert.')
    const [{ n }] = await q.query<{ n: number }>(`select count(*)::int n from broadcast_alerts where issued_by=$1 and issued_at > now() - interval '1 hour'`, [user.id])
    if (n >= env.BROADCAST_MAX_PER_HOUR) throw new HttpError(429, 'TOO_MANY_ALERTS', `You have sent ${n} alerts in the last hour, which is the limit. Too many alerts teach people to ignore them.`)
    const [same] = await q.query(`select area_name, severity from broadcast_alerts where status='active' and expires_at > now() and disaster_type=$1 and is_drill=$2 and array_position(${LEVELS}, severity) >= array_position(${LEVELS}, $3::text)
      and st_dwithin(center, ${point(5, 4)}, greatest(radius_m, $6::int)) limit 1`, [r.disaster_type, r.is_drill, r.severity, r.center.lat, r.center.lng, r.radius_m])
    if (same) throw new HttpError(409, 'DUPLICATE_ALERT', `An alert of the same kind, at the same or a higher level, is already active for ${same.area_name}. Cancel it first, or raise the severity.`)

    const [me] = await q.query<{ full_name: string }>('select full_name from profiles where id=$1', [user.id])
    const payload = JSON.stringify(content(r, me.full_name, new Date().toISOString()))
    await q.query(`update broadcast_alerts set status='active', issued_by=$2, issued_at=$3, payload=$4, signature=$5, key_id=$6 where id=$1`, [id, user.id, JSON.parse(payload).issuedAt, payload, signer.sign(payload), signer.key.keyId])
    const matched = await q.query(`insert into broadcast_recipients(alert_id, user_id, matched_by) select a.id, c.user_id, 'home' from broadcast_alerts a join citizen_profiles c on st_dwithin(c.home_location, a.center, a.radius_m) where a.id=$1 on conflict do nothing returning user_id`, [id])
    await audit(q, actorOf(user), 'broadcast.sent', 'broadcast_alert', id, { type: r.disaster_type, severity: r.severity, area: r.area_name, drill: r.is_drill, matched: matched.length, keyId: signer.key.keyId, confirmedOwn: r.created_by === user.id })
  })
  // Only a nudge to open devices. Each one then asks for its own alerts, and nothing counts as sent until it does.
  await s.bus.emit('broadcast.issued', { to: 'all' }, { id })
  return one(s, user, id)
}

/** Withdraws an alert. One that was never sent is discarded; an active one is recalled on every device that connects. */
export async function cancelBroadcast(s: Services, user: User, id: string, reason: string): Promise<Broadcast> {
  const before = await one(s, user, id)
  await assertArea(s.db, user, jurisdictionAt(before.content.center))
  const [r] = await s.db.query(`update broadcast_alerts set status = case when status='active' then 'cancelled' else 'discarded' end, cancelled_by=$2, cancelled_at=now(), cancel_reason=$3 where id=$1 and status in ('active','awaiting_confirmation') and expires_at > now() returning status`, [id, user.id, reason])
  if (!r) throw new HttpError(409, 'ALREADY_DECIDED', 'This alert has already ended.')
  await audit(s.db, actorOf(user), r.status === 'cancelled' ? 'broadcast.cancelled' : 'broadcast.discarded', 'broadcast_alert', id, { reason })
  await s.bus.emit('broadcast.updated', { to: r.status === 'cancelled' ? 'all' : 'staff' }, { id })
  return one(s, user, id)
}

/**
 * A device reports what it stored, then collects what it is missing. This is the only way a status can move:
 * handing the alert over sets "sent", and only the device's own receipt sets "delivered".
 */
export async function syncDevice(s: Services, user: User, i: z.output<typeof BroadcastSync>): Promise<SyncReply> {
  const confirmed: string[] = [], changed = new Set<string>()
  const alerts = await s.db.tx(async (q) => {
    for (const r of i.receipts) {
      // Device clocks can be wrong, so the time is kept between "sent" and "now".
      const [prev] = await q.query('select delivered_at, seen_at from broadcast_recipients where alert_id=$1 and user_id=$2 and sent_at is not null', [r.id, user.id])
      if (!prev) continue
      confirmed.push(r.id)
      if (prev.delivered_at && (prev.seen_at || !r.seenAt)) continue
      await q.query(`update broadcast_recipients set delivered_at = coalesce(delivered_at, least(now(), greatest(sent_at, $3::timestamptz))), confirmed_at = coalesce(confirmed_at, now()), seen_at = coalesce(seen_at, case when $4::timestamptz is not null then least(now(), greatest(sent_at, $4::timestamptz)) end) where alert_id=$1 and user_id=$2`, [r.id, user.id, r.deliveredAt, r.seenAt ?? null])
      changed.add(r.id)
    }
    // Someone who saved a home, or walked into the area, after the alert went out still gets it.
    await q.query(`insert into broadcast_recipients(alert_id, user_id, matched_by) select a.id, c.user_id, 'home' from broadcast_alerts a join citizen_profiles c on c.user_id=$1 and st_dwithin(c.home_location, a.center, a.radius_m) where a.status='active' and a.expires_at > now() on conflict do nothing`, [user.id])
    if (i.location) await q.query(`insert into broadcast_recipients(alert_id, user_id, matched_by) select a.id, $1, 'device' from broadcast_alerts a where a.status='active' and a.expires_at > now() and st_dwithin(a.center, ${point(3, 2)}, a.radius_m) on conflict do nothing`, [user.id, i.location.lat, i.location.lng])
    for (const r of await q.query<{ alert_id: string }>(`update broadcast_recipients r set sent_at=now() from broadcast_alerts a where a.id=r.alert_id and r.user_id=$1 and r.sent_at is null and a.status='active' and a.expires_at > now() returning r.alert_id`, [user.id])) changed.add(r.alert_id)
    return q.query<WireAlert>(`select a.id, a.payload, a.signature, a.key_id "keyId", a.status, a.cancel_reason "cancelReason" from broadcast_alerts a join broadcast_recipients r on r.alert_id=a.id and r.user_id=$1 where r.sent_at is not null and a.expires_at > now() and a.status in ('active','cancelled') order by a.issued_at desc limit 20`, [user.id])
  })
  for (const id of changed) await s.bus.emit('broadcast.updated', { to: 'staff' }, { id })
  return { alerts, key: s.signer?.key ?? null, confirmed, serverTime: new Date().toISOString() }
}
export type { BroadcastInput }
