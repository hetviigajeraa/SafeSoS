// Prepares the website for Cloudflare Pages in cloudflare/site/dist. Run by "npm run build:cloudflare".
import { cpSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cspDirectives, PERMISSIONS } from './src/csp.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), out = path.join(root, 'cloudflare/site/dist')
rmSync(out, { recursive: true, force: true }); cpSync(path.join(root, 'apps/web/dist'), out, { recursive: true })
const csp = Object.entries(cspDirectives(process.env.SUPABASE_URL || 'https://*.supabase.co')).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ')
writeFileSync(path.join(out, '_headers'), `/*
  Content-Security-Policy: ${csp}
  Permissions-Policy: ${PERMISSIONS}
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
/assets/*
  Cache-Control: public, max-age=31536000, immutable
`)
// Only API calls run code. Everything else is a plain file, and unknown pages open the app.
writeFileSync(path.join(out, '_routes.json'), JSON.stringify({ version: 1, include: ['/api/*'], exclude: [] }))
writeFileSync(path.join(out, '_worker.js'), `export default { fetch: (req, env) => new URL(req.url).pathname.startsWith('/api/') ? env.API.fetch(req) : env.ASSETS.fetch(req) }\n`)
