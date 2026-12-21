import { randomBytes, scrypt as _scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import type { NextFunction, Request, Response } from 'express'
import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose'
import type { Role } from '@safesos/shared'
import { env } from '../config/env.ts'
import type { Db } from '../db/client.ts'
import { forbidden, HttpError } from '../utils/http.ts'

export interface User { id: string; email: string; roles: Role[] }
declare global { namespace Express { interface Request { user: User } } }

const scrypt = promisify(_scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>
export async function hashPassword(p: string) { const s = randomBytes(16); return `${s.toString('hex')}:${(await scrypt(p, s, 32)).toString('hex')}` }
export async function checkPassword(p: string, stored: string) {
  const [s, h] = stored.split(':')
  return timingSafeEqual(await scrypt(p, Buffer.from(s, 'hex'), 32), Buffer.from(h, 'hex'))
}
export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex')

export interface Auth {
  verify(token: string): Promise<{ id: string; email: string }>
  issue?(id: string, email: string): Promise<string>
}
/** Supabase: tokens are verified against the project's published signing keys, or by the auth server for shared-secret projects. */
export function supabaseAuth(url: string, anonKey: string): Auth {
  const jwks = createRemoteJWKSet(new URL(`${url}/auth/v1/.well-known/jwks.json`))
  return {
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, jwks, { issuer: `${url}/auth/v1`, audience: 'authenticated' })
        return { id: payload.sub!, email: String(payload.email ?? '') }
      } catch (e: any) {
        if (e?.code !== 'ERR_JWKS_NO_MATCHING_KEY' && e?.code !== 'ERR_JOSE_ALG_NOT_ALLOWED' && e?.code !== 'ERR_JOSE_NOT_SUPPORTED') throw e
        const r = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anonKey, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) })
        if (!r.ok) throw e
        const u: any = await r.json()
        return { id: u.id, email: u.email ?? '' }
      }
    },
  }
}
/** Local development auth. The signing secret is random and stays in the git-ignored data folder. */
export async function localAuth(memory = false): Promise<Auth> {
  const file = path.join(env.DATA_DIR, 'jwt-secret')
  let secret: string
  if (memory) secret = randomBytes(32).toString('hex')
  else {
    secret = await readFile(file, 'utf8').catch(() => '')
    if (!secret) { secret = randomBytes(32).toString('hex'); await mkdir(env.DATA_DIR, { recursive: true }); await writeFile(file, secret) }
  }
  const key = new TextEncoder().encode(secret)
  return {
    verify: async (t) => { const { payload } = await jwtVerify(t, key, { issuer: 'safesos-local' }); return { id: payload.sub!, email: String(payload.email) } },
    issue: (id, email) => new SignJWT({ email }).setProtectedHeader({ alg: 'HS256' }).setSubject(id).setIssuer('safesos-local').setIssuedAt().setExpirationTime('12h').sign(key),
  }
}

/** Roles always come from the database, never from the token or the client. */
export function requireUser(db: Db, auth: Auth) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]
    if (!token) throw new HttpError(401, 'UNAUTHENTICATED', 'Sign in to continue.')
    let who: { id: string; email: string }
    try { who = await auth.verify(token) } catch { throw new HttpError(401, 'SESSION_EXPIRED', 'Your session has expired. Sign in again.') }
    const roles = (await db.query<{ role: Role }>('select role from user_roles where user_id = $1', [who.id])).map((r) => r.role)
    if (!roles.length) throw new HttpError(401, 'UNAUTHENTICATED', 'This account is no longer active.')
    req.user = { ...who, roles }
    next()
  }
}
export const isStaff = (u: User) => u.roles.some((r) => r === 'AUTHORITY' || r === 'ADMIN')
export const actorOf = (u: User) => ({ id: u.id, role: isStaff(u) ? (u.roles.includes('ADMIN') ? 'ADMIN' : 'AUTHORITY') : u.roles[0] })
export const requireRole = (...roles: Role[]) => (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user.roles.some((r) => roles.includes(r))) throw forbidden()
  next()
}
export const staffOnly = requireRole('AUTHORITY', 'ADMIN')
