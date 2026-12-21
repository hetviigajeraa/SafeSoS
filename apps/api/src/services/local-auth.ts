import { randomBytes } from 'node:crypto'
import type { SignInInput, SignUpInput } from '@safesos/shared'
import type { z } from 'zod'
import { env } from '../config/env.ts'
import { checkPassword, hashPassword, sha256, type Auth } from '../middleware/auth.ts'
import { HttpError } from '../utils/http.ts'
import type { Services } from './context.ts'

interface Account { id: string; email: string }

/** Accounts for the embedded development database. Supabase Auth replaces all of this when it is configured. */
export function localAccounts(s: Services, issue: NonNullable<Auth['issue']>) {
  const session = async (u: Account) => ({ token: await issue(u.id, u.email), user: { id: u.id, email: u.email } })
  return {
    async signUp(i: z.output<typeof SignUpInput>) {
      const [u] = await s.db.query<Account>('insert into auth.users(email, encrypted_password, raw_user_meta_data) values (lower($1),$2,$3::jsonb) on conflict (email) do nothing returning id, email', [i.email, await hashPassword(i.password), JSON.stringify({ full_name: i.fullName })])
      if (!u) throw new HttpError(409, 'EMAIL_IN_USE', 'An account with this email already exists. Sign in instead.', { email: 'Already registered' })
      return session(u)
    },
    async signIn(i: z.output<typeof SignInInput>) {
      const [u] = await s.db.query<Account & { encrypted_password: string }>('select id, email, encrypted_password from auth.users where email=lower($1)', [i.email])
      const match = await checkPassword(i.password, u?.encrypted_password ?? `${'00'.repeat(16)}:${'00'.repeat(32)}`)   // same work for unknown emails
      if (!u || !match) throw new HttpError(401, 'BAD_CREDENTIALS', 'That email and password do not match.')
      return session(u)
    },
    async recover(email: string) {
      const token = randomBytes(24).toString('hex')
      const [u] = await s.db.query(`update auth.users set recovery_hash=$2, recovery_expires=now() + interval '30 minutes' where email=lower($1) returning id`, [email, sha256(token)])
      // Local mode sends no email, so the developer reads the link here. Production refuses to start in local mode.
      if (u) process.stdout.write(`[local auth] Password reset link: ${env.WEB_ORIGIN.split(',')[0]}/reset?token=${token}\n`)
    },
    async reset(token: string, password: string) {
      const [u] = await s.db.query<Account>('update auth.users set encrypted_password=$2, recovery_hash=null, recovery_expires=null where recovery_hash=$1 and recovery_expires > now() returning id, email', [sha256(token), await hashPassword(password)])
      if (!u) throw new HttpError(400, 'LINK_EXPIRED', 'This reset link has expired. Request a new one.')
      return session(u)
    },
    async demoCitizen() {
      const [u] = await s.db.query<Account>(`select id, email from auth.users where email='demo.citizen@safesos.test'`)
      if (!u) throw new HttpError(404, 'NO_DEMO', 'Demo accounts have not been created yet. Run npm run db:seed.')
      return session(u)
    },
  }
}
