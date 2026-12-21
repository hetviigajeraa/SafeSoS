import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { env, mode } from './config/env.ts'
import { migrate, openDb, type Db } from './db/client.ts'
import { Bus } from './events/bus.ts'
import { createAi } from './ai/provider.ts'
import { firstOf, openMeteo, openMeteoElevation, osrm } from './data-sources/geo.ts'
import { checkPassword, hashPassword, localAuth, supabaseAuth, type Auth } from './middleware/auth.ts'
import { createApp } from './app.ts'
import { point, type Services } from './services/context.ts'
import { seedDatasets } from './data-sources/datasets.ts'
import { wireAgents } from './agents/orchestrator.ts'
import { sachet } from './data-sources/sachet.ts'
import { seedDemoBuilding, seedDemoPlaces } from './services/simulation.ts'
import { loadSigner } from './services/signing.ts'
import { startVisionRetention } from './services/vision.ts'

/** Development accounts, embedded database only. Passwords are random and written to the git-ignored data folder. */
export async function seedDemoAccounts(db: Db, save: boolean) {
  if (mode !== 'local') throw new Error('Demo accounts are only for the embedded development database.')
  const people = [['CITIZEN', 'Demo Citizen'], ['AUTHORITY', 'Demo Authority'], ['RESPONDER', 'Demo Responder A1']] as const
  const made: Record<string, string> = {}
  for (const [role, name] of people) {
    const email = `demo.${role.toLowerCase()}@safesos.test`, password = randomBytes(9).toString('base64url')
    const [u] = await db.query<{ id: string }>('insert into auth.users(email, encrypted_password, raw_user_meta_data) values ($1,$2,$3::jsonb) on conflict (email) do nothing returning id', [email, await hashPassword(password), JSON.stringify({ full_name: name })])
    if (!u) continue
    made[email] = password
    if (role !== 'CITIZEN') await db.query('update user_roles set role=$2, jurisdiction=$3 where user_id=$1', [u.id, role, role === 'AUTHORITY' ? 'Mumbai' : null])
    else await db.query(`update citizen_profiles set home_location=${point(2, 3)} where user_id=$1`, [u.id, 72.8476, 19.0603])
    if (role === 'RESPONDER') await db.query(`update responders set user_id=$1 where name='Demo Responder A1'`, [u.id])
  }
  if (save && Object.keys(made).length) {
    const file = path.join(env.DATA_DIR, 'demo-accounts.json'), before = await readFile(file, 'utf8').then(JSON.parse).catch(() => ({}))
    await mkdir(env.DATA_DIR, { recursive: true }); await writeFile(file, JSON.stringify({ ...before, ...made }, null, 2))
  }
}

/**
 * The administrator of the embedded database. There is no one-click sign-in for it.
 * ADMIN_PASSWORD sets the password. Without it a random one is made once and written to the git-ignored data folder.
 */
export async function seedAdmin(db: Db, save: boolean) {
  if (mode !== 'local') throw new Error('On Supabase, grant ADMIN to a real account with: npm run grant')
  // An earlier version had an open account with every role. It loses them, so sessions already open on it lose them too.
  await db.query(`delete from user_roles where role <> 'CITIZEN' and user_id=(select id from auth.users where email='demo.all@safesos.test')`)
  await db.query(`update responders set user_id=null where user_id=(select id from auth.users where email='demo.all@safesos.test')`)
  const password = env.ADMIN_PASSWORD ?? randomBytes(12).toString('base64url')
  const [old] = await db.query<{ id: string; encrypted_password: string }>('select id, encrypted_password from auth.users where email=$1', [env.ADMIN_EMAIL])
  if (old) { if (env.ADMIN_PASSWORD && !(await checkPassword(password, old.encrypted_password))) await db.query('update auth.users set encrypted_password=$2 where id=$1', [old.id, await hashPassword(password)]); return }
  const [u] = await db.query<{ id: string }>('insert into auth.users(email, encrypted_password, raw_user_meta_data) values ($1,$2,$3::jsonb) returning id', [env.ADMIN_EMAIL, await hashPassword(password), JSON.stringify({ full_name: 'SafeSOS Admin' })])
  await db.query(`insert into user_roles(user_id, role) values ($1,'ADMIN'), ($1,'RESPONDER')`, [u.id])
  await db.query(`update responders set user_id=$1 where name='Demo Responder A2' and user_id is null`, [u.id])
  if (save && !env.ADMIN_PASSWORD) { await mkdir(env.DATA_DIR, { recursive: true }); await writeFile(path.join(env.DATA_DIR, 'admin-login.txt'), `SafeSOS administrator, local development only\nPage:     ${env.WEB_ORIGIN}/admin\nAdmin ID: ${env.ADMIN_EMAIL}\nPassword: ${password}\n\nTo choose your own password, set ADMIN_PASSWORD in apps/api/.env and restart the API.\n`, { mode: 0o600 }) }
}

export async function seed(db: Db, save = true) {
  await seedDatasets({ db })
  await seedDemoPlaces(db)
  await seedDemoBuilding(db)
  if (mode === 'local') { await seedDemoAccounts(db, save); await seedAdmin(db, save) }
}

export async function bootstrap(o: { memory?: boolean; rateLimits?: boolean; services?: Partial<Services>; auth?: Auth } = {}) {
  const db = await openDb({ memory: o.memory })
  if (mode === 'local' || o.memory) { await migrate(db, true); await seed(db, !o.memory) }
  const s: Services = { db, bus: new Bus(db), ai: createAi(),
    // Reports are triaged one at a time, so triage uses the fast model first and gives up early: the next SOS must not wait on a slow answer.
    triageAi: o.services && 'ai' in o.services ? o.services.ai : createAi({ ...env, GEMINI_MODEL: env.VISION_GEMINI_MODEL, GEMINI_FALLBACK_MODEL: env.GEMINI_MODEL, attemptMs: 7000, deadlineMs: 12_000 }), routing: firstOf(osrm({ base: env.ROUTING_FOOT_URL, profile: 'foot', name: 'OSRM walking routes on OpenStreetMap' }), osrm({ base: env.ROUTING_API_URL, profile: 'driving', name: 'OSRM road network on OpenStreetMap' })), weather: openMeteo(), elevation: openMeteoElevation(), alerts: sachet(), dataGovKey: env.DATA_GOV_API_KEY, ...o.services }
  // The vision copilot uses the same provider and key, with a separate per-minute budget. Tests pass their own.
  if (s.visionAi === undefined) s.visionAi = o.services && 'ai' in o.services ? o.services.ai : createAi({ ...env, GEMINI_MODEL: env.VISION_GEMINI_MODEL, GEMINI_FALLBACK_MODEL: env.GEMINI_MODEL, AI_CALLS_PER_MINUTE: env.VISION_AI_CALLS_PER_MINUTE, attemptMs: 10_000 })
  if (s.signer === undefined) s.signer = await loadSigner(o.memory)
  wireAgents(s)
  startVisionRetention(s)
  const auth = o.auth ?? (mode === 'supabase' ? supabaseAuth(env.SUPABASE_URL!, env.SUPABASE_ANON_KEY!) : await localAuth(o.memory))
  return { app: createApp(s, auth, { rateLimits: o.rateLimits ?? true }), services: s, auth, db }
}
