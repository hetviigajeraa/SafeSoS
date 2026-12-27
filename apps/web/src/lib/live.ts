import { QueryClient, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { create } from 'zustand'
import type { IncidentDetail } from '../features/incidents/types.ts'
import { alertCovers } from '@safesos/shared'
import type { Advisory, AgentExecution, AgentInfo, AppNotification, Approval, Cluster, HazardZone, Incident, Integration, OfficialAlert, Responder, RiskFactor, RiskZone, Shelter } from '@safesos/shared'
import { API_BASE, api, ApiFailure, authHeader, realtimeClient, useNet, useSession } from './api.ts'

export const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: true, retry: (n, e) => n < 2 && !(e instanceof ApiFailure && e.status >= 400 && e.status < 500), networkMode: 'always' }, mutations: { networkMode: 'always' } } })

/* ------------------------------------------------------------ typed reads */
export interface Overview {
  score: number | null; zones: RiskZone[]; hazards: HazardZone[]; here: { name: string; inside: boolean; assessment: { score: number; category: string; assessedAt: string } | null; hazardDistanceM: number | null
    nearestHazard: { id: string; name: string; kind: string; severity: number; verification: string; isSimulated: boolean; distanceM: number } | null } | null
  weather: { observedAt: string; temperatureC: number; humidityPct: number; rainMmH: number; windKmh: number; source: string } | null
  simulatedRainMmH: number | null; simulation: { status: 'running' | 'paused'; connectivityOk: boolean; startedAt: string } | null; cachedAt?: string
}
interface Page<T> { items: T[]; total?: number; page?: number; pageSize?: number; cachedAt?: string }
const qs = (o: Record<string, unknown>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v)); return p.size ? `?${p}` : '' }

export const useOverview = (at?: { lat: number; lng: number } | null) => useQuery({ queryKey: ['risk', at?.lat, at?.lng], queryFn: () => api<Overview>(`/risk/overview${at ? qs(at) : ''}`, { offline: true }), refetchInterval: 60_000, placeholderData: (p) => p })
export const useIncidents = (f: Record<string, unknown> = {}) => useQuery({ queryKey: ['incidents', f], queryFn: () => api<Page<Incident>>(`/incidents${qs(f)}`, { offline: true }), placeholderData: (p) => p })
export const useIncident = (id?: string | null) => useQuery({ queryKey: ['incidents', 'one', id], enabled: !!id, queryFn: () => api<IncidentDetail & { cachedAt?: string }>(`/incidents/${id}`, { offline: true }) })
export const useClusters = () => useQuery({ queryKey: ['clusters'], queryFn: () => api<Page<Cluster>>('/incidents/clusters') })
export const useApprovals = () => useQuery({ queryKey: ['approvals'], queryFn: () => api<Page<Approval>>('/approvals') })
export const useResponders = () => useQuery({ queryKey: ['responders'], queryFn: () => api<Page<Responder>>('/responders') })
export const useShelters = (at?: { lat: number; lng: number } | null) => useQuery({ queryKey: ['shelters', at?.lat, at?.lng], queryFn: () => api<Page<Shelter>>(`/shelters${at ? qs({ ...at, radiusM: 20000 }) : ''}`, { offline: true }), placeholderData: (p) => p })
export const useAnalytics = (f: Record<string, unknown> = {}) => useQuery({ queryKey: ['analytics', f], queryFn: () => api<any>(`/analytics${qs(f)}`), placeholderData: (p: any) => p })
export const useNotifications = () => useQuery({ queryKey: ['notifications'], queryFn: () => api<Page<AppNotification>>('/notifications', { offline: true }) })
export const useAdvisories = () => useQuery({ queryKey: ['advisories'], queryFn: () => api<Page<Advisory>>('/advisories', { offline: true }) })
export const useAgentRuns = () => useQuery({ queryKey: ['agents', 'all'], queryFn: () => api<Page<AgentInfo> & { ai: string | null }>('/agents') })
export const useAgentHistory = (agent: string) => useQuery({ queryKey: ['agents', 'runs', agent], queryFn: () => api<Page<AgentExecution>>(`/agents/executions?agent=${agent}`), placeholderData: (p) => p })
export const useAgentRun = (id: string | null) => useQuery({ queryKey: ['agents', 'run', id], enabled: !!id, queryFn: () => api<AgentExecution & { input: Record<string, unknown>; output: Record<string, unknown> | null }>(`/agents/executions/${id}`) })
/** Pass a place (or null when it is not known) to mark which warnings name that person's own city or state. */
export const useOfficialAlerts = (at?: { lat: number; lng: number } | null) => useQuery({ queryKey: ['alerts'], select: (d) => (at === undefined ? d : { ...d, items: d.items.map((a) => ({ ...a, areaMatch: !!at && alertCovers(`${a.headline} ${a.area ?? ''} ${a.sender ?? ''}`, at) })).sort((a, b) => +b.areaMatch - +a.areaMatch) }), queryFn: () => api<Page<OfficialAlert> & { source: string; status: { lastOkAt: string | null; lastError: string | null } | null }>('/alerts/official', { offline: true }), refetchInterval: 300_000 })
export const useIntegrations = () => useQuery({ queryKey: ['integrations'], queryFn: () => api<Page<Integration>>('/system/integrations'), refetchInterval: 60_000 })
export const useDeployments = () => useQuery({ queryKey: ['responders', 'deployments'], queryFn: () => api<Page<any>>('/responders/deployments') })
export const useClimate = () => useQuery({ queryKey: ['datasets', 'climate'], queryFn: () => api<Page<{ title: string; kind: string; url: string; publisher: string; region: string; month: number; mean: number; low: number; high: number; from: number; to: number }>>('/risk/climate') })
export const useAssessments = () => useQuery({ queryKey: ['risk', 'assessments'], queryFn: () => api<Page<{ id: string; zone: string; score: number; category: string; confidence: number; isSimulated: boolean; assessedAt: string }>>('/risk/assessments') })
export type { RiskFactor }
export const useDatasets = () => useQuery({ queryKey: ['datasets'], queryFn: () => api<{ items: any[]; dataGovKey: boolean }>('/datasets') })

