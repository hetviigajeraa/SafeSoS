import type { IncomingMessage, ServerResponse } from 'node:http'
import { waitUntil } from '@vercel/functions'
import { recoverInterrupted } from './agents/orchestrator.ts'
import { bootstrap } from './bootstrap.ts'
import type { Services } from './services/context.ts'
import { log } from './utils/logger.ts'
import { runDueJobs } from './workers/index.ts'

/** Entry point on Vercel, where nothing runs between requests. waitUntil keeps the function alive until the agents finish. */
let ready: ReturnType<typeof bootstrap> | null = null
const start = () => (ready ??= bootstrap().catch((e) => { ready = null; throw e }))

let checked = 0
async function upkeep(s: Services) {
  if (Date.now() - checked < 60_000) return
  checked = Date.now()
  await recoverInterrupted(s)
  await runDueJobs(s)
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const { app, services } = await start()
    const sent = new Promise<void>((r) => { res.once('close', () => r()) })
    waitUntil(sent.then(() => upkeep(services)).catch((err) => log.error('upkeep failed', { err })).then(() => services.bus.idle()))
    app(req as never, res as never)
  } catch (err) {
    log.error('server failed to start', { err })
    res.statusCode = 503; res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ success: false, error: { code: 'UNAVAILABLE', message: 'SafeSOS is starting. Try again in a moment. If you are in danger, call 112.' } }))
  }
}
