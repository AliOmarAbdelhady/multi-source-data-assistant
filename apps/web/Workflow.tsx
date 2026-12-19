import { useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Drop } from './Drop'
import { BadgeCheck, ChevronDown, CircleAlert, CircleStop, Database, FileText, Hourglass, ListFilter, PenLine, RotateCcw, Scale, Search } from 'lucide-react'
import type { ViewState } from '@novacart/shared'
import { Answer } from './Answer'

export type Run = { question: string, state: ViewState, stopped?: boolean, offline?: boolean }
const progress = {
  classify: 'Classifying the question', retrieve: 'Searching documents', query_sql: 'Querying orders',
  generate: 'Writing the answer', judge: 'Checking the answer',
}
const stages = { classify: 0, retrieve: 1, query_sql: 1, generate: 2, judge: 3 }

export function status({ state, stopped, offline }: Run) {
  if (stopped) return 'Stopped'
  if (offline) return 'Could not reach the gateway. Check the connection and try again.'
  if (state.error) return state.error.message
  if (state.final) return state.final.verified === null ? 'Out of scope' : state.final.verified ? 'Verified' : 'Not fully verified'
  if (state.waiting) return 'Rate limit reached. Waiting ' + Math.ceil(state.waiting) + (Math.ceil(state.waiting) === 1 ? ' second.' : ' seconds.')
  const step = state.steps.at(-1)
  return step ? progress[step.stage] : 'Connecting'
}

function Track({ state, ended }: { state: ViewState, ended: boolean }) {
  const step = state.steps.at(-1)
  const current = step ? stages[step.stage] : -1
  const sql = state.intent === 'SQL'
  const attempt = state.attempts.at(-1)
  const previous = state.attempts.at(-2)
  const retry = previous?.verdict?.decision === 'Rejected'
  const target = !retry ? -1 : previous.verdict?.retry_target === 'answer' ? 2 : 1
  const returning = !ended && target === current
  const data = attempt?.evidence
  const verdict = attempt?.verdict
  const count = Array.isArray(data) ? data.length : data?.row_count
  const unit = sql ? 'row' : 'passage'
  const findings = [
    state.intent ? sql ? 'Orders' : 'Documents' : '',
    data && !Array.isArray(data) && data.error ? 'Query failed' :
      count == null ? '' : count.toLocaleString('en-US') + ' ' + unit + (count === 1 ? '' : 's'),
    attempt?.answer ? verdict ? 'Written' : 'Draft' : '',
    verdict ? verdict.score + '/10' : '',
  ]
  const labels = ['Classify', sql ? 'Query' : 'Search', 'Answer', 'Judge']
  return <>
    <div className={'track' + (returning ? ' returning' : '')}>
      <div className="line"><motion.div initial={false} animate={{ scaleX: Math.max(0, current) / 3 }} /></div>
      <Drop index={current} target={target} running={!ended} />
      {[ListFilter, sql ? Database : Search, PenLine, Scale].map((Icon, i) => {
        const stageClass = i === current && !ended ? 'active' : i <= current ? 'passed' : ''
        const endMark = i === current && ended
          ? state.final?.verified ? BadgeCheck : state.final?.verified === false || state.error ? CircleAlert : CircleStop
          : null
        const StageIcon = endMark ?? Icon
        return <div key={i} className={'node ' + stageClass}>
          <span className={endMark ? state.final?.verified ? "approved" : "halted" : ""}><StageIcon size={24} /></span>{labels[i]}
          <small>{findings[i]}</small>
        </div>
      })}
    </div>
    {data && !Array.isArray(data) && data.sql && <pre tabIndex={0} className="query">{data.sql}</pre>}
    {previous?.answer && !attempt?.answer && !ended &&
      <div className="rejected" key={"draft-" + previous.attempt}><b>Rejected draft</b> · {previous.answer}</div>}
    {retry && <div key={previous.attempt} className={'reason' + (returning ? ' landing' : '')}
      style={{ transformOrigin: target === 2 ? '62.5% top' : '37.5% top' }}>
      <RotateCcw size={17} />
      <div><b>Judge requested {target === 2 ? 'a revised answer' : sql ? 'a new query' : 'another search'} · {previous.verdict?.score}/10</b>
        <p>{previous.verdict?.feedback}</p>
      </div>
    </div>}
  </>
}

export type Section = 'Evidence' | 'Judge details'
export function Result({ run, open }: { run: Run, open: (section: Section, trigger: HTMLElement) => void }) {
  const { state, stopped, offline } = run
  const { final, error, attempts } = state
  const failure = offline || error
  const ended = !!(final || failure || stopped)
  const attempt = attempts.at(-1)
  const outside = final?.verified === null
  const Icon = stopped ? CircleStop : state.waiting ? Hourglass : final?.verified ? BadgeCheck : CircleAlert
  const [expanded, setExpanded] = useState(false)
  const reduce = useReducedMotion()
  const available = !outside && state.steps.length > 0
  const text = final?.answer ?? (!ended ? attempt?.answer : undefined)
  const draft = !ended && !!text
  const score = attempt?.verdict?.score
  const tone = failure || final?.verified === false ? 'error' : stopped || outside ? 'neutral' : ''
  return <article>
    <h2>{run.question}</h2>
    <motion.section className="result" initial={reduce ? { opacity: 0 } : { opacity: 0, scale: .94, y: -12 }}
      animate={{ opacity: 1, scale: 1, y: 0 }} style={{ transformOrigin: 'top left' }}>
      <div className={'status ' + tone}>
        {ended || state.waiting ? <Icon size={22} /> : <span className="pulse" />}
        <strong>{draft && !state.waiting ? 'Draft · Not yet checked' : status(run)}</strong>
        {!ended && <small>Attempt {state.steps.at(-1)?.attempt ?? 1}</small>}
        {ended && available && <button className="summary" aria-expanded={expanded}
          aria-label="Workflow" onClick={() => { setExpanded(!expanded) }}>
          {final?.verified && score ? score + '/10 · ' : ''}
          {attempts.length > 1 ? attempts.length + ' attempts' : 'Steps'} <ChevronDown size={16} />
        </button>}
      </div>
      {!outside && <div inert={ended && !expanded} className={'fold' + (!ended || expanded ? ' shown' : '')}
        aria-hidden={ended && !expanded}>
        <div><Track state={state} ended={ended} /></div>
      </div>}
      {text && <div className={draft ? 'draft' : 'confirmed'}><Answer text={text} /></div>}
      {ended && attempt && <footer>
        {attempts.some(a => a.evidence) && <button onClick={e => open('Evidence', e.currentTarget)}><FileText size={17} />Evidence</button>}
        {attempts.some(a => a.verdict) && <button onClick={e => open('Judge details', e.currentTarget)}><Scale size={17} />Judge details</button>}
      </footer>}
    </motion.section>
  </article>
}
