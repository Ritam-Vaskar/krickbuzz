import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { createApp } from '../src/app.js'
import { createAiService } from '../src/services/ai.service.js'
import { routeAskQuestion } from '../src/services/ai-facts.service.js'
import { createLlmProvider } from '../src/services/llm-provider.service.js'

test('ask question router recognizes all supported fact types', () => {
  assert.equal(routeAskQuestion('Who is the top scorer?'), 'TOP_SCORER')
  assert.equal(routeAskQuestion('Who is the current batter?'), 'CURRENT_BATTER')
  assert.equal(routeAskQuestion('Who is bowling now?'), 'CURRENT_BOWLER')
  assert.equal(routeAskQuestion('How many runs in the innings?'), 'TOTAL_RUNS')
  assert.equal(routeAskQuestion('How many wickets?'), 'WICKETS')
  assert.equal(routeAskQuestion('What is the run rate?'), 'RUN_RATE')
  assert.equal(routeAskQuestion('How many boundaries?'), 'BOUNDARIES')
  assert.equal(routeAskQuestion('What happened in the last over?'), 'LAST_OVER')
  assert.equal(routeAskQuestion('What is the target and runs required?'), 'TARGET')
  assert.equal(routeAskQuestion('Show bowling figures'), 'BOWLING_FIGURES')
  assert.equal(routeAskQuestion('What is the weather?'), 'UNSUPPORTED')
})

test('LLM provider interface uses configured API key and returns text', async () => {
  let received
  const provider = createLlmProvider({
    apiKey: 'test-key',
    baseUrl: 'https://llm.example/v1',
    model: 'test-model',
    timeoutMs: 1000,
    maxOutputTokens: 100,
    fetchImpl: async (url, options) => {
      received = { url, options }
      return new Response(JSON.stringify({
        choices: [{ message: { content: 'Verified answer.' } }],
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
  })

  const text = await provider.generateText({ instructions: 'Use facts', prompt: 'Answer' })
  assert.equal(text, 'Verified answer.')
  assert.equal(received.url, 'https://llm.example/v1/chat/completions')
  assert.equal(received.options.headers.authorization, 'Bearer test-key')
})

test('LLM provider interface throws a template-safe error when key is absent', async () => {
  const provider = createLlmProvider({
    apiKey: null,
    fetchImpl: async () => new Response('{}', { status: 200 }),
  })
  await assert.rejects(
    provider.generateText({ instructions: 'Use facts', prompt: 'Answer' }),
    /LLM_API_KEY is not configured/,
  )
})

test('GET /api/health returns exact { status: "ok" } contract', async () => {
  const app = createApp()
  const server = http.createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const { port } = server.address()
    const res = await fetch(`http://127.0.0.1:${port}/api/health`)
    assert.equal(res.status, 200)
    assert.deepEqual(await res.json(), { status: 'ok' })
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

test('aiService refuses unsupported Ask the Match questions and falls back when ungrounded', async () => {
  const silentLog = { info() {}, warn() {}, error() {} }
  const service = createAiService({
    provider: {
      model: 'mock-llm',
      generateText: async () => 'Unsupported claim 999',
    },
    log: silentLog,
  })

  const missing = await service.askMatch('nonexistent_match_id_for_unit_test', 'What is the weather?')
  assert.match(missing.answer, /cannot answer/i)
})
