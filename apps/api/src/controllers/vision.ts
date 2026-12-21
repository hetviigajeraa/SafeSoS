import { BuildingInput, VisionEscapeInput, VisionSosInput, VisionStart, VisionTurnInput } from '@safesos/shared/vision'
import { z } from 'zod'
import type { Services } from '../services/context.ts'
import * as v from '../services/vision.ts'
import { created, endpoint, IdParam, ok } from '../utils/http.ts'

const PlanParam = IdParam.extend({ floor: z.string().trim().min(1).max(40) })
const Near = z.object({ lat: z.coerce.number().min(-90).max(90).optional(), lng: z.coerce.number().min(-180).max(180).optional() })

export const visionController = (s: Services) => ({
  config: endpoint({}, async () => ok(v.visionConfig(s))),
  mine: endpoint({}, async ({ user }) => ok(await v.mySessions(s, user))),
  start: endpoint({ body: VisionStart }, async ({ user, body }) => created(await v.startSession(s, user, body))),
  get: endpoint({ params: IdParam }, async ({ user, params }) => ok(await v.getSession(s, user, params.id))),
  turn: endpoint({ params: IdParam, body: VisionTurnInput }, async ({ user, params, body }) => ok(await v.takeTurn(s, user, params.id, body))),
  escape: endpoint({ params: IdParam, body: VisionEscapeInput }, async ({ user, params, body }) => ok(await v.escapeOptions(s, user, params.id, body))),
  sos: endpoint({ params: IdParam, body: VisionSosInput }, async ({ user, params, body }) => created(await v.sessionSos(s, user, params.id, body))),
  end: endpoint({ params: IdParam }, async ({ user, params }) => ok(await v.endSession(s, user, params.id))),
  remove: endpoint({ params: IdParam }, async ({ user, params }) => ok(await v.deleteSession(s, user, params.id))),

  buildings: endpoint({ query: Near }, async ({ user, query }) => ok(await v.buildings(s, user, query))),
  building: endpoint({ params: IdParam }, async ({ user, params }) => ok(await v.building(s, user, params.id))),
  createBuilding: endpoint({ body: BuildingInput }, async ({ user, body }) => created(await v.saveBuilding(s, user, null, body))),
  updateBuilding: endpoint({ params: IdParam, body: BuildingInput }, async ({ user, params, body }) => ok(await v.saveBuilding(s, user, params.id, body))),
  uploadPlan: endpoint({ params: PlanParam }, async ({ user, params, req }) => created(await v.savePlan(s, user, params.id, params.floor, req.body))),
  plan: endpoint({ params: PlanParam }, async ({ user, params, res }) => {
    const p = await v.readPlan(s, user, params.id, params.floor)
    res.set({ 'Content-Type': p.content_type, 'Cache-Control': 'private, max-age=600', 'Content-Disposition': 'inline' }).send(Buffer.from(p.data))
  }),
})
