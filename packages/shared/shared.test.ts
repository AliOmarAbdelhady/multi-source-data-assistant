import { expect, test } from 'vitest'
import { ask, createParser, initialState, reduceEvent } from './index'
import type { GatewayEvent, Verdict } from './types'

const bytes = new TextEncoder()
const message = { type: 'error', code: 'busy', message: 'انتظر 🛒' } as const
const stream = bytes.encode(': keep-alive\r\n\r\ndata: ' + JSON.stringify(message) + '\r\n\r\n')

test('comments, CRLF and every UTF-8 split', () => {
  for (let i = 0; i <= stream.length; i++) {
    const push = createParser()
    expect([...push(stream.slice(0, i)), ...push(stream.slice(i))]).toEqual([message])
  }
})

test('malformed events fail clearly', () => {
  for (const data of ['{', '{}', '{"type":"answer"}']) {
    expect(() => [...createParser()(bytes.encode('data: ' + data + '\n\n'))]).toThrow('Invalid event')
  }
})

test('ask posts the question and stops at the first terminal event', async () => {
  const events = ask('orders', {
    baseUrl: 'http://localhost:8000/',
    fetch: async (url, init) => {
      expect(url).toBe('http://localhost:8000/api/ask')
      expect(JSON.parse(init.body)).toEqual({ question: 'orders' })
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(stream.slice(0, 5))
          controller.enqueue(stream.slice(5))
          controller.enqueue(stream)
        },
      }))
    },
  })
  expect((await events.next()).value).toEqual(message)
  expect((await events.next()).done).toBe(true)
})

test('abort interrupts a pending read', async () => {
  const controller = new AbortController()
  const events = ask('orders', {
    signal: controller.signal,
    fetch: async () => new Response(new ReadableStream()),
  })
  const pending = events.next()
  await Promise.resolve()
  controller.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
})

test('unexpected EOF and HTTP failures', async () => {
  for (const [status, message] of [[200, 'disconnected'], [422, '500 characters'], [500, 'HTTP 500']] as const) {
    const events = ask('orders', { fetch: async () => new Response('', { status }) })
    await expect(events.next()).rejects.toThrow(message)
  }
})

test('rejected answer keeps its verdict and shares evidence with the correction', () => {
  const verdict: Verdict = {
    evidence_review: 'Count available', evidence_sufficient: true,
    relevance: 10, correctness: 10, evidence_support: 10, completeness: 4, score: 4,
    decision: 'Rejected', feedback: 'Include count', suggestions: ['Use count'], retry_target: 'answer',
  }
  const run: GatewayEvent[] = [
    { type: 'intent', intent: 'SQL' },
    { type: 'stage', stage: 'query_sql', attempt: 1 },
    { type: 'waiting', seconds: 2 },
    { type: 'evidence', attempt: 1, evidence: { sql: 'SELECT count(*) FROM orders', columns: ['count'], rows: [[1500]], row_count: 1, error: null } },
    { type: 'answer', attempt: 1, answer: 'Orders received' },
    { type: 'verdict', attempt: 1, verdict },
    { type: 'stage', stage: 'generate', attempt: 2 },
    { type: 'answer', attempt: 2, answer: '1,500' },
    { type: 'verdict', attempt: 2, verdict: { ...verdict, decision: 'Approved', score: 10, retry_target: 'none' } },
    { type: 'final', attempts: 2, verified: true, intent: 'SQL', answer: '1,500' },
  ]
  expect(run.slice(0, 3).reduce(reduceEvent, initialState).waiting).toBe(2)
  const state = run.reduce(reduceEvent, initialState)
  expect(state.waiting).toBeUndefined()
  expect(state.attempts.map(a => a.verdict?.decision)).toEqual(['Rejected', 'Approved'])
  expect(state.attempts[1].evidence).toEqual(state.attempts[0].evidence)
  expect(state.final?.answer).toBe('1,500')
  expect(state.steps).toHaveLength(2)
  expect(initialState.attempts).toHaveLength(0)
})
