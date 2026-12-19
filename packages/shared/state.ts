import type { ErrorEvent, Evidence, FinalEvent, GatewayEvent, Intent, Stage, Verdict } from './types'

export type Attempt = { attempt: number; evidence?: Evidence; answer?: string; verdict?: Verdict }
export type ViewState = {
  intent?: Intent
  steps: { stage: Stage; attempt: number }[]
  attempts: Attempt[]
  waiting?: number
  final?: FinalEvent
  error?: ErrorEvent
}

export const initialState: ViewState = { steps: [], attempts: [] }

export function reduceEvent(state: ViewState, event: GatewayEvent): ViewState {
  if (state.final || state.error) return state
  const next = { ...state, waiting: undefined }
  switch (event.type) {
    case 'intent': return { ...next, intent: event.intent }
    case 'waiting': return { ...next, waiting: event.seconds }
    case 'final': return { ...next, final: event }
    case 'error': return { ...next, error: event }
    case 'stage':
      next.steps = [...state.steps, { stage: event.stage, attempt: event.attempt }]
      if (event.stage === 'classify') return next
  }
  const attempts = [...state.attempts]
  const index = event.attempt - 1
  const current: Attempt = { ...attempts[index], attempt: event.attempt }
  switch (event.type) {
    case 'stage':
      if (event.stage === 'generate') current.evidence ??= attempts[index - 1]?.evidence
      break
    case 'evidence': current.evidence = event.evidence; break
    case 'answer': current.answer = event.answer; break
    case 'verdict': current.verdict = event.verdict; break
  }
  attempts[index] = current
  return { ...next, attempts }
}
