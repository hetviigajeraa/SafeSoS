import type { NextFunction, Request, Response } from 'express'
import { HttpError } from '../utils/http.ts'
import { log } from '../utils/logger.ts'

const send = (res: Response, status: number, code: string, message: string, fields: Record<string, string> = {}) =>
  void res.status(status).json({ success: false, error: { code, message, details: Object.entries(fields).map(([field, m]) => ({ field, message: m })) } })

/** Every failure leaves through here. Unknown errors are logged in full and answered in general terms. */
export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return void res.end()
  if (err instanceof HttpError) return send(res, err.status, err.code, err.message, err.fields)
  if (err?.type === 'entity.too.large') return send(res, 413, 'TOO_LARGE', 'That upload is too large.')
  if (err?.type === 'entity.parse.failed') return send(res, 400, 'INVALID_JSON', 'The request body is not valid JSON.')
  if (err?.code === '23505') return send(res, 409, 'CONFLICT', 'That was already recorded.')
  log.error('unhandled error', { requestId: req.id, method: req.method, path: req.route?.path, err })
  send(res, 500, 'INTERNAL_ERROR', 'Something went wrong on our side. Try again.')
}
