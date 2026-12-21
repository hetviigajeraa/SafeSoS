import type { Request, RequestHandler, Response } from 'express'
import { z } from 'zod'
import type { User } from '../middleware/auth.ts'

export class HttpError extends Error {
  status: number
  code: string
  fields: Record<string, string>
  constructor(status: number, code: string, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status; this.code = code; this.fields = fields
  }
}
export const notFound = (what: string) => new HttpError(404, 'NOT_FOUND', `${what} was not found.`)
export const forbidden = (message = 'Your account does not have access to this action.') => new HttpError(403, 'FORBIDDEN', message)

export function parse<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const r = schema.safeParse(value)
  if (r.success) return r.data
  const fields: Record<string, string> = {}
  for (const i of r.error.issues) fields[i.path.join('.') || 'body'] ??= i.message
  throw new HttpError(422, 'VALIDATION_ERROR', 'The submitted information is invalid.', fields)
}

/* --------------------------------------------------------------- responses */
export class Reply {
  readonly status: number
  readonly data: unknown
  readonly meta: Record<string, unknown>
  constructor(status: number, data: unknown, meta: Record<string, unknown> = {}) { this.status = status; this.data = data; this.meta = meta }
}
export const ok = (data: unknown, meta?: Record<string, unknown>) => new Reply(200, data, meta)
export const created = (data: unknown, meta?: Record<string, unknown>) => new Reply(201, data, meta)

/* --------------------------------------------------------------- endpoints */
interface Schemas { body?: z.ZodType; query?: z.ZodType; params?: z.ZodType }
type Out<S> = S extends z.ZodType ? z.output<S> : undefined
export interface Ctx<S extends Schemas> { user: User; body: Out<S['body']>; query: Out<S['query']>; params: Out<S['params']>; req: Request; res: Response }
export const IdParam = z.object({ id: z.uuid('That identifier is not valid.') })

/** Validates the request, runs the controller, then serialises the reply. Controllers never see raw input. */
export const endpoint = <S extends Schemas>(schemas: S, fn: (c: Ctx<S>) => Promise<Reply | void>): RequestHandler => async (req, res) => {
  const params = schemas.params && parse(schemas.params, req.params)
  const query = schemas.query && parse(schemas.query, req.query)
  const body = schemas.body && parse(schemas.body, req.body ?? {})
  const reply = await fn({ user: req.user, params, query, body, req, res } as Ctx<S>)
  if (reply) res.status(reply.status).json({ success: true, data: reply.data, meta: reply.meta })
}
