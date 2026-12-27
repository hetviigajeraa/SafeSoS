// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { extractVoiceRules } from '../../apps/api/src/agents/voice.ts'
import type { Ai } from '../../apps/api/src/ai/types.ts'
import { harness, type Harness } from './harness.ts'

describe('Emergency Voice Intelligence Agent (Agent 5)', () => {
  let h: Harness
  let citizen: string
  let authority: string

  beforeAll(async () => {
    h = await harness()
    citizen = await h.as('CITIZEN')
    authority = await h.as('AUTHORITY')
  })
  afterAll(() => h?.db.close())

  it('extracts fire, trapped, floor, and 4 people from natural speech deterministically', () => {
    const out = extractVoiceRules('There is a fire near my building. I am trapped on the second floor. There are three people with me.', false)
    expect(out.emergencyType).toBe('fire')
    expect(out.peopleCount).toBe(4)
    expect(out.severity).toBe('P1')
    expect(out.immediateDanger).toBe(true)
    expect(out.locationMentioned?.toLowerCase()).toContain('second floor')
    expect(out.missingInfo.some((m) => m.toLowerCase().includes('gps'))).toBe(true)
  })

  it('analyses a voice report without GPS, flags missing location, and never invents coordinates', async () => {
    const { status, body } = await h.call('post', '/sos/voice/analyze', citizen, {
      transcript: 'There is a fire near my building. I am trapped on the second floor. There are three people with me.',
      language: 'en',
    })
    expect(status).toBe(200)
    expect(body.emergencyType).toBe('fire')
    expect(body.peopleCount).toBe(4)
    expect(body.severity).toBe('P1')
    expect(body.locationConfirmed).toBe(false)
    expect(body.missingInfo.some((m: string) => /gps/i.test(m))).toBe(true)
    expect(body.steps.map((s: any) => s.phase)).toEqual(expect.arrayContaining(['OBSERVE', 'REASON', 'EVALUATE', 'REPORT']))
    expect(body.incident).toBeNull()
  })

  it('runs a real tool-calling AI loop, invokes Escape Agent, and submits a confirmed SOS to the database', async () => {
    // Attach a mock Ai implementing runTools that dynamically invokes real backend tools
    const prevAi = h.s.ai
    h.s.ai = {
      label: 'Gemini',
      ask: async () => { throw new Error('unused') },
      async runTools({ tools, onTool, schema }) {
        const escapeTool = tools.find((t) => t.name === 'run_escape_agent')!
        const respTool = tools.find((t) => t.name === 'check_responder_availability')!
        const escRes = await escapeTool.execute({ reason: 'trapped_fire' }) as { summary: string }
        onTool?.({ tool: 'run_escape_agent', args: { reason: 'trapped_fire' }, ok: true, summary: escRes.summary })
        const respRes = await respTool.execute({ emergencyType: 'fire' }) as { summary: string }
        onTool?.({ tool: 'check_responder_availability', args: { emergencyType: 'fire' }, ok: true, summary: respRes.summary })
        return {
          stepsUsed: 2,
          toolCalls: [
            { tool: 'run_escape_agent', args: { reason: 'trapped_fire' }, ok: true, summary: escRes.summary },
            { tool: 'check_responder_availability', args: { emergencyType: 'fire' }, ok: true, summary: respRes.summary },
          ],
          output: schema.parse({
            emergencyType: 'fire',
            locationMentioned: 'second floor near building',
            peopleCount: 4,
            severity: 'P1',
            immediateDanger: true,
            medicalNeed: false,
            assistanceRequired: 'Fire & rescue extraction from second floor',
            summary: 'Fire near building with caller and 3 others trapped on the second floor.',
            missingInfo: ['Confirm if smoke is entering the room or anyone is injured.'],
            recommendedWorkflows: ['Escape & Evacuation Agent', 'Triage & Command Agent'],
            confidence: 0.91,
          }),
        }
      },
    } satisfies Ai

    try {
      const loc = { lat: 19.0603, lng: 72.8476 }
      const analyzed = await h.call('post', '/sos/voice/analyze', citizen, {
        transcript: 'There is a fire near my building. I am trapped on the second floor. There are three people with me.',
        language: 'en',
        location: loc,
      })
      expect(analyzed.status).toBe(200)
      expect(analyzed.body.engine).toContain('Gemini (tool-calling loop')
      expect(analyzed.body.steps.some((s: any) => s.phase === 'SELECT_TOOL' && s.tool === 'run_escape_agent')).toBe(true)
      expect(analyzed.body.invokedAgents.some((a: any) => a.agent.includes('Escape') && a.status === 'completed')).toBe(true)

      const key = randomUUID()
      const submitted = await h.call('post', '/sos/voice/submit', citizen, {
        idempotencyKey: key,
        transcript: 'There is a fire near my building. I am trapped on the second floor. There are three people with me.',
        language: 'en',
        category: 'fire',
        location: loc,
        locationMentioned: 'second floor near building',
        peopleCount: 4,
        severity: 'P1',
        immediateDanger: true,
        medicalNeed: false,
        assistanceRequired: 'Fire & rescue extraction from second floor',
        summary: 'Fire near building with caller and 3 others trapped on the second floor.',
      })
      expect(submitted.status).toBe(201)
      expect(submitted.body.incident?.id).toBeTruthy()
      expect(submitted.body.incident?.created).toBe(true)
      expect(submitted.body.invokedAgents.some((a: any) => a.agent.includes('Triage') && a.status === 'completed')).toBe(true)

      // Confirm incident is visible on the Command Centre dashboard API
      const list = await h.call('get', '/incidents', authority)
      expect(list.body.items.some((x: any) => x.id === submitted.body.incident.id)).toBe(true)

      // Confirm Voice Agent run is recorded in /agents
      const agents = await h.call('get', '/agents', authority)
      const voice = agents.body.items.find((a: any) => a.name === 'voice')
      expect(voice.runs).toBeGreaterThanOrEqual(2)
    } finally {
      h.s.ai = prevAi
    }
  })

  it('connects flood voice reports to Predictive Risk & Weather Intelligence', async () => {
    const { status, body } = await h.call('post', '/sos/voice/analyze', citizen, {
      transcript: 'Heavy flood water rising rapidly in Bandra East lane, ground floor houses submerged',
      language: 'en',
      location: { lat: 19.06, lng: 72.846 },
    })
    expect(status).toBe(200)
    expect(body.emergencyType).toBe('flood')
    expect(body.invokedAgents.some((a: any) => a.agent.includes('Risk') && a.status === 'completed')).toBe(true)
    expect(body.invokedAgents.some((a: any) => a.agent.includes('Escape') && a.status === 'completed')).toBe(true)
  })
})
