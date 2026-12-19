export type Health = { status: 'ok'; mode: 'live' | 'demo' }
export type Intent = 'RAG' | 'SQL' | 'OUT_OF_SCOPE'
export type Stage = 'classify' | 'retrieve' | 'query_sql' | 'generate' | 'judge'
export type Chunk = { document: string; page: number; score: number; text: string }
export type SQLResult = {
  sql: string
  columns: string[]
  rows: unknown[][]
  row_count: number
  error: string | null
}
export type Evidence = Chunk[] | SQLResult
export type Verdict = {
  evidence_review: string
  evidence_sufficient: boolean
  relevance: number
  correctness: number
  completeness: number
  evidence_support: number
  score: number
  decision: 'Approved' | 'Rejected'
  feedback: string
  suggestions: string[]
  retry_target: 'retrieval' | 'sql' | 'answer' | 'none'
}
export type FinalEvent = {
  type: 'final'
  answer: string
  intent: Intent
  verified: boolean | null
  attempts: number
}
export type ErrorEvent = {
  type: 'error'
  code: 'busy' | 'daily_limit' | 'not_ready' | 'provider'
  message: string
}
export type GatewayEvent =
  | { type: 'stage'; stage: Stage; attempt: number }
  | { type: 'intent'; intent: Intent }
  | { type: 'evidence'; attempt: number; evidence: Evidence }
  | { type: 'answer'; attempt: number; answer: string }
  | { type: 'verdict'; attempt: number; verdict: Verdict }
  | { type: 'waiting'; seconds: number }
  | FinalEvent
  | ErrorEvent
