// Turns the built website and the API into Vercel's Build Output format (.vercel/output). Run by "npm run build:vercel".
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { cspDirectives, PERMISSIONS } from './src/csp.ts'

const api = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(api, '../..'), out = path.join(root, '.vercel/output'), fn = path.join(out, 'functions/api.func')
const json = (file: string, v: unknown) => writeFileSync(file, JSON.stringify(v, null, 2))

rmSync(out, { recursive: true, force: true }); mkdirSync(fn, { recursive: true })
cpSync(path.join(root, 'apps/web/dist'), path.join(out, 'static'), { recursive: true })

await build({
  entryPoints: [path.join(api, 'src/vercel.ts')], outfile: path.join(fn, 'index.mjs'), bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'warning',
  external: ['@electric-sql/pglite', '@electric-sql/pglite-postgis', 'pg-native'],       // the embedded database is for local development only
  banner: { js: `import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url); process.env.NODE_ENV = 'production'; process.env.TRUST_PROXY ??= '1'; process.env.SAFESOS_SERVERLESS = '1';` },
})
json(path.join(fn, 'package.json'), { type: 'module' })
// Mumbai, next to the database.
json(path.join(fn, '.vc-config.json'), { runtime: 'nodejs22.x', handler: 'index.mjs', launcherType: 'Nodejs', shouldAddHelpers: false, supportsResponseStreaming: true, maxDuration: 300, regions: ['bom1'] })

const csp = Object.entries(cspDirectives(process.env.SUPABASE_URL || 'https://*.supabase.co')).map(([k, v]) => `${k} ${v.join(' ')}`).join('; ')
json(path.join(out, 'config.json'), { version: 3, routes: [
  { src: '/api/(.*)', dest: '/api' },
  { src: '/(.*)', headers: { 'Content-Security-Policy': csp, 'Permissions-Policy': PERMISSIONS, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' }, continue: true },
  { src: '/assets/(.*)', headers: { 'Cache-Control': 'public, max-age=31536000, immutable' }, continue: true },
  { handle: 'filesystem' },
  { src: '/[^.]*', dest: '/index.html' },
] })
