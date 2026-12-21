import { SignInInput, SignUpInput } from '@safesos/shared'
import { Router } from 'express'
import { z } from 'zod'
import { env, mode } from '../config/env.ts'
import type { Auth } from '../middleware/auth.ts'
import type { Limit } from '../middleware/request.ts'
import type { Services } from '../services/context.ts'
import { localAccounts } from '../services/local-auth.ts'
import { created, endpoint, ok } from '../utils/http.ts'

/** Everything that works without signing in. */
export function publicRoutes(s: Services, auth: Auth, limit: Limit) {
  const r = Router()
  r.get('/health', endpoint({}, async () => { await s.db.query('select 1'); return ok({ status: 'ok', database: mode }) }))
  // Public by design: the publishable key only opens what row level security allows.
  r.get('/config', endpoint({}, async () => ok({ mode, ai: s.ai?.label ?? null, supabaseUrl: mode === 'supabase' ? env.SUPABASE_URL : null, supabaseAnonKey: mode === 'supabase' ? env.SUPABASE_ANON_KEY : null, demo: mode === 'local' })))
  if (mode !== 'local' || !auth.issue) return r

  const accounts = localAccounts(s, auth.issue)
  r.use('/auth/local', limit(30, 15, 'Too many attempts. Wait a few minutes and try again.'))
  r.post('/auth/local/signup', endpoint({ body: SignUpInput }, async ({ body }) => created(await accounts.signUp(body))))
  r.post('/auth/local/login', endpoint({ body: SignInInput }, async ({ body }) => ok(await accounts.signIn(body))))
  r.post('/auth/local/recover', endpoint({ body: z.object({ email: z.email() }) }, async ({ body }) => { await accounts.recover(body.email); return ok({ sent: true }) }))
  r.post('/auth/local/reset', endpoint({ body: z.object({ token: z.string().length(48), password: SignUpInput.shape.password }) }, async ({ body }) => ok(await accounts.reset(body.token, body.password))))
  // Citizen only. Every account that can see other people's reports needs its password.
  r.post('/auth/local/demo', endpoint({ body: z.object({ role: z.literal('CITIZEN') }) }, async () => ok(await accounts.demoCitizen())))
  return r
}
