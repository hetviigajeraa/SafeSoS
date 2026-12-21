import { rename } from 'node:fs/promises'
import path from 'node:path'
import { TriageLlmOutput } from '@safesos/shared'
import { createAi } from './ai/provider.ts'
import { seed } from './bootstrap.ts'
import { env, mode } from './config/env.ts'
import { migrate, openDb } from './db/client.ts'

const online = process.argv.includes('--online'), [cmd, a, b] = process.argv.slice(2).filter((x) => x !== '--online')
const say = (t: string) => process.stdout.write(`${t}\n`)

if (cmd === 'reset') {
  if (mode !== 'local') throw new Error('Reset only works on the embedded database.')
  const to = path.join(env.DATA_DIR, `pg-old-${Date.now()}`)
  await rename(path.join(env.DATA_DIR, 'pg'), to).then(() => say(`Old database moved to ${to}. A fresh one is created on the next start.`), () => say('There is no local database to reset.'))
} else if (cmd === 'ai-check') {
  const ai = createAi()
  if (!ai) say('No AI provider is set up. Add GEMINI_API_KEY to apps/api/.env.')
  else {
    const out = await ai.ask({ schema: TriageLlmOutput, system: 'Classify one citizen report. P1 is an immediate threat to life, P4 is information only.', data: { description: 'Water is entering the ground floor and an older woman cannot climb the stairs.' } })
    say(`${ai.label} (${env.GEMINI_MODEL}) answered: ${out.priority}, ${out.reason}`)
  }
} else if (cmd === 'check') {
  if (mode !== 'supabase') throw new Error('Fill in DATABASE_URL in apps/api/.env.online first.')
  const db = await openDb()
  // The driver's message never contains the password.
  try { await db.query('select 1'); say('Connected. The online database is ready.') }
  catch (e: any) { say(e?.code === '28P01' || /password|SASL/i.test(e?.message) ? 'The password is wrong. Run this again, or reset it in Supabase under Database > Settings.' : `Could not connect: ${e?.message}`); process.exitCode = 1 }
  finally { await db.close() }
} else if (cmd === 'migrate' || cmd === 'seed' || cmd === 'grant') {
  // The "online" script passes this, so a missing setting can never send these commands to the local database instead.
  if (online && mode !== 'supabase') throw new Error('Fill in DATABASE_URL in apps/api/.env.online first.')
  const db = await openDb()
  try {
    const applied = await migrate(db)
    if (cmd === 'migrate') say(`Applied: ${applied.join(', ') || 'nothing new'}`)
    else if (cmd === 'seed') { await seed(db); say('Datasets and demo places are ready.') }
    else {
      if (!a || !['CITIZEN', 'AUTHORITY', 'RESPONDER', 'ADMIN'].includes(b)) throw new Error('Usage: npm run grant -w @safesos/api -- <email> <CITIZEN|AUTHORITY|RESPONDER|ADMIN>')
      const r = await db.query('insert into user_roles(user_id, role) select id, $2 from auth.users where email=lower($1) on conflict (user_id, role) do update set role=excluded.role returning user_id', [a, b])
      say(r.length ? `${a} now has ${b}` : `No account for ${a}. Ask them to sign up first.`)
    }
  } finally { await db.close() }
} else say('Commands: check, migrate, seed, grant, reset, ai-check')
