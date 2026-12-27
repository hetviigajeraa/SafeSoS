import express, { Router } from 'express'
import { broadcastController } from '../controllers/broadcast.ts'
import { incidentController } from '../controllers/incidents.ts'
import { accountController, adminController, evacuationController, intelligenceController, responderController, systemController } from '../controllers/operations.ts'
import { visionController } from '../controllers/vision.ts'
import { requireRole, staffOnly } from '../middleware/auth.ts'
import type { Limit } from '../middleware/request.ts'
import type { Services } from '../services/context.ts'

/** Paths, permissions and limits only. The user is already authenticated when these run. */
export function privateRoutes(s: Services, limit: Limit) {
  const r = Router()

  const account = accountController(s)
  r.get('/auth/me', account.me)
  r.post('/auth/profile', account.saveProfile)
  r.get('/notifications', account.notifications)
  r.post('/notifications/read', account.readNotifications)

  const admin = adminController(s), adminOnly = requireRole('ADMIN')
  r.get('/admin/people', adminOnly, admin.people)
  r.patch('/admin/people/:id', adminOnly, limit(60, 10), admin.setAccess)

  const incidents = incidentController(s)
  r.post('/incidents', limit(20, 10), incidents.submit)
  r.post('/sos/voice/analyze', limit(30, 10), incidents.voiceAnalyze)
  r.post('/sos/voice/submit', limit(20, 10), incidents.voiceSubmit)
  r.get('/incidents', incidents.list)
  r.get('/incidents/nearby', incidents.nearby)
  r.get('/incidents/clusters', staffOnly, incidents.clusters)
  r.patch('/incidents/clusters/:id', staffOnly, incidents.reviewCluster)
  r.get('/incidents/:id', incidents.get)
  r.patch('/incidents/:id/status', requireRole('RESPONDER', 'AUTHORITY', 'ADMIN'), incidents.status)
  r.patch('/incidents/:id/priority', staffOnly, incidents.priority)
  r.patch('/incidents/:id/verification', staffOnly, incidents.verification)
  r.post('/incidents/:id/evidence', limit(20, 10), express.raw({ type: ['image/*', 'application/octet-stream'], limit: '3mb' }), incidents.addPhoto)
  r.get('/incidents/:id/evidence/:evidenceId', incidents.photo)
  r.get('/approvals', staffOnly, incidents.approvals)
  r.post('/approvals/:id/approve', staffOnly, incidents.decide('approved'))
  r.post('/approvals/:id/reject', staffOnly, incidents.decide('rejected'))
  r.post('/approvals/:id/review', staffOnly, incidents.review)

  const evacuation = evacuationController(s)
  r.post('/evacuation/plan', limit(20, 10), evacuation.plan)
  r.get('/evacuation/plans', staffOnly, evacuation.plans)
  r.get('/evacuation/routes/:id', evacuation.route)
  r.get('/shelters', evacuation.shelters)
  r.get('/shelters/:id', evacuation.shelter)
  r.patch('/shelters/:id', staffOnly, evacuation.updateShelter)

  const responders = responderController(s)
  r.get('/responders', staffOnly, responders.list)
  r.get('/responders/available', staffOnly, responders.available)
  r.get('/responders/deployments', staffOnly, responders.deployments)
  r.get('/responders/me', requireRole('RESPONDER'), responders.me)
  r.post('/responders/assign', staffOnly, responders.assign)
  r.patch('/responders/:id/location', requireRole('RESPONDER', 'AUTHORITY', 'ADMIN'), responders.location)
  r.patch('/responders/:id/availability', requireRole('RESPONDER', 'AUTHORITY', 'ADMIN'), responders.availability)

  const intelligence = intelligenceController(s)
  r.get('/risk/overview', intelligence.overview)
  r.get('/risk/assessments', staffOnly, intelligence.assessments)
  r.get('/risk/climate', intelligence.climate)
  r.get('/risk/weather', intelligence.weather)
  r.post('/risk/analyse', staffOnly, limit(20, 5), intelligence.analyse)
  r.post('/hazards', staffOnly, limit(30, 10), intelligence.addHazard)
  r.post('/hazards/:id/clear', staffOnly, intelligence.clearHazard)
  r.get('/advisories', intelligence.advisories)
  r.post('/advisories/generate', staffOnly, limit(20, 5), intelligence.draftAdvisory)
  r.get('/alerts/official', intelligence.officialAlerts)

  // Emergency broadcasts. Only authority accounts prepare and send; any signed-in device collects its own.
  const broadcast = broadcastController(s)
  r.get('/broadcasts', staffOnly, broadcast.list)
  r.post('/broadcasts', staffOnly, limit(20, 10), broadcast.create)
  r.post('/broadcasts/sync', limit(90, 5), broadcast.sync)
  r.post('/broadcasts/:id/confirm', staffOnly, limit(10, 10), broadcast.confirm)
  r.post('/broadcasts/:id/cancel', staffOnly, limit(20, 10), broadcast.cancel)

  // SafeSOS Vision. Frames arrive as base64 JSON, so these two routes take a larger body than the 64 kB default.
  const vision = visionController(s), big = express.json({ limit: '1mb' })
  r.get('/vision/config', vision.config)
  r.get('/vision/sessions', vision.mine)
  r.post('/vision/sessions', limit(10, 10), vision.start)
  r.get('/vision/sessions/:id', vision.get)
  r.post('/vision/sessions/:id/turns', limit(90, 1), big, vision.turn)
  r.post('/vision/sessions/:id/escape', limit(20, 5), vision.escape)
  r.post('/vision/sessions/:id/sos', limit(10, 10), big, vision.sos)
  r.post('/vision/sessions/:id/end', vision.end)
  r.delete('/vision/sessions/:id', vision.remove)
  r.get('/buildings', vision.buildings)
  r.get('/buildings/:id', vision.building)
  r.post('/buildings', staffOnly, limit(30, 10), vision.createBuilding)
  r.put('/buildings/:id', staffOnly, limit(60, 10), vision.updateBuilding)
  r.put('/buildings/:id/plans/:floor', staffOnly, limit(30, 10), express.raw({ type: ['image/*', 'application/octet-stream'], limit: '5mb' }), vision.uploadPlan)
  r.get('/buildings/:id/plans/:floor', vision.plan)

  const system = systemController(s)
  r.get('/agents', staffOnly, system.agents)
  r.get('/agents/executions', staffOnly, system.runs)
  r.get('/agents/executions/:id', staffOnly, system.run)
  r.get('/audit', staffOnly, system.audit)
  r.get('/analytics', staffOnly, system.analytics)
  r.get('/system/integrations', staffOnly, system.integrations)
  r.get('/datasets', system.datasets)
  r.get('/datasets/imports', staffOnly, system.imports)
  r.post('/datasets/import', staffOnly, limit(10, 5), express.json({ limit: '4mb' }), system.importDataset)
  r.post('/simulation/start', staffOnly, system.startSimulation)
  r.post('/simulation/pause', staffOnly, system.pauseSimulation)
  r.post('/simulation/reset', staffOnly, system.resetSimulation)
  r.post('/simulation/events', staffOnly, system.simulationEvent)
  r.get('/events', system.events)
  return r
}
