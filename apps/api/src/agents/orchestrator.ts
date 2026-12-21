import { liveSimulation, notify, staffIds, type Services } from '../services/context.ts'
import { advisoryAgent, escapeAgent, offlineAgent, riskAgent, triageAgent } from './definitions.ts'
import { runAgent } from './runtime.ts'

interface IncidentCreated { incidentId: string; userId: string | null; location: { lat: number; lng: number }; quiet: boolean; simulated: boolean }

/**
 * After a restart: closes runs that were cut off, and assesses any report that was saved but never triaged.
 * The two-minute margin leaves alone work that another server is still doing.
 */
export async function recoverInterrupted(s: Services) {
  const closed = await s.db.query(`update agent_executions set status='failed', error='Interrupted when the server stopped.' where status in ('requested','running') and created_at < now() - interval '2 minutes' returning id`)
  const missed = await s.db.query(`select id, reporter_id, is_simulated, st_y(location::geometry) lat, st_x(location::geometry) lng from incidents where status='submitted' and created_at between now() - interval '1 day' and now() - interval '2 minutes' order by created_at limit 50`)
  for (const i of missed) s.bus.publish('IncidentCreated', { incidentId: i.id, userId: i.reporter_id, location: { lat: i.lat, lng: i.lng }, simulated: i.is_simulated, quiet: false })
  return { closed: closed.length, retriaged: missed.length }
}

/** Coordinates the five agents. Every hand-off between them is written here, and nowhere else. */
export function wireAgents(s: Services) {
  // One at a time, so two reports cannot create two groups for one event.
  let queue: Promise<unknown> = Promise.resolve()
  const triage = (incidentId: string) => {
    const p = queue.then(() => runAgent(s, triageAgent, 'IncidentCreated', { incidentId }, incidentId))
    queue = p.catch(() => {})
    return p
  }

  s.bus.on('IncidentCreated', async ({ incidentId, userId, location, quiet, simulated }: IncidentCreated) => {
    let t
    try { t = await triage(incidentId) } catch (e) {
      await notify(s, await staffIds(s), { type: 'authority_approval', title: 'Report needs manual triage', body: 'Automatic assessment failed. Open the incident and set the next step.', severity: 4, incidentId, simulated })
      throw e
    }
    await s.bus.emit('incident.updated', { to: 'staff' }, { id: incidentId, priority: t.priority })
    if (t.clusterId) await s.bus.emit('cluster.updated', { to: 'staff' }, { id: t.clusterId })
    if (userId) await s.bus.emit('incident.updated', { to: 'user', userId }, { id: incidentId, status: 'triaged' })
    if (t.priority === 'P1' && !quiet) await notify(s, await staffIds(s), { type: 'authority_approval', title: 'Critical report', body: `${t.reason} Review the recommended response.`, severity: 4, incidentId, simulated })
    if (userId && t.category !== 'other') {
      const plan = await runAgent(s, escapeAgent, 'IncidentTriaged', { origin: location, incidentId, requestedBy: userId }, incidentId)
      await s.bus.emit('route.updated', { to: 'user', userId }, { incidentId })
      if (plan.recommended) await notify(s, [userId], { type: 'evacuation_advisory', title: `Nearest suitable shelter: ${plan.recommended.shelterName}`, body: `${plan.recommended.reason} Move only if it is safe to leave. If you are in danger, call 112.`, severity: 2, incidentId, simulated })
    }
  })

  s.bus.on('HazardChanged', async ({ hazardZoneId, active }: { hazardZoneId: string; active: boolean }) => {
    await runAgent(s, riskAgent, 'HazardChanged', {}, hazardZoneId)
    if (active) await runAgent(s, advisoryAgent, 'HazardChanged', { hazardZoneId }, hazardZoneId)
    // Recalculate live routes that this verified or simulated hazard could affect.
    const open = await s.db.query(`select distinct on (e.requested_by, e.incident_id) e.requested_by, e.incident_id, st_y(st_startpoint(e.geometry)) lat, st_x(st_startpoint(e.geometry)) lng from evacuation_routes e
      join hazard_zones h on h.id=$1 where not e.superseded and e.created_at > now() - interval '3 hours' and h.verification <> 'unverified' and st_dwithin(e.geometry::geography, h.area, 300) limit 5`, [hazardZoneId])
    for (const r of open) {
      await runAgent(s, escapeAgent, 'HazardChanged', { origin: { lat: r.lat, lng: r.lng }, incidentId: r.incident_id, requestedBy: r.requested_by, reason: 'hazard_change' }, hazardZoneId)
      if (!r.requested_by) continue
      await s.bus.emit('route.updated', { to: 'user', userId: r.requested_by }, { incidentId: r.incident_id })
      await notify(s, [r.requested_by], { type: 'evacuation_advisory', title: 'Your route was recalculated', body: 'Hazard information near your route changed. Check the new recommendation.', severity: 3, incidentId: r.incident_id, simulated: !!(await liveSimulation(s.db)) })
    }
  })

  s.bus.on('OfflineSynced', async (p) => {
    await runAgent(s, offlineAgent, 'OfflineSynced', p, p.incidentId)
    if (!p.duplicate) await notify(s, [p.userId], { type: 'offline_sync', title: 'Saved report delivered', body: 'The report you made without a connection has reached the SafeSOS server.', incidentId: p.incidentId })
  })
}
