import { existsSync } from 'node:fs'
import path from 'node:path'
import express, { type Express } from 'express'
import helmet from 'helmet'
import { env, mode, ROOT } from './config/env.ts'
import { cspDirectives, PERMISSIONS } from './csp.ts'

const DIST = path.join(ROOT, 'apps/web/dist')

/** Online, one service hosts the API and the website, so there is one address and no cross-origin setup. */
export function webHeaders(app: Express) {
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' }, contentSecurityPolicy: { useDefaults: false, directives: cspDirectives(mode === 'supabase' ? env.SUPABASE_URL : undefined) } }))
  app.use((_q, r, next) => { r.setHeader('Permissions-Policy', PERMISSIONS); next() })
}

export function serveWeb(app: Express) {
  if (!existsSync(path.join(DIST, 'index.html'))) throw new Error('The website is not built. Run "npm run build" first.')
  const page = path.join(DIST, 'index.html')
  // File names in /assets change with their content. Everything else must be checked again, or old versions would stick.
  app.use(express.static(DIST, { index: false, setHeaders: (r, file) => { r.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache') } }))
  app.use((q, r, next) => {
    if (q.method !== 'GET' || q.path.startsWith('/api/') || path.extname(q.path) || !q.accepts('html')) return next()
    r.setHeader('Cache-Control', 'no-cache'); r.sendFile(page)
  })
}
