import { DecisionInput, ReviewInput, IncidentQuery, NearbyQuery, PriorityPatch, SosInput, StatusPatch, VerificationPatch } from '@safesos/shared'
import { z } from 'zod'
import { nextStatuses } from '../domain/index.ts'
import { actorOf, isStaff } from '../middleware/auth.ts'
import * as repo from '../repositories/incidents.ts'
import { listApprovals } from '../repositories/operations.ts'
import { decide, requestReview } from '../services/approvals.ts'
import type { Services } from '../services/context.ts'
import { addEvidence, setPriority, setStatus, setVerification, submitSos } from '../services/incidents.ts'
import { reviewCluster } from '../services/operations.ts'
import { created, endpoint, IdParam, notFound, ok } from '../utils/http.ts'

export const incidentController = (s: Services) => ({
  submit: endpoint({ body: SosInput }, async ({ user, body }) => {
    const out = await submitSos(s, body, { userId: user.id, source: body.queuedOffline ? 'offline_sync' : 'app', role: actorOf(user).role })
    const data = { ...out, receivedAt: new Date().toISOString() }
    return out.created ? created(data) : ok(data)
  }),
  list: endpoint({ query: IncidentQuery }, async ({ user, query }) => {
    const { items, total } = await s.db.asUser(user.id, (q) => repo.listIncidents(q, query, user.id))
    return ok(items, { total, page: query.page, pageSize: query.pageSize })
  }),
  nearby: endpoint({ query: NearbyQuery }, async ({ user, query }) => ok(await s.db.asUser(user.id, (q) => repo.nearbyIncidents(q, query)))),
  get: endpoint({ params: IdParam }, async ({ user, params }) => {
    const staff = isStaff(user)
    const detail = await s.db.asUser(user.id, (q) => repo.incidentDetail(q, params.id, staff))
    if (!detail) throw notFound('That incident')            // the same answer for "missing" and "not yours"
    return ok({ ...detail, nextStatuses: staff || user.roles.includes('RESPONDER') ? nextStatuses(detail.incident.status, staff ? 'staff' : 'responder') : [] })
  }),
  status: endpoint({ params: IdParam, body: StatusPatch }, async ({ user, params, body }) => ok(await setStatus(s, user, params.id, body))),
  priority: endpoint({ params: IdParam, body: PriorityPatch }, async ({ user, params, body }) => ok(await setPriority(s, user, params.id, body))),
  verification: endpoint({ params: IdParam, body: VerificationPatch }, async ({ user, params, body }) => ok(await setVerification(s, user, params.id, body))),
  addPhoto: endpoint({ params: IdParam }, async ({ user, params, req }) => created(await addEvidence(s, user, params.id, req.body))),
  photo: endpoint({ params: IdParam.extend({ evidenceId: z.uuid() }) }, async ({ user, params, res }) => {
    const e = await s.db.asUser(user.id, (q) => repo.readEvidence(q, params.id, params.evidenceId))
    if (!e) throw notFound('That photo')
    res.set({ 'Content-Type': e.content_type, 'Cache-Control': 'private, max-age=3600', 'Content-Disposition': 'inline' }).send(Buffer.from(e.data))
  }),
  clusters: endpoint({}, async ({ user }) => ok(await s.db.asUser(user.id, repo.listClusters))),
  reviewCluster: endpoint({ params: IdParam, body: z.object({ status: z.enum(['verified', 'dismissed']) }) }, async ({ user, params, body }) => {
    await reviewCluster(s, user, params.id, body.status)
    return ok({ id: params.id, status: body.status })
  }),
  approvals: endpoint({ query: z.object({ status: z.enum(['pending', 'approved', 'rejected']).optional() }) }, async ({ user, query }) => ok(await s.db.asUser(user.id, (q) => listApprovals(q, query.status)))),
  decide: (decision: 'approved' | 'rejected') => endpoint({ params: IdParam, body: DecisionInput }, async ({ user, params, body }) => ok(await decide(s, params.id, decision, body, actorOf(user)))),
  review: endpoint({ params: IdParam, body: ReviewInput }, async ({ user, params, body }) => ok(await requestReview(s, params.id, body.note, actorOf(user)))),
})
