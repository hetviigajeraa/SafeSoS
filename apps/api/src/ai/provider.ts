import { env } from '../config/env.ts'
import { createGemini, GeminiError } from './gemini.ts'
import type { Ai } from './types.ts'

/** Caps outgoing calls, so a burst of reports cannot spend the quota. Agents fall back to rules when it trips. */
export function limitAi(ai: Ai, perMinute: number, now = Date.now): Ai {
  let calls: number[] = []
  const guard = () => {
    calls = calls.filter((t) => now() - t < 60_000)
    if (calls.length >= perMinute) throw new GeminiError('rate_limit', `More than ${perMinute} AI calls in a minute`)
    calls.push(now())
  }
  return {
    label: ai.label,
    async ask(o) {
      guard()
      return ai.ask(o)
    },
    ...(ai.runTools ? {
      async runTools(o) {
        guard()
        return ai.runTools!(o)
      },
    } : {}),
  }
}

/** The configured AI provider, or null. Null is a supported state: agents then use rules and templates. */
export function createAi(e: Pick<typeof env, 'AI_PROVIDER' | 'GEMINI_API_KEY' | 'GEMINI_MODEL' | 'AI_CALLS_PER_MINUTE'> & { GEMINI_FALLBACK_MODEL?: string; attemptMs?: number; deadlineMs?: number } = env): Ai | null {
  if (e.AI_PROVIDER !== 'gemini' || !e.GEMINI_API_KEY) return null
  return limitAi(createGemini({ apiKey: e.GEMINI_API_KEY, model: e.GEMINI_MODEL, fallback: e.GEMINI_FALLBACK_MODEL, attemptMs: e.attemptMs, deadlineMs: e.deadlineMs }), e.AI_CALLS_PER_MINUTE)
}
