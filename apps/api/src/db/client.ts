import { readFileSync, rmSync } from 'node:fs'
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { env, mode, ROOT } from '../config/env.ts'
import { log } from '../utils/logger.ts'

export type Row = Record<string, any>
export interface Sql { query<T = Row>(text: string, params?: unknown[]): Promise<T[]> }
export interface Db extends Sql {
  tx<T>(fn: (q: Sql) => Promise<T>): Promise<T>
  /** Runs reads as the signed-in user, so row level security decides what comes back. */
  asUser<T>(userId: string, fn: (q: Sql) => Promise<T>): Promise<T>
  exec(sql: string): Promise<void>
  close(): Promise<void>
}

const PATH = 'public, gis'
function withUser(db: Pick<Db, 'tx'>): Db['asUser'] {
  return (userId, fn) => db.tx(async (q) => {
    await q.query(`select set_config('request.jwt.claims', $1, true), set_config('search_path', '${PATH}', true)`, [JSON.stringify({ sub: userId, role: 'authenticated' })])
    await q.query('set local role authenticated')
    return fn(q)
  })
}

async function openPg(url: string): Promise<Db> {
  const { default: pg } = await import('pg')
  const pool = new pg.Pool({ connectionString: url, max: process.env.SAFESOS_SERVERLESS ? 3 : 7, idleTimeoutMillis: process.env.SAFESOS_SERVERLESS ? 5000 : 30_000, connectionTimeoutMillis: 15_000, onConnect: (c: { query(q: string): Promise<unknown> }) => c.query(`set search_path to ${PATH}`), ssl: /localhost|127\.0\.0\.1/.test(url) ? false : (process.env.DATABASE_CA_CERT ? { ca: process.env.DATABASE_CA_CERT.replace(/\\n/g, '\n') } : { rejectUnauthorized: false }) })
  // Without this listener, a connection dropped by the database would stop the whole server.
  pool.on('error', (err) => log.warn('database connection dropped', { err }))
  const db: Db = {
    query: async (t, p) => (await pool.query(t, p as any[])).rows as any,
    async tx(fn) {
      const c = await pool.connect()
      try {
        await c.query('begin')
        const out = await fn({ query: async (t, p) => (await c.query(t, p as any[])).rows as any })
        await c.query('commit')
        return out
      } catch (e) { await c.query('rollback'); throw e } finally { c.release() }
    },
    asUser: (u, f) => withUser(db)(u, f),
    exec: async (s) => { await pool.query(s) },
    close: () => pool.end(),
  }
  return db
}

/** The embedded database breaks if two programs open it at once, for example a command run while the API is on. */
export async function lockFolder(dir: string, waitMs = 12_000) {
  const file = `${dir}.lock`, holder = () => { try { return Number(readFileSync(file, 'utf8')) } catch { return 0 } }
  const alive = (pid: number) => { if (!pid) return false; try { process.kill(pid, 0); return true } catch (e: any) { return e.code === 'EPERM' } }
  for (const end = Date.now() + waitMs; ;) {
    try { await writeFile(file, String(process.pid), { flag: 'wx' }); break } catch (e: any) { if (e.code !== 'EEXIST') throw e }
    const pid = holder()
    if (!alive(pid)) { rmSync(file, { force: true }); continue }
    // A restarting server needs a moment to let go.
    if (Date.now() > end) throw new Error(`The local database is in use by another program (process ${pid}). Stop "npm run dev" first. If nothing is running, delete ${file}.`)
    await new Promise((r) => setTimeout(r, 300))
  }
  const free = () => { if (holder() === process.pid) rmSync(file, { force: true }) }
  process.once('exit', free)
  return () => { process.off('exit', free); free() }
}

async function openPglite(dir?: string): Promise<Db> {
  const [{ PGlite }, { postgis }] = await Promise.all([import('@electric-sql/pglite'), import('@electric-sql/pglite-postgis')])
  if (dir) await mkdir(dir, { recursive: true })
  const unlock = dir ? await lockFolder(dir) : () => {}
  const lite = new PGlite({ dataDir: dir, extensions: { postgis } })
  await lite.waitReady
  const setPath = async () => { try { await lite.exec(`set search_path to ${PATH}`) } catch { /* schema not created yet */ } }
  await setPath()
  const db: Db = {
    query: async (t, p) => (await lite.query(t, p as any[])).rows as any,
    tx: (fn) => lite.transaction((x) => fn({ query: async (t, p) => (await x.query(t, p as any[])).rows as any })) as any,
    asUser: (u, f) => withUser(db)(u, f),
    exec: async (s) => { await lite.exec(s) },
    close: async () => { await lite.close(); unlock() },
  }
  return db
}

export const openDb = (o: { memory?: boolean } = {}): Promise<Db> =>
  mode === 'supabase' && !o.memory ? openPg(env.DATABASE_URL!) : openPglite(o.memory ? undefined : path.join(env.DATA_DIR, 'pg'))

/** Applies supabase/migrations in order, each once, recorded in safesos_migrations. */
export async function migrate(db: Db, local = mode === 'local'): Promise<string[]> {
  if (local) await db.exec(await readFile(path.join(ROOT, 'supabase/local/0000_supabase_shim.sql'), 'utf8'))
  await db.exec(`create table if not exists public.safesos_migrations (name text primary key, applied_at timestamptz not null default now());
    alter table public.safesos_migrations enable row level security;`)
  const done = new Set((await db.query<{ name: string }>('select name from public.safesos_migrations')).map((r) => r.name))
  const dir = path.join(ROOT, 'supabase/migrations')
  const applied: string[] = []
  for (const name of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue
    await db.exec(`begin;\n${await readFile(path.join(dir, name), 'utf8')}\ninsert into public.safesos_migrations(name) values ('${name}');\ncommit;`)
    applied.push(name)
  }
  await db.exec(`set search_path to ${PATH}`)
  return applied
}
