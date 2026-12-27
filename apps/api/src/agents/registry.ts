import { AGENT_LABEL, AGENTS, type AgentInfo, type AgentName } from '@safesos/shared'
import type { Sql } from '../db/client.ts'
import { agentStats } from '../repositories/operations.ts'
import { advisoryAgent, escapeAgent, offlineAgent, riskAgent, triageAgent } from './definitions.ts'
import { visionAgent } from './vision.ts'
import { voiceAgent } from './voice.ts'

export const REGISTRY = { escape: escapeAgent, triage: triageAgent, risk: riskAgent, offline: offlineAgent, advisory: advisoryAgent, vision: visionAgent, voice: voiceAgent }

const ABOUT: Record<AgentName, Pick<AgentInfo, 'purpose' | 'inputs' | 'outputs' | 'usesAi'>> = {
  escape: { purpose: 'Compares road routes to open shelters and ranks them by how much known hazard each one crosses.', inputs: ['Start point', 'Active hazard zones', 'Road network', 'Open shelters'], outputs: ['Ranked routes', 'Hazard crossings', 'Confidence and limits'], usesAi: false },
  triage: { purpose: 'Classifies each report, recommends a priority, groups related reports and suggests a responder.', inputs: ['Report text and category', 'People affected', 'Nearby recent reports', 'Free responders'], outputs: ['Priority with reason', 'Report group', 'Responder recommendation'], usesAi: true },
  risk: { purpose: 'Scores each area from 0 to 100 with a weighted formula, checks which areas could be cut off, and proposes preparedness for a person to approve.', inputs: ['Hazard overlap', 'Rain now', 'Monthly rain history', 'Ground elevation', 'Road links out', 'Open incidents', 'Shelter distance'], outputs: ['Score per area', 'Weighted factors', 'Isolation level', 'Preparedness proposal'], usesAi: false },
  offline: { purpose: 'Records every report that was saved without a connection and ignores repeat deliveries.', inputs: ['Report key', 'Time saved on the device'], outputs: ['Delivery record', 'Duplicate result', 'Delay'], usesAi: false },
  advisory: { purpose: 'Drafts a warning in English, Hindi and Marathi. Safety instructions come from reviewed guidance.', inputs: ['Hazard zone', 'Affected area', 'Audience', 'Reviewed instructions'], outputs: ['Draft for a chosen audience and languages', 'Output checks', 'Approval request'], usesAi: true },
  vision: { purpose: 'Looks at camera frames and listens to the person, notes visible hazards for a person to check, and asks the escape agent for exits and routes. Hard safety rules check every reply.', inputs: ['Camera frame, with consent', 'What the person says', 'Verified building record', 'Hazard records near them'], outputs: ['Short spoken reply in en/hi/mr', 'Visible hazard observations', 'Indoor exits and outdoor route'], usesAi: true },
  voice: { purpose: 'Converts unstructured emergency voice transcripts into structured emergency intelligence using a bounded OBSERVE-REASON-TOOL-EXECUTE-EVALUATE-REPORT loop and coordinates existing SafeSOS agents.', inputs: ['Voice transcript', 'Confirmed GPS location (optional)', 'Language'], outputs: ['Structured incident fields', 'Missing critical info', 'Tool & agent execution trace', 'Confirmed incident ID'], usesAi: true },
}

export async function describeAgents(q: Sql): Promise<AgentInfo[]> {
  const stats = await agentStats(q)
  return AGENTS.map((name) => {
    const x = stats.find((r) => r.agent === name)
    return { name, label: AGENT_LABEL[name], ...ABOUT[name], permissions: REGISTRY[name].permissions, tools: [...REGISTRY[name].tools], runs: x?.runs ?? 0, failed: x?.failed ?? 0, running: x?.running ?? 0, avgMs: x?.avgMs ?? null, latest: x?.latest ?? null }
  })
}
