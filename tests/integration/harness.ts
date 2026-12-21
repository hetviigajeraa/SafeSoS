import { randomBytes } from 'node:crypto'
import request from 'supertest'
import { bootstrap } from '../../apps/api/src/bootstrap.ts'
import { hashPassword } from '../../apps/api/src/middleware/auth.ts'
import type { Services } from '../../apps/api/src/services/context.ts'
import type { Ai } from '../../apps/api/src/ai/types.ts'

/** Real app, real Postgres + PostGIS in memory, real RLS. Only the outside world (roads, weather, terrain) is replaced. */
export async function harness(o: { ai?: Ai | null; routingDown?: boolean } = {}) {
  const services: Partial<Services> = {
    ai: o.ai ?? null, dataGovKey: undefined,
    routing: { name: 'Test roads', routes: async (pts) => { if (o.routingDown) throw new Error('down'); const coordinates = pts.map((p) => [p.lng, p.lat]); return [{ distanceM: 1000 * pts.length, durationS: 800, coordinates }] } },
    weather: { now: async () => ({ observedAt: new Date().toISOString(), temperatureC: 28, humidityPct: 60, rainMmH: 0, windKmh: 5, source: 'test' }), dailyRain: async () => [{ date: '2020-07-01', mm: 10 }, { date: '2020-07-02', mm: 5 }] },
    elevation: { at: async (p) => p.map(() => 6) },
    alerts: { list: async () => [], detail: async () => null },
  }
  const { app, services: s, db } = await bootstrap({ memory: true, rateLimits: false, services })
  const api = request(app)
  /** Signs in as a seeded account with a password set for this test run, the same way a person would. */
  const as = async (role: 'CITIZEN' | 'AUTHORITY' | 'RESPONDER') => {
    const email = `demo.${role.toLowerCase()}@safesos.test`, password = randomBytes(12).toString('hex')
    await db.query('update auth.users set encrypted_password=$2 where email=$1', [email, await hashPassword(password)])
    return (await api.post('/api/v1/auth/local/login').send({ email, password })).body.data.token as string
  }
  const signUp = async (email: string) => (await api.post('/api/v1/auth/local/signup').send({ email, password: 'correct horse battery', fullName: 'Test Person' })).body.data as { token: string; user: { id: string } }
  /** Checks the response contract on every call, then returns the payload. Lists come back as { items, ...meta }. */
  const call = async (method: 'get' | 'post' | 'patch', path: string, token?: string, body?: object) => {
    const r = api[method](`/api/v1${path}`)
    if (token) r.set('Authorization', `Bearer ${token}`)
    const res = await (body ? r.send(body) : r)
    let data: any = res.body
    if (res.type === 'application/json') {
      if (res.body.success !== res.status < 400) throw new Error(`${method} ${path} broke the response contract: ${JSON.stringify(res.body)}`)
      if (res.body.success) data = Array.isArray(res.body.data) ? { items: res.body.data, ...res.body.meta } : res.body.data
    }
    return { status: res.status, headers: res.headers, body: data }
  }
  const sos = (o = {}) => ({ idempotencyKey: crypto.randomUUID(), category: 'trapped', description: 'Family stuck on the first floor, water still rising', location: { lat: 19.0601, lng: 72.8478 }, peopleCount: 3, ...o })
  return { app, api, s, db, as, signUp, call, sos, idle: () => s.bus.idle() }
}
export type Harness = Awaited<ReturnType<typeof harness>>
