import type { GatewayEvent } from './types'

type Reader = {
  read(): Promise<{ done: boolean; value?: Uint8Array }>
  cancel(): Promise<unknown>
  releaseLock(): void
}

export type StreamingFetch = (
  url: string,
  options: { method: string; body: string; headers: Record<string, string>; signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; body: { getReader(): Reader } | null }>

const required = {
  stage: ['stage', 'attempt'],
  intent: ['intent'],
  evidence: ['attempt', 'evidence'],
  answer: ['attempt', 'answer'],
  verdict: ['attempt', 'verdict'],
  waiting: ['seconds'],
  final: ['answer', 'intent', 'verified', 'attempts'],
  error: ['code', 'message'],
} satisfies Record<GatewayEvent['type'], string[]>

function parse(data: string): GatewayEvent {
  try {
    const event = JSON.parse(data) as GatewayEvent
    if (Object.hasOwn(required, event.type) && required[event.type].every(key => key in event)) {
      return event
    }
  } catch {
    // Never expose the raw server response.
  }
  throw new Error('Invalid event from the gateway.')
}

// Buffer bytes up to LF so even a decoder without streaming support sees complete UTF-8.
export function createParser() {
  const decoder = new TextDecoder()
  const bytes: number[] = []
  let data: string[] = []
  return function* push(chunk: Uint8Array): Generator<GatewayEvent> {
    for (const byte of chunk) {
      if (byte !== 10) {
        bytes.push(byte)
        continue
      }
      const line = decoder.decode(Uint8Array.from(bytes)).replace(/\r$/, '')
      bytes.length = 0
      if (line.startsWith('data:')) data.push(line.slice(5).trimStart())
      if (!line && data.length) {
        const event = parse(data.join('\n'))
        data = []
        yield event
      }
    }
  }
}

export type AskOptions = { baseUrl?: string; signal?: AbortSignal; fetch?: StreamingFetch }

/** Pass fetch from expo/fetch on Android. The browser defaults to same origin. */
export async function* ask(question: string, options: AskOptions = {}): AsyncGenerator<GatewayEvent> {
  const { baseUrl = '', signal, fetch: request = fetch } = options
  const checkAbort = () => {
    if (signal?.aborted) throw Object.assign(new Error('Question stopped.'), { name: 'AbortError' })
  }
  checkAbort()
  const response = await request(baseUrl.replace(/\/+$/, '') + '/api/ask', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ question }),
    signal,
  })
  if (response.status === 422) throw new Error('Enter a question of 1 to 500 characters.')
  if (!response.ok) throw new Error(`Gateway request failed (HTTP ${response.status}).`)
  if (!response.body) throw new Error('Streaming is unavailable. Use expo/fetch on Android.')
  const reader = response.body.getReader()
  const cancel = () => { void reader.cancel().catch(() => {}) }
  signal?.addEventListener('abort', cancel)
  try {
    const push = createParser()
    while (true) {
      checkAbort()
      const { done, value } = await reader.read()
      checkAbort()
      if (done || !value) throw new Error('Gateway disconnected before the result arrived.')
      for (const event of push(value)) {
        checkAbort()
        yield event
        if (event.type === 'final' || event.type === 'error') return
      }
    }
  } finally {
    signal?.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}
