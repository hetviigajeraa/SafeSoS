import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { env } from './config/env.ts'
import { requireUser, type Auth } from './middleware/auth.ts'
import { errorHandler } from './middleware/errors.ts'
import { limiter, requestLog } from './middleware/request.ts'
import { privateRoutes } from './routes/private.ts'
import { publicRoutes } from './routes/public.ts'
import type { Services } from './services/context.ts'
import { HttpError } from './utils/http.ts'
import { serveWeb, webHeaders } from './web.ts'

export function createApp(s: Services, auth: Auth, o = { rateLimits: true }) {
  const app = express()
  const limit = limiter(o.rateLimits)
  app.disable('x-powered-by')
  app.set('trust proxy', env.TRUST_PROXY)
  app.use(requestLog)
  const web = env.SERVE_WEB || env.NODE_ENV === 'production'
  if (web) webHeaders(app); else app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }))
  app.use(cors({ origin: env.WEB_ORIGIN.split(','), methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'], maxAge: 600 }))
  const json = express.json({ limit: '64kb' })
  // These routes set their own body limit after authentication.
  const ownLimit = (p: string) => p === '/api/v1/datasets/import' || /^\/api\/v1\/vision\/sessions\/[^/]+\/(turns|sos)$/.test(p)
  app.use((req, res, next) => (ownLimit(req.path) ? next() : json(req, res, next)))
  if (web && !process.env.SAFESOS_SERVERLESS) serveWeb(app)     // Vercel serves the website's files itself
  app.use('/api/v1', publicRoutes(s, auth, limit))
  app.use('/api/v1', requireUser(s.db, auth), privateRoutes(s, limit))
  app.use(() => { throw new HttpError(404, 'NOT_FOUND', 'There is nothing at this address.') })
  app.use(errorHandler)
  return app
}
