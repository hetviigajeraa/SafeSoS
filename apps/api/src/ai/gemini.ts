import { ApiError, GoogleGenAI } from '@google/genai'
import { z } from 'zod'
import { GUARD, type Ai, type AiToolTrace } from './types.ts'

export type GeminiFailure = 'auth' | 'rate_limit' | 'timeout' | 'model' | 'unavailable' | 'bad_request' | 'bad_output' | 'network'
export class GeminiError extends Error {
  kind: GeminiFailure
  status?: number
  retryAfterMs?: number
  constructor(kind: GeminiFailure, message: string, status?: number, retryAfterMs?: number) {
    super(message); this.name = 'GeminiError'; this.kind = kind; this.status = status; this.retryAfterMs = retryAfterMs
  }
}

/** The part of the SDK this file uses, so tests can pass a fake. */
export interface GeminiModels {
  generateContent(p: { model: string; contents: unknown; config: Record<string, unknown> }): Promise<{
    text?: string
    functionCalls?: { id?: string; name?: string; args?: Record<string, unknown> }[]
    candidates?: { finishReason?: string; content?: { role?: string; parts?: unknown[] } }[]
    promptFeedback?: { blockReason?: string }
    usageMetadata?: { totalTokenCount?: number }
  }>
}
export interface GeminiOptions { apiKey: string; model: string; /** Used when the first model is overloaded, out of quota, too slow or withdrawn. */ fallback?: string; attemptMs?: number; deadlineMs?: number; retries?: number; models?: GeminiModels }

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Turns any SDK failure into one typed error, with the key removed from the message. */
export function toGeminiError(e: unknown, apiKey = ''): GeminiError {
  if (e instanceof GeminiError) return e
  let msg = String((e as Error)?.message ?? e)
  if (apiKey) msg = msg.replaceAll(apiKey, '[redacted]')
  const wait = /"retryDelay"\s*:\s*"([\d.]+)s"/.exec(msg) ?? /retry in ([\d.]+)s/i.exec(msg)
  const status = e instanceof ApiError ? e.status : undefined
  try { msg = JSON.parse(msg).error?.message ?? msg } catch { /* not JSON */ }
  msg = msg.slice(0, 400)
  if (/abort|timed? ?out/i.test(`${(e as Error)?.name} ${msg}`) && !status) return new GeminiError('timeout', 'Gemini did not answer in time')
  if (status === 429) return new GeminiError('rate_limit', msg, status, wait ? Math.ceil(Number(wait[1]) * 1000) : undefined)
  if (status === 401 || status === 403 || /api[ _]key/i.test(msg)) return new GeminiError('auth', msg, status)
  if (status === 404) return new GeminiError('model', msg, status)
  if (status === undefined) return new GeminiError('network', msg)
  return new GeminiError(status >= 500 ? 'unavailable' : 'bad_request', msg, status)
}

/**
 * Structured, schema-validated calls only. Gemini gets no tools and no database access.
 * Any failure throws, and the agents then fall back to rules or templates.
 */
