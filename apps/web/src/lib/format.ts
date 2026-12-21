import type { Priority } from '@safesos/shared'

export const km = (m: number) => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`)
export const mins = (s: number) => (s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`)
export const ago = (d: string | null | undefined) => {
  if (!d) return 'never'
  const s = Math.max(0, (Date.now() - +new Date(d)) / 1000)
  return s < 45 ? 'just now' : s < 5400 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`
}
export const clock = (d: string) => new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false })
export const stamp = (d: string) => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
export const pct = (n: number) => `${Math.round(n * 100)}%`
export const compact = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1, notation: n >= 10000 ? 'compact' : 'standard' }).format(n)
/** Status colours. They always appear with a label or an icon, never alone. */
export const PRIORITY_COLOR: Record<Priority, string> = { P1: '#e65c55', P2: '#f07848', P3: '#e5c66b', P4: '#83b9a0' }
export const riskColor = (s: number | null | undefined) => (s == null ? '#828e85' : s >= 75 ? '#e65c55' : s >= 50 ? '#f07848' : s >= 25 ? '#e5c66b' : '#83b9a0')
export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')
