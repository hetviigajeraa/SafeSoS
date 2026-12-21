import type { DomainEvent } from '@safesos/shared'
import type { Db } from '../db/client.ts'
import { log } from '../utils/logger.ts'

export type Audience = { to: 'staff' } | { to: 'all' } | { to: 'user'; userId: string }
interface Subscriber { userId: string; staff: boolean; send: (e: DomainEvent) => void }
type Handler = (payload: any) => Promise<void>

/**
 * Two jobs. `emit` stores a realtime event and pushes it to connected clients (Supabase Realtime
 * reads the same table). `publish` starts the server-side agent workflows for that event.
 */
export class Bus {
  private subs = new Set<Subscriber>()
  private handlers = new Map<string, Handler[]>()
  private running = new Set<Promise<unknown>>()
  constructor(private db: Db) {}

  subscribe(s: Subscriber) { this.subs.add(s); return () => { this.subs.delete(s) } }
  on(type: string, h: Handler) { this.handlers.set(type, [...(this.handlers.get(type) ?? []), h]) }

  async emit(type: string, a: Audience, payload: Record<string, unknown> = {}) {
    const userId = a.to === 'user' ? a.userId : null
    await this.db.query('insert into domain_events(type, audience, user_id, payload) values ($1,$2,$3,$4::jsonb)', [type, a.to, userId, JSON.stringify(payload)])
    const event = { type, at: new Date().toISOString(), payload }
    for (const s of this.subs) if (a.to === 'all' || (a.to === 'staff' && s.staff) || s.userId === userId) s.send(event)
  }

  /** Workflow handlers run after the response is sent. A failing handler never breaks the request. */
  publish(type: string, payload: any) {
    for (const h of this.handlers.get(type) ?? []) this.background(h(payload).catch((e) => log.error('workflow failed', { event: type, err: e })))
  }
  background(p: Promise<unknown>) {
    this.running.add(p)
    void p.finally(() => this.running.delete(p))
  }
  /** Resolves when every started workflow has finished. Used by tests and shutdown. */
  async idle() { while (this.running.size) await Promise.allSettled(this.running) }
}
