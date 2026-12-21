import { AGENTS, AdvisoryInput, AssignInput, DatasetImport, EvacInput, HazardInput, IncidentQuery, LatLng, NearbyQuery, PersonAccess, ProfileInput, ShelterPatch, SimEventInput } from '@safesos/shared'
import { z } from 'zod'
import { advisoryAgent, escapeAgent, riskAgent } from '../agents/definitions.ts'
import { describeAgents } from '../agents/registry.ts'
import { runAgent } from '../agents/runtime.ts'
import { importDataset } from '../data-sources/datasets.ts'
import { actorOf, isStaff } from '../middleware/auth.ts'
import { analytics } from '../repositories/analytics.ts'
import { canSeeIncident, INCIDENT_COLS } from '../repositories/incidents.ts'
import * as geo from '../repositories/intelligence.ts'
import * as repo from '../repositories/operations.ts'
import { assignManually } from '../services/approvals.ts'
import type { Services } from '../services/context.ts'
import * as ops from '../services/operations.ts'
import { listPeople, setAccess } from '../services/people.ts'
import { pauseSimulation, resetSimulation, simulationEvent, startSimulation } from '../services/simulation.ts'
import { created, endpoint, IdParam, notFound, ok } from '../utils/http.ts'

const OptionalPlace = z.object({ lat: z.coerce.number().min(-90).max(90).optional(), lng: z.coerce.number().min(-180).max(180).optional(), radiusM: z.coerce.number().optional() })
  .refine((v) => (v.lat === undefined) === (v.lng === undefined), 'Send both lat and lng, or neither.')

export const accountController = (s: Services) => ({
  me: endpoint({}, async ({ user }) => ok({ id: user.id, email: user.email, roles: user.roles, profile: await s.db.asUser(user.id, (q) => repo.readProfile(q, user.id)) })),
  saveProfile: endpoint({ body: ProfileInput }, async ({ user, body }) => { await ops.saveProfile(s, user.id, body); return ok({ saved: true }) }),
  notifications: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, repo.listNotifications))),
  readNotifications: endpoint({ body: z.object({ ids: z.array(z.uuid()).max(100).optional() }) }, async ({ user, body }) => { await repo.markRead(s.db, user.id, body.ids); return ok({ read: true }) }),
})

export const adminController = (s: Services) => ({
  people: endpoint({}, async () => ok(await listPeople(s))),
  setAccess: endpoint({ params: IdParam, body: PersonAccess }, async ({ user, params, body }) => { await setAccess(s, user, params.id, body); return ok({ id: params.id }) }),
})

export const evacuationController = (s: Services) => ({
  plan: endpoint({ body: EvacInput }, async ({ user, body }) => {
    if (body.incidentId && !(await s.db.asUser(user.id, (q) => canSeeIncident(q, body.incidentId!)))) throw notFound('That incident')
    return ok(await runAgent(s, escapeAgent, isStaff(user) ? 'AuthorityRequest' : 'CitizenRequest', { origin: body.origin, incidentId: body.incidentId ?? null, requestedBy: user.id, shelterId: body.shelterId ?? null, reason: body.reason }, body.incidentId ?? null))
  }),
  plans: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, repo.listPlans))),
  route: endpoint({ params: IdParam }, async ({ user, params }) => {
    const r = await s.db.asUser(user.id, (q) => repo.routeDetail(q, params.id))
    if (!r) throw notFound('That route')
    return ok(r)
  }),
  shelters: endpoint({ query: OptionalPlace }, async ({ user, query }) => ok(await s.db.asUser(user.id, (q) => repo.listShelters(q, query.lat === undefined ? undefined : NearbyQuery.parse({ ...query, radiusM: query.radiusM ?? 20_000 }))))),
  shelter: endpoint({ params: IdParam }, async ({ user, params }) => {
    const x = await s.db.asUser(user.id, (q) => repo.shelterDetail(q, params.id))
    if (!x) throw notFound('That shelter')
    return ok(x)
  }),
  updateShelter: endpoint({ params: IdParam, body: ShelterPatch }, async ({ user, params, body }) => { await ops.updateShelter(s, user, params.id, body); return ok({ id: params.id }) }),
})

