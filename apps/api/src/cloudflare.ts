import { handleAsNodeRequest } from 'cloudflare:node'
import { DurableObject } from 'cloudflare:workers'

/**
 * Entry point on Cloudflare. One Durable Object runs the whole API, because it keeps its memory and its database
 * connections between requests, which plain Workers do not. The website itself is on Cloudflare Pages.
 */
const PORT = 8787
type Vars = Record<string, unknown> & { API: { idFromName(n: string): unknown; get(id: unknown, o?: object): { fetch(r: Request): Promise<Response> } } }

export class Api extends DurableObject<Vars> {
  private ready: Promise<() => Promise<void>> | null = null
  private checked = 0

  private async start() {
    for (const [k, v] of Object.entries(this.env)) if (typeof v === 'string') process.env[k] = v
    Object.assign(process.env, { NODE_ENV: 'production', TRUST_PROXY: '1', SAFESOS_SERVERLESS: '1' })
    // Imported here, not at the top, so the settings above are in place first.
    const [{ bootstrap }, { recoverInterrupted }, { runDueJobs }] = await Promise.all([import('./bootstrap.ts'), import('./agents/orchestrator.ts'), import('./workers/index.ts')])
    const { app, services } = await bootstrap()
    app.listen(PORT)
    return async () => { await recoverInterrupted(services); await runDueJobs(services) }
  }

  async fetch(req: Request): Promise<Response> {
    try {
      const upkeep = await (this.ready ??= this.start().catch((e) => { this.ready = null; throw e }))
      const res = await handleAsNodeRequest(PORT, req)
      if (Date.now() - this.checked > 60_000) { this.checked = Date.now(); void upkeep().catch((e) => console.error('upkeep failed', String(e))) }
      return res
    } catch (e) {
      console.error('server failed to start', String(e))
      return Response.json({ success: false, error: { code: 'UNAVAILABLE', message: 'SafeSOS is starting. Try again in a moment. If you are in danger, call 112.' } }, { status: 503 })
    }
  }
}

export default {
  fetch: (req: Request, env: Vars) => env.API.get(env.API.idFromName('main'), { locationHint: 'apac' }).fetch(req),
}
