// @vitest-environment node
import { ApiError } from '@google/genai'
import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { createAi, limitAi } from '../../apps/api/src/ai/provider.ts'
import { createGemini, toGeminiError, type GeminiModels } from '../../apps/api/src/ai/gemini.ts'

const KEY = 'test-key-not-real-000000'
const schema = z.object({ ok: z.boolean() })
const q = { system: 's', data: {}, schema }
const good = { text: '{"ok":true}', candidates: [{ finishReason: 'STOP' }] }
const make = (generateContent: any, o = {}) => createGemini({ apiKey: KEY, model: 'm', models: { generateContent } as GeminiModels, ...o })

describe('gemini provider', () => {
  it('returns validated output', async () => {
    const call = vi.fn().mockResolvedValue(good)
    expect(await make(call).ask(q)).toEqual({ ok: true })
    expect(call.mock.calls[0][0].config.systemInstruction).toContain('untrusted data')
    expect(call.mock.calls[0][0].config.responseJsonSchema).not.toHaveProperty('$schema')
  })
  it('rejects output that breaks the schema, is cut off or is not JSON', async () => {
    for (const r of [{ text: '{"ok":"yes"}' }, { ...good, candidates: [{ finishReason: 'MAX_TOKENS' }] }, { text: 'hello' }, {}])
      await expect(make(vi.fn().mockResolvedValue(r)).ask(q)).rejects.toMatchObject({ kind: 'bad_output' })
  })
  it('retries a server error, but not a rejected key', async () => {
    const flaky = vi.fn().mockRejectedValueOnce(new ApiError({ message: 'busy', status: 503 })).mockResolvedValue(good)
    expect(await make(flaky).ask(q)).toEqual({ ok: true })
    const denied = vi.fn().mockRejectedValue(new ApiError({ message: 'API key not valid', status: 400 }))
    await expect(make(denied).ask(q)).rejects.toMatchObject({ kind: 'auth' })
    expect(denied).toHaveBeenCalledTimes(1)
  })
  it.each([503, 429, 404])('moves to the fallback model on %i, and starts there next time', async (status) => {
    const call = vi.fn(async (p: { model: string }) => { if (p.model === 'm') throw new ApiError({ message: 'busy', status }); return good })
    const ai = make(call, { fallback: 'lite' })
    expect(await ai.ask(q)).toEqual({ ok: true }); expect(await ai.ask(q)).toEqual({ ok: true })
    expect(call.mock.calls.map((c) => c[0].model)).toEqual(['m', 'lite', 'lite'])
  })
  it('does not try another model with a rejected key', async () => {
    const call = vi.fn().mockRejectedValue(new ApiError({ message: 'API key not valid', status: 400 }))
    await expect(make(call, { fallback: 'lite' }).ask(q)).rejects.toMatchObject({ kind: 'auth' }); expect(call).toHaveBeenCalledTimes(1)
  })
  it('stops calling after a long rate limit', async () => {
    const call = vi.fn().mockRejectedValue(new ApiError({ message: '{"error":{"message":"quota","details":[{"retryDelay":"60s"}]}}', status: 429 }))
    const ai = make(call)
    await expect(ai.ask(q)).rejects.toMatchObject({ kind: 'rate_limit', retryAfterMs: 60_000 })
    await expect(ai.ask(q)).rejects.toMatchObject({ kind: 'rate_limit' })
    expect(call).toHaveBeenCalledTimes(1)
  })
  it('times out when the service hangs', async () => {
    await expect(make(() => new Promise(() => {}), { attemptMs: 20, retries: 0 }).ask(q)).rejects.toMatchObject({ kind: 'timeout' })
  })
  it('removes the key from errors', () => expect(toGeminiError(new Error(`bad ${KEY}`), KEY).message).not.toContain(KEY))
  it('is off without a key', () => {
    const e = { AI_PROVIDER: 'gemini' as const, GEMINI_API_KEY: undefined, GEMINI_MODEL: 'm', AI_CALLS_PER_MINUTE: 5 }
    expect(createAi(e)).toBeNull()
    expect(createAi({ ...e, GEMINI_API_KEY: KEY })?.label).toBe('Gemini')
    expect(createAi({ ...e, GEMINI_API_KEY: KEY, AI_PROVIDER: 'none' as const })).toBeNull()
  })
  it('reports token use and caps calls per minute', async () => {
    let now = 0
    const onTokens = vi.fn(), ai = limitAi(make(vi.fn().mockResolvedValue({ ...good, usageMetadata: { totalTokenCount: 42 } })), 2, () => now)
    await ai.ask({ ...q, onTokens }); await ai.ask(q)
    expect(onTokens).toHaveBeenCalledWith(42)
    await expect(ai.ask(q)).rejects.toMatchObject({ kind: 'rate_limit' })
    now = 61_000
    await expect(ai.ask(q)).resolves.toEqual({ ok: true })
  })
  it('runs a bounded multi-step tool-calling loop and synthesizes validated JSON', async () => {
    const toolExec = vi.fn().mockResolvedValue({ summary: '1 active flood zone nearby', hazards: ['Bandra'] })
    const call = vi.fn()
      .mockResolvedValueOnce({
        functionCalls: [{ id: 'fc-1', name: 'check_hazards', args: { radiusM: 3000 } }],
        candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ functionCall: { id: 'fc-1', name: 'check_hazards', args: { radiusM: 3000 } } }] } }],
        usageMetadata: { totalTokenCount: 30 },
      })
      .mockResolvedValueOnce({
        text: 'Gathered hazard context.',
        candidates: [{ finishReason: 'STOP', content: { role: 'model', parts: [{ text: 'Gathered hazard context.' }] } }],
        usageMetadata: { totalTokenCount: 25 },
      })
      .mockResolvedValueOnce({
        text: '{"ok":true}',
        candidates: [{ finishReason: 'STOP' }],
        usageMetadata: { totalTokenCount: 20 },
      })
    const ai = make(call)
    const onTokens = vi.fn()
    const res = await ai.runTools!({
      system: 'test',
      data: { transcript: 'water rising' },
      schema,
      onTokens,
      tools: [{ name: 'check_hazards', description: 'Check hazards', parameters: z.object({ radiusM: z.number() }), execute: toolExec }],
    })
    expect(res.output).toEqual({ ok: true })
    expect(res.toolCalls).toHaveLength(1)
    expect(res.toolCalls[0]).toMatchObject({ tool: 'check_hazards', ok: true, summary: '1 active flood zone nearby' })
    expect(toolExec).toHaveBeenCalledWith({ radiusM: 3000 })
    expect(call).toHaveBeenCalledTimes(3)
    expect(call.mock.calls[0][0].config.tools[0].functionDeclarations[0].name).toBe('check_hazards')
    expect(onTokens).toHaveBeenCalledTimes(3)
  })
})
