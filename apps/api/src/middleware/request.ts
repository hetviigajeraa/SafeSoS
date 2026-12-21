import { randomUUID } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { env } from '../config/env.ts'
import { HttpError } from '../utils/http.ts'
import { log } from '../utils/logger.ts'

declare global { namespace Express { interface Request { id: string } } }

/** One log line per request. The path is logged without its query string, which can hold a location. */
export function requestLog(req: Request, res: Response, next: NextFunction) {
  req.id = randomUUID()
  res.setHeader('X-Request-Id', req.id)
  const started = performance.now()
  res.on('finish', () => {
    if (env.NODE_ENV === 'test' || req.path.endsWith('/health')) return
    log[res.statusCode >= 500 ? 'error' : 'info']('request', { requestId: req.id, method: req.method, path: req.originalUrl.split('?')[0], status: res.statusCode, ms: Math.round(performance.now() - started), role: req.user?.roles[0] })
  })
  next()
}

/** Counted per signed-in user where there is one, per address otherwise. */
export const limiter = (enabled: boolean) => (limit: number, minutes: number, message = 'Too many requests. Wait a moment and try again. If you are in danger, call 112.') => rateLimit({
  windowMs: minutes * 60_000, limit, skip: () => !enabled, standardHeaders: true, legacyHeaders: false,
  keyGenerator: (q) => q.user?.id ?? ipKeyGenerator(q.ip ?? ''),
  handler: (_q, _r, next) => next(new HttpError(429, 'RATE_LIMITED', message)),
})
export type Limit = ReturnType<typeof limiter>
