import { ALERT_SEVERITIES, AlertContent, type Broadcast, type BroadcastInput, type PublicKeyInfo, type SyncReply, type WireAlert } from '@safesos/shared/broadcast'
import { create } from 'zustand'
import { useGeo } from '../../app/ui.ts'
import { api, ApiFailure, canSend, isStaff, useNet, useSession } from '../../lib/api.ts'
import { queryClient, useLive } from '../../lib/live.ts'
import { allOutgoing, allWarnings, dropOutgoing, dropWarning, putOutgoing, putWarning, type Check, type Outgoing, type Warning } from './store.ts'

export const useWarnings = create<{ items: Warning[]; outgoing: Outgoing[]; openId: string | null; lastSyncAt: string | null }>(() => ({ items: [], outgoing: [], openId: null, lastSyncAt: null }))
const uid = () => useSession.getState().me?.id ?? ''
export const refreshWarnings = async () => { const u = uid(); useWarnings.setState(u ? { items: await allWarnings(u), outgoing: await allOutgoing(u) } : { items: [], outgoing: [], openId: null }) }

export const isActive = (w: Warning, now = Date.now()) => w.check !== 'failed' && w.wire.status === 'active' && +new Date(w.content.expiresAt) > now
/** Most serious first, then newest. */
export const byUrgency = (a: Warning, b: Warning) => ALERT_SEVERITIES.indexOf(b.content.severity) - ALERT_SEVERITIES.indexOf(a.content.severity) || b.content.issuedAt.localeCompare(a.content.issuedAt)

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
export async function checkSignature(w: Pick<WireAlert, 'payload' | 'signature' | 'keyId'>, key: PublicKeyInfo | null): Promise<Check> {
  if (!globalThis.crypto?.subtle || !key) return 'unchecked'                                   // plain http on a phone has no crypto API
  if (key.keyId !== w.keyId) return 'failed'
  try {
    const k = await crypto.subtle.importKey('jwk', key.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'])
    return (await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, bytes(w.signature), new TextEncoder().encode(w.payload))) ? 'verified' : 'failed'
  } catch { return 'failed' }
}

const said = (w: Warning): Warning['told'] => (w.seenAt ? 'seen' : 'delivered')
/** Uses a position this tab already has. Never asks for one, and rounds it to about 100 m. */
function hereNow() {
  const g = useGeo.getState()
  return g.source === 'device' && g.at && g.when && Date.now() - +new Date(g.when) < 30 * 60_000 ? { lat: +g.at.lat.toFixed(3), lng: +g.at.lng.toFixed(3) } : null
}

/** Sends what the server has not heard, then collects. A receipt is only written after the alert is stored and checked here. */
async function collect(user: string) {
  for (let round = 0; round < 3; round++) {
    const mine = await allWarnings(user), untold = mine.filter((w) => w.check !== 'failed' && w.told !== said(w))
    const r = await api<SyncReply>('/broadcasts/sync', { body: { location: hereNow(), receipts: untold.slice(0, 50).map((w) => ({ id: w.id, deliveredAt: w.deliveredAt, seenAt: w.seenAt })) }, signal: AbortSignal.timeout(15_000) })
    if (uid() !== user) return
    const sent = new Map(untold.map((w) => [w.id, said(w)]))
    const known = new Map((await allWarnings(user)).map((w) => [w.id, w]))                    // read again: the person may have pressed the button meanwhile
    for (const id of r.confirmed) { const w = known.get(id), told = sent.get(id); if (w && told) { const next = { ...w, told }; known.set(id, next); await putWarning(next) } }
    let fresh = false
    for (const wire of r.alerts) {
      const old = known.get(wire.id)
      if (old && old.wire.payload === wire.payload && old.check !== 'failed') { if (old.wire.status !== wire.status) await putWarning({ ...old, wire }); continue }
      const content = AlertContent.safeParse(JSON.parse(wire.payload))
      if (!content.success || content.data.id !== wire.id) continue
      const check = await checkSignature(wire, r.key)
      await putWarning({ key: `${user}:${wire.id}`, userId: user, id: wire.id, wire, content: content.data, check, deliveredAt: new Date().toISOString(), seenAt: null, told: 'nothing' })
      if (check !== 'failed') fresh = true
    }
    for (const w of known.values()) if (Date.now() - +new Date(w.content.expiresAt) > 7 * 86_400_000) await dropWarning(w.key)
    useWarnings.setState({ lastSyncAt: new Date().toISOString() })
    if (!fresh && untold.length <= 50) return
  }
}

