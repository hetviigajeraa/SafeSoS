import { create } from 'zustand'
import type { SosInput } from '@safesos/shared'
import { api, ApiFailure, canSend, useNet, useSession } from '../../lib/api.ts'
import { allReports, getReport, putReport, type DeliveryState, type LocalReport } from './store.ts'

export const useReports = create<{ items: LocalReport[] }>(() => ({ items: [] }))
const uid = () => useSession.getState().me?.id ?? ''
export const refreshReports = async () => { useReports.setState({ items: uid() ? await allReports(uid()) : [] }) }

async function move(r: LocalReport, state: DeliveryState, extra: Partial<LocalReport> = {}) {
  const next = { ...r, ...extra, state, history: r.state === state ? r.history : [...r.history, { state, at: new Date().toISOString() }] }
  await putReport(next); await refreshReports()
  return next
}

/** The report reaches the phone's storage before any network call, so a dropped connection cannot lose it. */
export async function createReport(input: Omit<SosInput, 'idempotencyKey' | 'createdOnDeviceAt' | 'queuedOffline'>, photo?: Blob): Promise<LocalReport> {
  const at = new Date().toISOString(), key = crypto.randomUUID()
  const r: LocalReport = { key, userId: uid(), state: 'saved', createdAt: at, attempts: 0, history: [{ state: 'saved', at }], input: { ...input, idempotencyKey: key, createdOnDeviceAt: at, queuedOffline: false }, ...(photo && { photo, photoState: 'waiting' as const }) }
  await putReport(r); await refreshReports()
  return send(r)
}

async function send(r: LocalReport): Promise<LocalReport> {
  if (!canSend()) return move(r, 'queued', { input: { ...r.input, queuedOffline: true } })
  const sending = await move(r, 'sending', { attempts: r.attempts + 1 })
  try {
    const out = await api<{ id: string; receivedAt: string }>('/incidents', { body: sending.input, signal: AbortSignal.timeout(15_000) })
    return await sendPhoto(await move(sending, 'submitted', { incidentId: out.id, receivedAt: out.receivedAt, error: undefined }))
  } catch (e) {
    // Only a clear refusal is final. Everything else goes back in the queue; the key stops duplicates.
    const f = e instanceof ApiFailure ? e : null
    if (f && [400, 409, 422].includes(f.status)) return move(sending, 'failed', { error: Object.values(f.fields)[0] ?? f.message })
    return move(sending, 'queued', { input: { ...sending.input, queuedOffline: true }, error: f?.status === 401 ? 'Sign in again to send this report.' : undefined })
  }
}

/** The photo follows the report. The SOS never waits for it, and a failed upload never undoes the SOS. */
async function sendPhoto(r: LocalReport): Promise<LocalReport> {
  if (!r.photo || r.photoState !== 'waiting' || !r.incidentId || !canSend()) return r
  try { await api(`/incidents/${r.incidentId}/evidence`, { raw: r.photo }); return await move(r, r.state, { photo: undefined, photoState: 'sent' }) }
  catch (e) { return e instanceof ApiFailure && [409, 413, 415].includes(e.status) ? move(r, r.state, { photo: undefined, photoState: 'refused' }) : r }
}

let running = false
export async function syncNow() {
  if (running || !uid() || !canSend()) return
  running = true
  try {
    await navigator.locks.request('safesos-sync', { ifAvailable: true }, async (lock) => {      // one tab at a time
      if (!lock) return
      for (const { key } of (await allReports(uid())).filter((r) => r.state !== 'submitted' && r.state !== 'failed').reverse()) {
        const r = await getReport(key)
        // a "sending" report younger than 20 s may still be in flight
        if (!r || r.state === 'submitted' || (r.state === 'sending' && Date.now() - +new Date(r.history.at(-1)!.at) < 20_000)) continue
        if ((await send(r)).state !== 'submitted') break
      }
      for (const r of await allReports(uid())) if (r.state === 'submitted' && r.photoState === 'waiting') await sendPhoto(r)
    })
  } finally { running = false; await refreshReports() }
}
export async function retryReport(key: string) { const r = await getReport(key); if (r) await send(r) }

export function startSync() {
  void refreshReports().then(syncNow)
  const stopNet = useNet.subscribe((n, p) => { if ((n.online && !p.online) || (n.reachable && !p.reachable) || (!n.simulatedOutage && p.simulatedOutage)) void syncNow() })
  const timer = setInterval(() => { if (useReports.getState().items.some((r) => (r.state !== 'submitted' && r.state !== 'failed') || r.photoState === 'waiting')) void syncNow() }, 10_000)
  return () => { stopNet(); clearInterval(timer) }
}
