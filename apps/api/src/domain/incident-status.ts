import { STATUS_LABEL, TRANSITIONS, type IncidentStatus, type Role } from '@safesos/shared'

export type StatusCheck = { ok: true } | { ok: false; reason: 'invalid_transition' | 'needs_assignment' | 'forbidden'; message: string }

/** Statuses a person may set directly. The rest are outcomes of triage or of an approved assignment. */
const RESPONDER_MAY: IncidentStatus[] = ['en_route', 'on_site', 'resolved']
const STAFF_MAY: IncidentStatus[] = ['acknowledged', 'en_route', 'on_site', 'resolved', 'rejected']

export const canTransition = (from: IncidentStatus, to: IncidentStatus) => TRANSITIONS[from].includes(to)

export function checkStatusRequest(from: IncidentStatus, to: IncidentStatus, actor: 'staff' | 'responder'): StatusCheck {
  if (to === 'assigned' || to === 'triaged' || to === 'submitted') return { ok: false, reason: 'needs_assignment', message: 'Assign a responder to move this incident forward.' }
  if (!(actor === 'staff' ? STAFF_MAY : RESPONDER_MAY).includes(to)) return { ok: false, reason: 'forbidden', message: 'Your account cannot set this status.' }
  if (from !== to && !canTransition(from, to)) return { ok: false, reason: 'invalid_transition', message: `An incident cannot go from "${STATUS_LABEL[from]}" to "${STATUS_LABEL[to]}".` }
  return { ok: true }
}
/** What the caller could do next. The interface uses it to show only valid buttons. */
export const nextStatuses = (from: IncidentStatus, actor: 'staff' | 'responder') =>
  TRANSITIONS[from].filter((to) => checkStatusRequest(from, to, actor).ok)
export const actorKind = (roles: Role[]) => (roles.some((r) => r === 'AUTHORITY' || r === 'ADMIN') ? 'staff' : 'responder')