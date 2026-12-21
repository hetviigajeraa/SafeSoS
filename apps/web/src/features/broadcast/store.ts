import type { AlertContent, BroadcastInput, WireAlert } from '@safesos/shared/broadcast'
import { openDB, type DBSchema, type IDBPDatabase } from 'idb'

/** verified: the signature was checked on this device. unchecked: this browser cannot check it. failed: it does not match, so it is never shown as official. */
export type Check = 'verified' | 'unchecked' | 'failed'
export interface Warning { key: string; userId: string; id: string; wire: WireAlert; content: AlertContent; check: Check; deliveredAt: string; seenAt: string | null; /** What the server has confirmed hearing from us. */ told: 'nothing' | 'delivered' | 'seen' }
/** An officer's alert that has not reached the server. Nobody else can see it yet. */
export interface Outgoing { key: string; userId: string; input: BroadcastInput; state: 'waiting' | 'refused'; error: string | null; createdAt: string }

interface Schema extends DBSchema { warnings: { key: string; value: Warning }; outbox: { key: string; value: Outgoing } }
// Its own database: upgrading the one that holds unsent SOS reports could block them behind an old open tab.
let open: Promise<IDBPDatabase<Schema>> | null = null
const db = () => (open ??= openDB<Schema>('safesos-broadcast', 1, { upgrade(d) { d.createObjectStore('warnings', { keyPath: 'key' }); d.createObjectStore('outbox', { keyPath: 'key' }) } }))

export const allWarnings = async (userId: string) => (await (await db()).getAll('warnings')).filter((w) => w.userId === userId).sort((a, b) => b.content.issuedAt.localeCompare(a.content.issuedAt))
export const putWarning = async (w: Warning) => { await (await db()).put('warnings', w) }
export const dropWarning = async (key: string) => { await (await db()).delete('warnings', key) }
export const allOutgoing = async (userId: string) => (await (await db()).getAll('outbox')).filter((o) => o.userId === userId).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
export const putOutgoing = async (o: Outgoing) => { await (await db()).put('outbox', o) }
export const dropOutgoing = async (key: string) => { await (await db()).delete('outbox', key) }
/** On sign-out. Alerts an officer has not sent stay, tied to their account, like unsent SOS reports. */
export const wipeWarnings = async () => { await (await db()).clear('warnings') }
