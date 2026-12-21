import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { SosInput } from '@safesos/shared'

/** saved: only on this phone. queued: waiting for a connection. sending: request in flight. submitted: the server confirmed it. */
export type DeliveryState = 'saved' | 'queued' | 'sending' | 'submitted' | 'failed'
export interface LocalReport { key: string; userId: string; input: SosInput; state: DeliveryState; createdAt: string; attempts: number; incidentId?: string; receivedAt?: string; error?: string; photo?: Blob; photoState?: 'waiting' | 'sent' | 'refused'; history: { state: DeliveryState; at: string }[] }

interface Schema extends DBSchema { reports: { key: string; value: LocalReport }; cache: { key: string; value: { path: string; at: string; value: any } } }
let open: Promise<IDBPDatabase<Schema>> | null = null
const db = () => (open ??= openDB<Schema>('safesos', 1, { upgrade(d) { d.createObjectStore('reports', { keyPath: 'key' }); d.createObjectStore('cache', { keyPath: 'path' }) } }))

export const cacheGet = async <T,>(path: string): Promise<{ at: string; value: T } | undefined> => (await db()).get('cache', path).catch(() => undefined)
export const cachePut = async (path: string, value: unknown) => { await (await db()).put('cache', { path, at: new Date().toISOString(), value }).catch(() => {}) }
export const putReport = async (r: LocalReport) => { await (await db()).put('reports', r) }
export const getReport = async (key: string) => (await db()).get('reports', key)
export const allReports = async (userId: string) => (await (await db()).getAll('reports')).filter((r) => r.userId === userId).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
/** Clears cached data. Unsent reports stay, tied to the account that wrote them, so signing out never loses an SOS. */
export async function wipeLocal() {
  const d = await db()
  await d.clear('cache')
  for (const r of await d.getAll('reports')) if (r.state === 'submitted') await d.delete('reports', r.key)
}
