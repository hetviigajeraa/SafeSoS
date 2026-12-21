import type { Db, Sql } from '../db/client.ts'
import type { Bus } from '../events/bus.ts'
import type { Ai } from '../ai/types.ts'
import type { Elevation, Routing, Weather } from '../data-sources/geo.ts'

import type { AlertFeed } from '../data-sources/sachet.ts'
import type { Signer } from './signing.ts'

export interface Services { alerts: AlertFeed; db: Db; bus: Bus; ai: Ai | null; /** Fast model with a short deadline, for triage. Falls back to `ai` when not set. */ triageAi?: Ai | null; /** SafeSOS Vision has its own call budget, so camera frames cannot starve SOS triage. */ visionAi?: Ai | null; /** Signs official alerts. Null: this server cannot send them. */ signer?: Signer | null; routing: Routing; weather: Weather; elevation: Elevation; dataGovKey?: string }

export const point = (lngParam: number, latParam: number) => `st_setsrid(st_makepoint($${lngParam}, $${latParam}), 4326)::geography`
export const latlng = (col: string) => `json_build_object('lat', st_y(${col}::geometry), 'lng', st_x(${col}::geometry))`

export async function audit(q: Sql, actor: { id: string | null; role: string }, action: string, entity: string, entityId: string | null, detail: object = {}) {
  await q.query('insert into audit_logs(actor_id, actor_role, action, entity, entity_id, detail) values ($1,$2,$3,$4,$5,$6::jsonb)', [actor.id, actor.role, action, entity, entityId, JSON.stringify(detail)])
}

export type NoticeType = 'emergency_warning' | 'incident_status' | 'evacuation_advisory' | 'responder_assignment' | 'authority_approval' | 'offline_sync' | 'general_safety'
/** In-app delivery only. External push and SMS are logged as not configured, never as sent. */
export async function notify(s: Services, userIds: string[], n: { type: NoticeType; title: string; body: string; severity?: number; incidentId?: string | null; simulated?: boolean }) {
  for (const uid of new Set(userIds)) {
    const [{ id }] = await s.db.query<{ id: string }>('insert into notifications(user_id, type, title, body, severity, incident_id, is_simulated) values ($1,$2,$3,$4,$5,$6,$7) returning id',
      [uid, n.type, n.title, n.body, n.severity ?? 1, n.incidentId ?? null, n.simulated ?? false])
    await s.db.query(`insert into notification_delivery_logs(notification_id, channel, status, detail) values ($1,'in_app','stored',null), ($1,'push','not_configured','No push service is configured')`, [id])
    await s.bus.emit('notification.created', { to: 'user', userId: uid }, { id, type: n.type, title: n.title, severity: n.severity ?? 1 })
  }
}
export const staffIds = async (s: Services) => (await s.db.query<{ user_id: string }>(`select distinct user_id from user_roles where role in ('AUTHORITY','ADMIN')`)).map((r) => r.user_id)
export const liveSimulation = async (q: Sql) => (await q.query<{ id: string; status: string; connectivity_ok: boolean; started_at: string }>(`select id, status, connectivity_ok, started_at from simulation_runs where status in ('running','paused')`))[0] ?? null
