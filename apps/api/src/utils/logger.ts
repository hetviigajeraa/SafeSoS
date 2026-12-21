import { env } from '../config/env.ts'

type Level = 'debug' | 'info' | 'warn' | 'error'
const RANK: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 }
const SECRET = /pass(word)?|token$|secret|api[-_]?key|authorization|cookie|csv/i
const PRECISE = /^(lat|lng|location|origin|coordinates|geometry|phone|email)$/i

/** Secrets are removed, and precise personal location never reaches the log. */
export function redact(v: unknown, depth = 0): unknown {
  if (v === null || typeof v !== 'object') return typeof v === 'string' && v.length > 500 ? `${v.slice(0, 500)}...` : v
  if (v instanceof Error) return { name: v.name, message: v.message, stack: env.NODE_ENV === 'production' ? undefined : v.stack }
  if (depth > 4) return '[deep]'
  if (Array.isArray(v)) return v.slice(0, 20).map((x) => redact(x, depth + 1))
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET.test(k) || PRECISE.test(k) ? '[redacted]' : redact(x, depth + 1)]))
}
function write(level: Level, msg: string, fields: Record<string, unknown> = {}) {
  if (RANK[level] < RANK[env.LOG_LEVEL]) return
  const line = JSON.stringify({ at: new Date().toISOString(), level, msg, ...(redact(fields) as object) })
  ;(level === 'error' ? process.stderr : process.stdout).write(`${line}\n`)
}
type Fields = Record<string, unknown>
export const log = {
  debug: (m: string, f?: Fields) => write('debug', m, f), info: (m: string, f?: Fields) => write('info', m, f),
  warn: (m: string, f?: Fields) => write('warn', m, f), error: (m: string, f?: Fields) => write('error', m, f),
}