export function createGemini({ apiKey, model, fallback, attemptMs = 15_000, deadlineMs = 30_000, retries = 2, models }: GeminiOptions): Ai {
  // SDK retries stay off: the loop below keeps every attempt inside one deadline.
  // The "-latest" models are served on v1beta only; the SDK default (v1) answers 404 for them.
  const api = models ?? (new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } }).models as unknown as GeminiModels)
  let pausedUntil = 0, avoidUntil = 0                    // avoidUntil: go straight to the fallback while the first model is struggling
  const second = fallback && fallback !== model ? fallback : null
  return {
    label: 'Gemini',
    async ask({ system, data, schema, maxTokens = 4000, onTokens, media }) {
      if (Date.now() < pausedUntil) throw new GeminiError('rate_limit', 'Gemini calls are paused after a rate limit', 429, pausedUntil - Date.now())
      const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>
      const end = Date.now() + deadlineMs
      let use = second && Date.now() < avoidUntil ? second : model, switched = false
      for (let attempt = 0; ; attempt++) {
        try {
          const ms = Math.min(attemptMs, end - Date.now())
          let timer: NodeJS.Timeout | undefined
          const r = await Promise.race([
            api.generateContent({
              model: use,
              // Images go as inline parts next to the JSON text. They are never logged or stored here.
              contents: media?.length ? [{ role: 'user', parts: [{ text: JSON.stringify(data) }, ...media.map((m) => ({ inlineData: m }))] }] : JSON.stringify(data),
              // Thinking tokens count toward the limit, so leave room for them.
              config: { systemInstruction: `${system}\n\n${GUARD}`, responseMimeType: 'application/json', responseJsonSchema: jsonSchema, maxOutputTokens: Math.max(maxTokens, 8192), abortSignal: AbortSignal.timeout(ms) },
            }),
            new Promise<never>((_r, rej) => { timer = setTimeout(() => rej(new GeminiError('timeout', 'Gemini did not answer in time')), ms) }),
          ]).finally(() => clearTimeout(timer))
          onTokens?.(r.usageMetadata?.totalTokenCount ?? 0)
          const finish = r.candidates?.[0]?.finishReason
          if (!r.text || (finish && finish !== 'STOP')) throw new GeminiError('bad_output', `Gemini returned no usable output (${r.promptFeedback?.blockReason ?? finish ?? 'empty'})`)
          let json: unknown
          try { json = JSON.parse(r.text) } catch { throw new GeminiError('bad_output', 'Gemini returned invalid JSON') }
          const parsed = schema.safeParse(json)
          if (!parsed.success) throw new GeminiError('bad_output', 'Gemini output did not match the schema')
          return parsed.data as z.output<typeof schema>
        } catch (raw) {
          const e = toGeminiError(raw, apiKey)
          if (second && !switched && ['rate_limit', 'unavailable', 'timeout', 'model'].includes(e.kind) && Date.now() + 1000 < end) {
            if (use === model) avoidUntil = Date.now() + 60_000
            else avoidUntil = 0
            use = use === model ? second : model; switched = true; continue
          }
          const wait = e.retryAfterMs ?? 500 * 2 ** attempt + Math.random() * 250
          const canRetry = ['rate_limit', 'unavailable', 'network', 'timeout'].includes(e.kind) && attempt < retries && Date.now() + wait + 1000 < end
          if (canRetry) { await sleep(wait); continue }
          // Fail fast for a while instead of making every emergency report wait on a spent quota.
          if (e.kind === 'rate_limit') pausedUntil = Date.now() + Math.min(e.retryAfterMs ?? 30_000, 300_000)
          throw e
        }
      }
    },
    async runTools({ system, data, schema, tools, maxSteps = 4, maxTokens = 4000, onTokens, onTool }) {
      if (Date.now() < pausedUntil) throw new GeminiError('rate_limit', 'Gemini calls are paused after a rate limit', 429, pausedUntil - Date.now())
      const end = Date.now() + deadlineMs
      let use = second && Date.now() < avoidUntil ? second : model
      const callOnce = async (contents: unknown, config: Record<string, unknown>) => {
        let switched = false
        for (let attempt = 0; ; attempt++) {
          try {
            const ms = Math.min(attemptMs, Math.max(1000, end - Date.now()))
            let timer: NodeJS.Timeout | undefined
            const r = await Promise.race([
              api.generateContent({ model: use, contents, config: { ...config, abortSignal: AbortSignal.timeout(ms) } }),
              new Promise<never>((_r, rej) => { timer = setTimeout(() => rej(new GeminiError('timeout', 'Gemini did not answer in time')), ms) }),
            ]).finally(() => clearTimeout(timer))
            onTokens?.(r.usageMetadata?.totalTokenCount ?? 0)
            return r
          } catch (raw) {
            const e = toGeminiError(raw, apiKey)
            if (second && !switched && ['rate_limit', 'unavailable', 'timeout', 'model'].includes(e.kind) && Date.now() + 1000 < end) {
              avoidUntil = use === model ? Date.now() + 60_000 : 0
              use = use === model ? second : model; switched = true; continue
            }
            const wait = e.retryAfterMs ?? 500 * 2 ** attempt + Math.random() * 250
            const canRetry = ['rate_limit', 'unavailable', 'network', 'timeout'].includes(e.kind) && attempt < retries && Date.now() + wait + 1000 < end
            if (canRetry) { await sleep(wait); continue }
            if (e.kind === 'rate_limit') pausedUntil = Date.now() + Math.min(e.retryAfterMs ?? 30_000, 300_000)
            throw e
          }
        }
      }

      const byName = new Map(tools.map((t) => [t.name, t]))
      const functionDeclarations = tools.map((t) => {
        const { $schema: _, ...parametersJsonSchema } = z.toJSONSchema(t.parameters) as Record<string, unknown>
        return { name: t.name, description: t.description, parametersJsonSchema }
      })
      const contents: { role: string; parts: unknown[] }[] = [{ role: 'user', parts: [{ text: JSON.stringify(data) }] }]
      const toolCalls: AiToolTrace[] = []
      let stepsUsed = 0

      // Phase 1: Bounded multi-step tool-calling loop (OBSERVE -> REASON -> SELECT TOOL -> EXECUTE)
      for (let step = 0; step < maxSteps && Date.now() + 2500 < end; step++) {
        stepsUsed++
        const r = await callOnce(contents, {
          systemInstruction: `${system}\n\nYou have access to backend tools. Call only the tools relevant to this emergency to gather facts and coordinate existing SafeSOS agents. When you have enough facts, stop calling tools and summarize your reasoning briefly.\n\n${GUARD}`,
          tools: functionDeclarations.length ? [{ functionDeclarations }] : undefined,
          maxOutputTokens: 2048,
        })
        const calls = r.functionCalls ?? []
        if (r.candidates?.[0]?.content) contents.push({ role: r.candidates[0].content.role ?? 'model', parts: r.candidates[0].content.parts ?? [] })
        else if (r.text) contents.push({ role: 'model', parts: [{ text: r.text }] })
        if (!calls.length) break

        const responseParts: unknown[] = []
        for (const c of calls) {
          const name = c.name ?? ''
          const def = byName.get(name)
          const rawArgs = (c.args ?? {}) as Record<string, unknown>
          if (!def) {
            const trace: AiToolTrace = { tool: name, args: rawArgs, ok: false, summary: 'Unknown tool' }
            toolCalls.push(trace); onTool?.(trace)
            responseParts.push({ functionResponse: { ...(c.id ? { id: c.id } : {}), name, response: { error: `Tool "${name}" is not available.` } } })
            continue
          }
          const parsedArgs = def.parameters.safeParse(rawArgs)
          if (!parsedArgs.success) {
            const trace: AiToolTrace = { tool: name, args: rawArgs, ok: false, summary: 'Invalid tool arguments' }
            toolCalls.push(trace); onTool?.(trace)
            responseParts.push({ functionResponse: { ...(c.id ? { id: c.id } : {}), name, response: { error: 'Invalid arguments', issues: parsedArgs.error.issues.map((x: { message: string }) => x.message) } } })
            continue
          }
          try {
            const out = await def.execute(parsedArgs.data)
            const summary = typeof out === 'object' && out !== null && 'summary' in out ? String((out as { summary: unknown }).summary) : 'ok'
            const trace: AiToolTrace = { tool: name, args: rawArgs, ok: true, summary }
            toolCalls.push(trace); onTool?.(trace)
            responseParts.push({ functionResponse: { ...(c.id ? { id: c.id } : {}), name, response: { output: out } } })
          } catch (err: any) {
            const msg = String(err?.message ?? err).slice(0, 200)
            const trace: AiToolTrace = { tool: name, args: rawArgs, ok: false, summary: msg }
            toolCalls.push(trace); onTool?.(trace)
            responseParts.push({ functionResponse: { ...(c.id ? { id: c.id } : {}), name, response: { error: msg } } })
          }
        }
        contents.push({ role: 'user', parts: responseParts })
      }

      // Phase 2: Final schema-validated structured synthesis (EVALUATE -> REPORT)
      const { $schema: _, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>
      contents.push({ role: 'user', parts: [{ text: 'Now evaluate everything observed and all tool outputs above, and return the final structured JSON response matching the schema.' }] })
      const finalRes = await callOnce(contents, {
        systemInstruction: `${system}\n\n${GUARD}`,
        responseMimeType: 'application/json',
        responseJsonSchema: jsonSchema,
        maxOutputTokens: Math.max(maxTokens, 8192),
      })
      const finish = finalRes.candidates?.[0]?.finishReason
      if (!finalRes.text || (finish && finish !== 'STOP')) throw new GeminiError('bad_output', `Gemini returned no usable output (${finalRes.promptFeedback?.blockReason ?? finish ?? 'empty'})`)
      let json: unknown
      try { json = JSON.parse(finalRes.text) } catch { throw new GeminiError('bad_output', 'Gemini returned invalid JSON') }
      const parsed = schema.safeParse(json)
      if (!parsed.success) throw new GeminiError('bad_output', 'Gemini output did not match the schema')
      return { output: parsed.data as z.output<typeof schema>, toolCalls, stepsUsed }
    },
  }
}