export const responderController = (s: Services) => ({
  list: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, repo.listResponders))),
  available: endpoint({ query: z.object({ incidentId: z.uuid().optional() }) }, async ({ user, query }) => ok(await s.db.asUser(user.id, (q) => repo.availableResponders(q, query.incidentId)))),
  deployments: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, repo.deployments))),
  me: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, async (q) => {
    const responder = await repo.responderByUser(q, user.id)
    if (!responder) throw notFound('Your responder record')
    return { responder, incidents: await q.query(`select ${INCIDENT_COLS} from incidents i where is_assigned_to(i.id) order by i.created_at desc limit 20`) }
  }))),
  assign: endpoint({ body: AssignInput }, async ({ user, body }) => {
    if (!(await s.db.asUser(user.id, (q) => canSeeIncident(q, body.incidentId)))) throw notFound('That incident')
    return created(await assignManually(s, body, actorOf(user)))
  }),
  location: endpoint({ params: IdParam, body: LatLng }, async ({ user, params, body }) => { await ops.updateResponderLocation(s, user, params.id, body); return ok({ id: params.id }) }),
  availability: endpoint({ params: IdParam, body: z.object({ availability: z.enum(['available', 'off_duty']) }) }, async ({ user, params, body }) => { await ops.setAvailability(s, user, params.id, body.availability); return ok({ id: params.id }) }),
})

export const intelligenceController = (s: Services) => ({
  overview: endpoint({ query: OptionalPlace }, async ({ user, query }) => ok(await ops.riskOverview(s, user, query.lat === undefined ? null : LatLng.parse(query)))),
  assessments: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, geo.listAssessments))),
  climate: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, geo.rainfallClimate))),
  weather: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, geo.recentWeather))),
  analyse: endpoint({}, async () => ok(await runAgent(s, riskAgent, 'AuthorityRequest', {}))),
  addHazard: endpoint({ body: HazardInput }, async ({ user, body }) => created(await ops.createHazard(s, user, body))),
  clearHazard: endpoint({ params: IdParam }, async ({ user, params }) => { await ops.endHazard(s, user, params.id); return ok({ id: params.id, status: 'cleared' }) }),
  advisories: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, repo.listAdvisories))),
  draftAdvisory: endpoint({ body: AdvisoryInput }, async ({ body }) => created(await runAgent(s, advisoryAgent, 'AuthorityRequest', body))),
  officialAlerts: endpoint({ query: z.object({ area: z.enum(['true', 'false']).default('false') }) }, async ({ user, query }) => {
    const { items, feed } = await s.db.asUser(user.id, async (q) => ({ items: await repo.listOfficialAlerts(q, query.area === 'true'), feed: isStaff(user) ? await geo.sourceStatuses(q) : [] }))
    return ok(items, { source: 'NDMA SACHET (CAP)', status: feed.find((f) => f.key === 'sachet') ?? null })
  }),
})

export const systemController = (s: Services) => ({
  agents: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, describeAgents), { ai: s.ai?.label ?? null })),
  runs: endpoint({ query: z.object({ agent: z.enum(AGENTS).optional() }) }, async ({ user, query }) => ok(await s.db.asUser(user.id, (q) => repo.listRuns(q, query.agent)))),
  run: endpoint({ params: IdParam }, async ({ user, params }) => {
    const r = await s.db.asUser(user.id, (q) => repo.runDetail(q, params.id))
    if (!r) throw notFound('That execution')
    return ok(r)
  }),
  audit: endpoint({ query: z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(30), entity: z.string().max(40).optional() }) }, async ({ user, query }) => {
    const rows = await s.db.asUser(user.id, (q) => repo.listAudit(q, query))
    return ok(rows.map((r) => ({ ...r, total: undefined })), { total: rows[0]?.total ?? 0, page: query.page, pageSize: query.pageSize })
  }),
  analytics: endpoint({ query: IncidentQuery }, async ({ user, query }) => ok(await s.db.asUser(user.id, (q) => analytics(q, query)))),
  integrations: endpoint({}, async ({ user }) => ok(await ops.integrations(s, user))),
  datasets: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, geo.listDatasets), { dataGovKey: !!s.dataGovKey })),
  imports: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, geo.listImports))),
  importDataset: endpoint({ body: DatasetImport }, async ({ user, body }) => ok(await importDataset(s, body, actorOf(user)))),
  startSimulation: endpoint({}, async ({ user }) => { await startSimulation(s, actorOf(user)); return ok({ status: 'running' }) }),
  pauseSimulation: endpoint({}, async ({ user }) => { await pauseSimulation(s, actorOf(user)); return ok({ status: 'paused' }) }),
  resetSimulation: endpoint({}, async ({ user }) => { await resetSimulation(s, actorOf(user)); return ok({ status: 'ended' }) }),
  simulationEvent: endpoint({ body: SimEventInput }, async ({ user, body }) => ok(await simulationEvent(s, body.type, actorOf(user)))),
  /** Server-sent events for the embedded database. Supabase projects use Supabase Realtime instead. */
  events: endpoint({}, async ({ user, res }) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    res.write('data: {"type":"connected"}\n\n')
    const stop = s.bus.subscribe({ userId: user.id, staff: isStaff(user), send: (e) => res.write(`data: ${JSON.stringify(e)}\n\n`) })
    const beat = setInterval(() => res.write(': keep-alive\n\n'), 20_000)
    res.on('close', () => { clearInterval(beat); stop() })
  }),
})
