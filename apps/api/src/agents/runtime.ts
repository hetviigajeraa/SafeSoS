import type { AgentName } from '@safesos/shared'
import type { z } from 'zod'
import type { Services } from '../services/context.ts'
import { log } from '../utils/logger.ts'

export interface AgentDef<I extends z.ZodType, O extends z.ZodType> {
  name: AgentName; input: I; output: O; timeoutMs: number; retries: number
  /** What the agent may write. Recorded with each run; writes go through typed service functions only. */
  permissions: string[]
  /** The only tools this agent may call. `run.tool` refuses any other name. */
  tools: readonly string[]
  /** What the run log keeps. Agents that handle personal content (speech, camera frames) store a summary instead. */
  record?: { input?: (i: z.output<I>) => unknown; output?: (o: z.output<O>) => unknown }
  run(s: Services, input: z.output<I>, run: AgentRun): Promise<z.input<O>>
}
export interface ToolCall { tool: string; ok: boolean; ms: number; note: string | null }
export interface AgentRun {
  executionId: string; engine: string; summary: string; confidence: number | null; simulated: boolean
  addTokens(n: number): void
  /** Calls a permitted tool and records it in the execution trace. */
  tool<T>(name: string, fn: () => Promise<T>, note?: (out: T) => string | null): Promise<T>
  /** Links an approval request this run opened, so the run shows "requires approval". */
  awaitApproval(id: string | null): void
}

class Timeout extends Error {}
export class ToolDenied extends Error {}

/**
 * One path for all six agents: requested -> running -> succeeded | failed | requires_approval.
 * Validates input, runs with timeout and retry, validates output, and stores the tool trace.
 */
export async function runAgent<I extends z.ZodType, O extends z.ZodType>(s: Services, def: AgentDef<I, O>, trigger: string, rawInput: z.input<I>, correlationId: string | null = null): Promise<z.output<O>> {
  const input = def.input.parse(rawInput)
  const started = Date.now()
  const [{ id }] = await s.db.query<{ id: string }>(`insert into agent_executions(agent, trigger_event, correlation_id, input, status) values ($1,$2,$3,$4::jsonb,'requested') returning id`,
    [def.name, trigger, correlationId, JSON.stringify({ ...((def.record?.input ? def.record.input(input) : input) as object), _permissions: def.permissions, _tools: def.tools })])
  await s.db.query(`update agent_executions set status='running', started_at=now() where id=$1`, [id])
  await s.bus.emit('agent.started', { to: 'staff' }, { agent: def.name, id })
  let tokens = 0
  let tools: ToolCall[] = []
  const approvals: string[] = []
  const run: AgentRun = {
    executionId: id, engine: 'rules', summary: '', confidence: null, simulated: false,
    addTokens: (n) => { tokens += n },
    async tool(name, fn, note) {
      if (!def.tools.includes(name)) throw new ToolDenied(`${def.name} is not permitted to use ${name}`)
      const t0 = Date.now()
      try {
        const out = await fn()
        tools.push({ tool: name, ok: true, ms: Date.now() - t0, note: note ? note(out) : null })
        return out
      } catch (e: any) {
        tools.push({ tool: name, ok: false, ms: Date.now() - t0, note: String(e?.message ?? e).slice(0, 160) })
        throw e
      }
    },
    awaitApproval: (a) => { if (a) approvals.push(a) },
  }
  let attempt = 0
  for (;;) {
    attempt++
    let timer: NodeJS.Timeout | undefined
    try {
      const out = def.output.parse(await Promise.race([
        def.run(s, input, run),
        new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Timeout(`Timed out after ${def.timeoutMs} ms`)), def.timeoutMs) }),
      ]))
      const status = approvals.length ? 'requires_approval' : 'succeeded'
      await s.db.query(`update agent_executions set status=$10, output=$2::jsonb, engine=$3, attempts=$4, confidence=$5, duration_ms=$6, summary=$7, ai_tokens=$8, is_simulated=$9, tools=$11::jsonb, approval_ids=$12::jsonb where id=$1`,
        [id, JSON.stringify(def.record?.output ? def.record.output(out) : out), run.engine, attempt, run.confidence, Date.now() - started, run.summary, tokens || null, run.simulated, status, JSON.stringify(tools), JSON.stringify(approvals)])
      if (approvals.length) await s.db.query('update approval_requests set execution_id=$1 where id = any($2::uuid[]) and execution_id is null', [id, approvals])
      await s.bus.emit('agent.completed', { to: 'staff' }, { agent: def.name, summary: run.summary, status })
      return out
    } catch (e: any) {
      // A timed-out run may still be writing, and a denied tool is a bug, so neither is retried.
      if (attempt <= def.retries && !(e instanceof Timeout) && !(e instanceof ToolDenied)) { tools = [...tools, { tool: 'retry', ok: true, ms: 0, note: `Attempt ${attempt} failed: ${String(e?.message ?? e).slice(0, 120)}` }]; await new Promise((r) => setTimeout(r, 250 * attempt)); continue }
      await s.db.query(`update agent_executions set status='failed', attempts=$2, duration_ms=$3, error=$4, engine=$5, is_simulated=$6, tools=$7::jsonb, approval_ids=$8::jsonb where id=$1`,
        [id, attempt, Date.now() - started, String(e?.message ?? e).slice(0, 500), run.engine, run.simulated, JSON.stringify(tools), JSON.stringify(approvals)])
      log.warn('agent failed', { agent: def.name, executionId: id, attempt, error: String(e?.message ?? e) })
      await s.bus.emit('agent.failed', { to: 'staff' }, { agent: def.name })
      throw e
    } finally { clearTimeout(timer) }
  }
}
