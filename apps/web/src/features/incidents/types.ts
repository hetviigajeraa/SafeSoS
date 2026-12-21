import type { Category, Incident, IncidentStatus, Priority, RouteOption, TimelineEntry, Verification } from '@safesos/shared'

export interface IncidentDetail {
  incident: Incident
  history: TimelineEntry[]
  evidence: { id: string; contentType: string; byteSize: number; createdAt: string }[]
  classification: { priority: Priority; ruleFloor: Priority; reason: string; signals: string[]; confidence: number; engine: string; createdAt: string } | null
  routes: (RouteOption & { createdAt: string })[]
  approvals: { id: string; kind: string; status: string; title: string; decisionNote: string | null; decidedAt: string | null }[]
  priorityHistory: { from: Priority | null; to: Priority; reason: string; createdAt: string }[]
  related: { id: string; category: Category; description: string; priority: Priority | null; status: IncidentStatus; verification: Verification; duplicateOf: string | null; createdAt: string }[]
  nextStatuses: IncidentStatus[]
}