/* ------------------------------------------------------- officer's outbox */
async function push(o: Outgoing): Promise<Broadcast | null> {
  if (+new Date(o.input.expiresAt) <= Date.now()) { await putOutgoing({ ...o, state: 'refused', error: 'It expired before this device could reach the server. Nobody received it.' }); return null }
  try {
    const a = await api<Broadcast>('/broadcasts', { body: o.input, signal: AbortSignal.timeout(15_000) })
    await dropOutgoing(o.key); void queryClient.invalidateQueries({ queryKey: ['broadcasts'] })
    return a
  } catch (e) {
    if (e instanceof ApiFailure && [400, 403, 409, 422].includes(e.status)) { await putOutgoing({ ...o, state: 'refused', error: Object.values(e.fields)[0] ?? e.message }); throw e }
    await putOutgoing({ ...o, state: 'waiting', input: { ...o.input, queuedOffline: true } })
    return null
  }
}
/** Stored before any network call. Returns the server's copy, or null when it is waiting for a connection. */
export async function prepareBroadcast(input: BroadcastInput): Promise<Broadcast | null> {
  const o: Outgoing = { key: input.idempotencyKey, userId: uid(), input, state: 'waiting', error: null, createdAt: new Date().toISOString() }
  await putOutgoing(o)
  try {
    if (!canSend()) { await putOutgoing({ ...o, input: { ...input, queuedOffline: true } }); return null }
    return await push(o)
  } catch (e) { await dropOutgoing(o.key); throw e } finally { await refreshWarnings() }       // refused while the form is open: the form shows why and keeps the text
}
export const discardOutgoing = async (key: string) => { await dropOutgoing(key); await refreshWarnings() }

/* ----------------------------------------------------------------- running */
let running = false, again = false
export async function syncWarnings() {
  const user = uid()
  if (!user || !canSend()) return refreshWarnings()
  if (running) { again = true; return }
  running = true
  try {
    await navigator.locks.request('safesos-broadcast', async () => {                          // one tab at a time
      if (isStaff(useSession.getState().me)) for (const o of await allOutgoing(user)) if (o.state === 'waiting') await push(o).catch(() => {})
      await collect(user)
    })
  } catch { /* still offline, or the server refused; the next trigger tries again */ } finally { running = false; await refreshWarnings() }
  if (again) { again = false; void syncWarnings() }
}
export async function markSeen(w: Warning) {
  if (!w.seenAt) await putWarning({ ...w, seenAt: new Date().toISOString() })
  useWarnings.setState({ openId: null }); await refreshWarnings(); void syncWarnings()
}
export function startWarnings() {
  void refreshWarnings().then(syncWarnings)
  const go = () => void syncWarnings()
  const stopNet = useNet.subscribe((n, p) => { if ((n.online && !p.online) || (n.reachable && !p.reachable) || (!n.simulatedOutage && p.simulatedOutage)) go() })
  const stopLive = useLive.subscribe((n, p) => { if (n.connected && !p.connected) go() }), stopGeo = useGeo.subscribe((n, p) => { if (n.source === 'device' && n.when !== p.when && !p.at) go() })
  const shown = () => { if (document.visibilityState === 'visible') go() }
  document.addEventListener('visibilitychange', shown)
  const timer = setInterval(go, 60_000)
  return () => { stopNet(); stopLive(); stopGeo(); document.removeEventListener('visibilitychange', shown); clearInterval(timer); useWarnings.setState({ items: [], outgoing: [], openId: null }) }
}
