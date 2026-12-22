import { env } from '../config/env.js'

export function createLlmProvider({
  apiKey = env.ai.apiKey,
  baseUrl = env.ai.baseUrl,
  model = env.ai.model,
  timeoutMs = env.ai.timeoutMs,
  maxOutputTokens = env.ai.maxOutputTokens,
  fetchImpl = globalThis.fetch,
} = {}) {
  async function generateText({ instructions, prompt }) {
    if (!apiKey) throw new Error('LLM_API_KEY is not configured.')
    if (typeof fetchImpl !== 'function') throw new Error('This Node.js runtime does not provide fetch.')

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: instructions },
            { role: 'user', content: prompt },
          ],
          temperature: 0.2,
          max_tokens: maxOutputTokens,
        }),
        signal: controller.signal,
      })
      if (!response.ok) {
        throw new Error(`LLM provider returned HTTP ${response.status}.`)
      }
      const body = await response.json()
      const text = body?.choices?.[0]?.message?.content
      if (typeof text !== 'string' || text.trim().length === 0) {
        throw new Error('LLM provider returned no text.')
      }
      return text.trim()
    } finally {
      clearTimeout(timeout)
    }
  }

  return Object.freeze({ generateText, model, baseUrl })
}

export const llmProvider = createLlmProvider()
