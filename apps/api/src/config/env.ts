import { z } from 'zod'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const blank = (v: unknown) => (v === '' ? undefined : v)
const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(8787),
  WEB_ORIGIN: z.string().default('http://localhost:5190'),
  DATABASE_URL: z.preprocess(blank, z.string().optional()),
  SUPABASE_URL: z.preprocess(blank, z.url().optional()),
  SUPABASE_ANON_KEY: z.preprocess(blank, z.string().optional()),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  AI_PROVIDER: z.preprocess(blank, z.enum(['gemini', 'none']).default('gemini')),
  AI_CALLS_PER_MINUTE: z.coerce.number().int().min(1).default(20),
  VISION_AI_CALLS_PER_MINUTE: z.coerce.number().int().min(1).default(30),
  /** Seconds between automatic camera frames while analysis is on. */
  VISION_FRAME_SECONDS: z.coerce.number().int().min(3).max(120).default(8),
  GEMINI_API_KEY: z.preprocess(blank, z.string().optional()),
  GEMINI_MODEL: z.preprocess(blank, z.string().default('gemini-flash-latest')),
  GEMINI_FALLBACK_MODEL: z.preprocess(blank, z.string().default('gemini-flash-lite-latest')),
  // Vision answers someone in danger, so the fast model goes first and GEMINI_MODEL is its fallback.
  VISION_GEMINI_MODEL: z.preprocess(blank, z.string().default('gemini-flash-lite-latest')),
  /** Base64 PKCS8 P-256 key that signs official alerts. The local database makes its own; production must set it. */
  BROADCAST_SIGNING_KEY: z.preprocess(blank, z.string().optional()),
  BROADCAST_MAX_PER_HOUR: z.coerce.number().int().min(1).default(6),
  /** 1 = the officer who writes an alert cannot also send it. */
  BROADCAST_TWO_PERSON: z.enum(['0', '1']).default('0').transform((v) => v === '1'),
  /** Administrator of the embedded database only. Supabase accounts get the role with "npm run grant". */
  ADMIN_EMAIL: z.preprocess(blank, z.email().toLowerCase().default('admin@safesos.test')),
  ADMIN_PASSWORD: z.preprocess(blank, z.string().min(10, 'Use at least 10 characters').max(200).optional()),
  DATA_GOV_API_KEY: z.preprocess(blank, z.string().optional()),
  ROUTING_API_URL: z.string().default('https://router.project-osrm.org'),
  ROUTING_FOOT_URL: z.string().default('https://routing.openstreetmap.de/routed-foot'),
  /** Number of proxies in front of the API. Client addresses for rate limits depend on it. */
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  /** Set to 0 when a separate process runs the background jobs. */
  WORKERS: z.coerce.number().int().min(0).max(1).default(1),
  /** 1 = this server also hosts the built website. Always on in production. */
  SERVE_WEB: z.enum(['0', '1']).default('0').transform((v) => v === '1'),
  DATA_DIR: z.string().default(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../.data')),
})
const parsed = Env.safeParse(process.env)
if (!parsed.success) throw new Error(`Invalid configuration:\n${parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n')}`)
export const env = parsed.data

/** Supabase mode needs the database and the auth server. Anything less runs the embedded database with local auth. */
export const mode: 'supabase' | 'local' = env.DATABASE_URL && env.SUPABASE_URL && env.SUPABASE_ANON_KEY ? 'supabase' : 'local'
if (mode === 'local' && env.NODE_ENV === 'production') {
  throw new Error('Production needs DATABASE_URL, SUPABASE_URL and SUPABASE_ANON_KEY. Local auth is for development only.')
}
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..')
