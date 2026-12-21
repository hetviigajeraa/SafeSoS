import { create } from 'zustand'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Me } from '@safesos/shared'
import { wipeWarnings } from '../features/broadcast/store.ts'
import { cacheGet, cachePut, wipeLocal } from '../features/sos/store.ts'

const BASE = `${import.meta.env.VITE_API_URL ?? ''}/api/v1`
export interface AppConfig { mode: 'supabase' | 'local'; ai: string | null; supabaseUrl: string | null; supabaseAnonKey: string | null; demo: boolean }
export class ApiFailure extends Error {
  status: number
  code: string
  fields: Record<string, string>
  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) { super(message); this.status = status; this.code = code; this.fields = fields }
}

/* ---------------------------------------------------------------- session */
interface Session { config: AppConfig | null; me: Me | null; ready: boolean; error: string | null }
export const useSession = create<Session>(() => ({ config: null, me: null, ready: false, error: null }))
let supabase: SupabaseClient | null = null
const TOKEN = 'safesos.token', CONFIG = 'safesos.config', ME = 'safesos.me'
export const realtimeClient = () => supabase

async function token(): Promise<string | null> {
  if (supabase) return (await supabase.auth.getSession()).data.session?.access_token ?? null
  return localStorage.getItem(TOKEN)
}

interface Opts { method?: string; body?: unknown; raw?: Blob; offline?: boolean; signal?: AbortSignal }
/** `offline: true` keeps the last good answer on the device and returns it when the server cannot be reached. */
export async function api<T>(path: string, o: Opts = {}): Promise<T> {
  const t = await token()
  let r: Response
  try {
    r = await fetch(BASE + path, { method: o.method ?? (o.body || o.raw ? 'POST' : 'GET'), signal: o.signal, headers: { ...(t && { Authorization: `Bearer ${t}` }), ...(o.raw ? { 'Content-Type': 'application/octet-stream' } : o.body ? { 'Content-Type': 'application/json' } : {}) }, body: o.raw ?? (o.body ? JSON.stringify(o.body) : undefined) })
    if (r.status === 502 || r.status === 503 || r.status === 504 || (r.status === 500 && !r.headers.get('content-type')?.includes('json'))) throw new TypeError('gateway')
  } catch (e) {
    if (o.signal?.aborted) throw e
    useNet.setState({ reachable: false })
    if (o.offline) { const c = await cacheGet<T>(path); if (c) return { ...c.value, cachedAt: c.at } }
    throw new ApiFailure(0, 'offline', 'SafeSOS cannot reach the server. Check your connection.')
  }
  useNet.setState({ reachable: true })
  const j = await r.json().catch(() => null)
  if (!r.ok) {
    if (r.status === 401 && useSession.getState().me) await signOut()
    throw new ApiFailure(r.status, j?.error?.code ?? 'ERROR', j?.error?.message ?? 'Something went wrong. Try again.', Object.fromEntries((j?.error?.details ?? []).map((d: { field: string; message: string }) => [d.field, d.message])))
  }
  // Lists come back as { items, ...meta }, single records as they are.
  const value = Array.isArray(j?.data) ? { items: j.data, ...j.meta } : j?.data
  if (o.offline) void cachePut(path, value)
  return value as T
}
export async function apiBlob(path: string): Promise<Blob> {
  const t = await token(), r = await fetch(BASE + path, { headers: t ? { Authorization: `Bearer ${t}` } : {} })
  if (!r.ok) throw new ApiFailure(r.status, 'error', 'The photo could not be loaded.')
  return r.blob()
}
export const authHeader = async (): Promise<Record<string, string>> => { const t = await token(); return t ? { Authorization: `Bearer ${t}` } : {} }
export const API_BASE = BASE

/* ---------------------------------------------------------------- network */
interface Net { online: boolean; reachable: boolean; simulatedOutage: boolean }
export const useNet = create<Net>(() => ({ online: navigator.onLine, reachable: true, simulatedOutage: false }))
addEventListener('online', () => useNet.setState({ online: true }))
addEventListener('offline', () => useNet.setState({ online: false }))
export const canSend = () => { const n = useNet.getState(); return n.online && !n.simulatedOutage }

/* ------------------------------------------------------------------- auth */
const stored = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') } catch { return null } }
export async function start() {
  let config: AppConfig | null
  try { config = await api<AppConfig>('/config'); localStorage.setItem(CONFIG, JSON.stringify(config)) } catch { config = stored<AppConfig>(CONFIG) }
  if (!config) return useSession.setState({ ready: true, error: 'SafeSOS cannot reach the server. Check that the API is running, then try again.' })
  if (config.mode === 'supabase' && !supabase) {
    supabase = createClient(config.supabaseUrl!, config.supabaseAnonKey!)
    supabase.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') useSession.setState({ me: null }) })
  }
  useSession.setState({ config, error: null })
  if (await token()) await loadMe().catch(() => {})
  useSession.setState({ ready: true })
}
export async function loadMe() {
  try { const me = await api<Me>('/auth/me'); localStorage.setItem(ME, JSON.stringify(me)); useSession.setState({ me }) }
  catch (e) { if (e instanceof ApiFailure && e.status === 0) { const me = stored<Me>(ME); if (me) return useSession.setState({ me }) } throw e }
}
const useToken = async (p: Promise<{ token: string }>) => { localStorage.setItem(TOKEN, (await p).token); await loadMe(); return useSession.getState().me! }
const sb = async (p: Promise<{ error: { message: string } | null }>) => { const { error } = await p; if (error) throw new ApiFailure(400, 'auth', error.message) }

export async function signIn(email: string, password: string) {
  if (supabase) { await sb(supabase.auth.signInWithPassword({ email, password })); await loadMe(); return useSession.getState().me! }
  return useToken(api('/auth/local/login', { body: { email, password } }))
}
/** Returns false when the person must confirm their email first. */
export async function signUp(v: { email: string; password: string; fullName: string }): Promise<boolean> {
  if (supabase) {
    const { data, error } = await supabase.auth.signUp({ email: v.email, password: v.password, options: { data: { full_name: v.fullName } } })
    if (error) throw new ApiFailure(400, 'auth', error.message)
    if (!data.session) return false
    await loadMe(); return true
  }
  await useToken(api('/auth/local/signup', { body: v })); return true
}
export const signInDemo = () => useToken(api('/auth/local/demo', { body: { role: 'CITIZEN' } }))
export const recover = (email: string) => (supabase ? sb(supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/reset` })) : api<void>('/auth/local/recover', { body: { email } }))
export async function resetPassword(password: string, resetToken: string | null) {
  if (supabase) { await sb(supabase.auth.updateUser({ password })); return loadMe() }
  return useToken(api('/auth/local/reset', { body: { token: resetToken ?? '', password } }))
}
export async function signOut() {
  if (supabase) await supabase.auth.signOut().catch(() => {})
  localStorage.removeItem(TOKEN); localStorage.removeItem(ME)
  await wipeWarnings().catch(() => {})
  await wipeLocal()                                     // personal data does not stay on a shared phone
  useSession.setState({ me: null })
}
export const isStaff = (me: Me | null) => !!me?.roles.some((r) => r === 'AUTHORITY' || r === 'ADMIN')
export const isAdmin = (me: Me | null) => !!me?.roles.includes('ADMIN')
export const homeFor = (me: Me) => (isAdmin(me) ? '/admin' : isStaff(me) ? '/command' : me.roles.includes('RESPONDER') ? '/responder' : '/app')