/* --------------------------------------------------------------- realtime */
export const useLive = create<{ connected: boolean }>(() => ({ connected: false }))
type Listener = (e: { type: string; payload: any }) => void
const listeners = new Set<Listener>()
export const useLiveEvent = (fn: Listener) => useEffect(() => { listeners.add(fn); return () => { listeners.delete(fn) } })

const AFFECTS: Record<string, string[]> = {
  incident: ['incidents', 'analytics', 'clusters'], cluster: ['clusters', 'incidents'], approval: ['approvals', 'incidents', 'analytics'], responder: ['responders', 'analytics', 'incidents', 'me-responder'], shelter: ['shelters', 'analytics'], building: ['buildings'],
  alert: ['alerts', 'integrations'], broadcast: ['broadcasts'], hazard: ['risk', 'analytics'], risk: ['risk', 'analytics'], agent: ['agents'], notification: ['notifications'], advisory: ['advisories', 'notifications'], simulation: ['risk', 'analytics', 'incidents', 'clusters', 'responders', 'shelters', 'approvals', 'notifications', 'advisories'], route: ['incidents'], dataset: ['datasets', 'imports', 'analytics', 'risk'],
}
const pending = new Set<string>()
let flush: ReturnType<typeof setTimeout> | undefined
function received(e: { type: string; payload: any }) {
  for (const k of AFFECTS[e.type.split('.')[0]] ?? []) pending.add(k)
  clearTimeout(flush)
  flush = setTimeout(() => { for (const k of pending) void queryClient.invalidateQueries({ queryKey: [k] }); pending.clear() }, 120)      // bursts become one refresh
  for (const l of listeners) l(e)
}

/** Supabase Realtime when the project uses Supabase; otherwise the API's own event stream. */
export function startLive(): () => void {
  const sb = realtimeClient()
  const on = (connected: boolean) => { if (connected && !useLive.getState().connected) void queryClient.invalidateQueries(); useLive.setState({ connected }) }
  if (sb) {
    const ch = sb.channel('safesos').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'domain_events' }, (m) => received(m.new as any)).subscribe((s) => on(s === 'SUBSCRIBED'))
    return () => { void sb.removeChannel(ch) }
  }
  const stop = new AbortController()
  void (async () => {
    for (let wait = 1000; !stop.signal.aborted; wait = Math.min(wait * 1.6, 10_000)) {
      try {
        const r = await fetch(`${API_BASE}/events`, { headers: await authHeader(), signal: stop.signal })
        if (!r.ok || !r.body) throw new Error(String(r.status))
        useNet.setState({ reachable: true }); wait = 1000
        const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
        for (let buf = ''; ;) {
          const { done, value } = await reader.read()
          if (done) break
          buf += value
          const parts = buf.split('\n\n'); buf = parts.pop()!
          for (const p of parts) if (p.startsWith('data: ')) { const e = JSON.parse(p.slice(6)); if (e.type === 'connected') on(true); else received(e) }
        }
      } catch { /* reconnect below */ }
      if (stop.signal.aborted) return
      on(false)
      await new Promise((f) => setTimeout(f, wait))
    }
  })()
  return () => { stop.abort(); useLive.setState({ connected: false }) }
}
export const useMe = () => useSession((s) => s.me)!
