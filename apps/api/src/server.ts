import { recoverInterrupted } from './agents/orchestrator.ts'
import { bootstrap } from './bootstrap.ts'
import { env, mode } from './config/env.ts'
import { log } from './utils/logger.ts'
import { startWorkers } from './workers/index.ts'

const { app, services, db } = await bootstrap()
const server = app.listen(env.PORT, () => log.info('SafeSOS API ready', {
  url: `http://localhost:${env.PORT}/api/v1`, database: mode === 'supabase' ? 'Supabase' : 'embedded Postgres + PostGIS', agents: services.ai ? `rules + ${services.ai.label}` : 'rules only, no GEMINI_API_KEY',
}))
server.on('error', (err) => { log.error('server failed to start', { err }); process.exit(1) })
await recoverInterrupted(services).then((r) => { if (r.closed || r.retriaged) log.info('recovered interrupted work', r) }).catch((err) => log.error('recovery failed', { err }))
const stopWorkers = env.WORKERS ? startWorkers(services) : () => {}

let closing = false
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, async () => {
  if (closing) return
  closing = true
  log.info('shutting down', { signal })
  setTimeout(() => process.exit(1), 15_000).unref()        // never hang on a stuck workflow
  stopWorkers()
  server.close()
  server.closeAllConnections()
  await services.bus.idle()
  await db.close()
  process.exit(0)
})
