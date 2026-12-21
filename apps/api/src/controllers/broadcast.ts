import { BroadcastCancel, BroadcastConfirm, BroadcastInput, BroadcastSync } from '@safesos/shared/broadcast'
import * as b from '../services/broadcast.ts'
import type { Services } from '../services/context.ts'
import { created, endpoint, IdParam, ok } from '../utils/http.ts'

export const broadcastController = (s: Services) => ({
  list: endpoint({}, async ({ user }) => { const { items, ...meta } = await b.listBroadcasts(s, user); return ok(items, meta) }),
  create: endpoint({ body: BroadcastInput }, async ({ user, body }) => { const r = await b.createBroadcast(s, user, body); return (r.repeated ? ok : created)(r.alert, { repeated: r.repeated }) }),
  confirm: endpoint({ params: IdParam, body: BroadcastConfirm }, async ({ user, params, body }) => ok(await b.confirmBroadcast(s, user, params.id, body.areaName))),
  cancel: endpoint({ params: IdParam, body: BroadcastCancel }, async ({ user, params, body }) => ok(await b.cancelBroadcast(s, user, params.id, body.reason))),
  sync: endpoint({ body: BroadcastSync }, async ({ user, body }) => ok(await b.syncDevice(s, user, body))),
})
