import * as Dialog from '@radix-ui/react-dialog'
import { motion, useDragControls, useIsPresent, useMotionValue, useReducedMotion, useTransform } from 'motion/react'
import { X } from 'lucide-react'
import { documentTitle, passageParagraphs, type Evidence, type Verdict } from '@novacart/shared'
import { Answer, Table } from './Answer'
import type { Run, Section } from './Workflow'

function Sources({ data }: { data: Evidence }) {
  if (Array.isArray(data)) return data.length ? data.map((chunk, i) => <section key={i}>
    <strong>{documentTitle(chunk.document)} · Page {chunk.page}</strong>
    {chunk.document !== documentTitle(chunk.document) && <small className="filename">{chunk.document}</small>}
    {passageParagraphs(chunk.text).map((text, j) => <p key={j}>{text}</p>)}
  </section>) : <p>No passages found.</p>
  return <>
    <pre>{data.sql}</pre>
    {data.error ? <p className="error">{data.error}</p> : <>
      <p>{data.rows.length < data.row_count && 'First ' + data.rows.length + ' of '}
        {data.row_count.toLocaleString('en-US')} {data.row_count === 1 ? 'row' : 'rows'}</p>
      <Table columns={data.columns} rows={data.rows} />
    </>}
  </>
}

function Review({ v }: { v: Verdict }) {
  return <>
    <div className="total"><strong className={v.decision === 'Rejected' ? 'error' : ''}>{v.decision}</strong><b>{v.score}<small>/10</small></b></div>
    <dl>{Object.entries({ Relevance: v.relevance, Correctness: v.correctness, Completeness: v.completeness, 'Evidence support': v.evidence_support }).map(([label, score]) =>
      <div key={label}><dt>{label}</dt><dd><meter min="0" max="10" value={score} aria-label={label} />{score}</dd></div>)}</dl>
    {v.feedback && <p>{v.feedback}</p>}
    <p>{v.evidence_review}</p>
    {v.suggestions.map((s, i) => <p key={i}>{s}</p>)}
  </>
}

export type Panel = { run: Run, section: Section, trigger: HTMLElement }
export function Details({ panel, phone, close }: { panel: Panel, phone: boolean, close: () => void }) {
  const { run, section, trigger } = panel
  const present = useIsPresent()
  const controls = useDragControls()
  const y = useMotionValue(0)
  const opacity = useTransform(y, [0, innerHeight * .7], [1, 0])
  const reduce = useReducedMotion()
  const rect = trigger.getBoundingClientRect()
  const hidden = reduce ? { opacity: 0 } : phone
    ? { y: innerHeight * .82, scale: .72, opacity: 0 }
    : { opacity: 0, scale: .68, x: -44 }
  const attempts = run.state.attempts.filter((a, i, all) => section === 'Evidence' ? a.evidence && a.evidence !== all[i - 1]?.evidence : a.verdict)
  return <Dialog.Root open={present} modal={phone} onOpenChange={value => { if (!value) close() }}>
    {phone && <Dialog.Overlay forceMount asChild><motion.div className="shade" style={{ opacity }} /></Dialog.Overlay>}
    <Dialog.Content forceMount asChild aria-describedby={undefined} onCloseAutoFocus={e => { e.preventDefault(); trigger.focus({ preventScroll: true }) }}
      onInteractOutside={e => { if (!phone || !present || (e.target as Element).closest("footer button")) e.preventDefault() }}>
      <motion.aside initial={hidden} animate={{ opacity: 1, x: 0, y: 0, scale: 1 }} exit={{ ...hidden, transition: { type: 'spring', duration: reduce ? 0 : .22, bounce: 0 } }}
        style={{ y, transformOrigin: phone ? rect.left + 'px bottom' : 'left ' + rect.top + 'px' }}
        drag={phone ? 'y' : false} dragListener={false} dragControls={controls} dragConstraints={{ top: 0, bottom: 0 }}
        dragElastic={{ top: .04, bottom: 1 }} dragMomentum={false} dragSnapToOrigin
        onDragEnd={(_, info) => { if (info.offset.y + info.velocity.y * .18 > 130) close() }}>
        <header onPointerDown={e => { if (phone && !(e.target as HTMLElement).closest('button')) controls.start(e) }}>
          <Dialog.Title>{section}</Dialog.Title>
          <Dialog.Close aria-label="Close"><X size={20} /></Dialog.Close>
        </header>
        <div className="details" key={section + run.question}>
          {attempts.map(a => <div className={section === 'Judge details' ? 'review' : undefined} key={a.attempt}>
            <h3>Attempt {a.attempt}</h3>
            {a.attempt > 1 && <small className="change">
              {{ answer: 'Revised answer', retrieval: 'New search', sql: 'Revised query', none: '' }[run.state.attempts[a.attempt - 2]?.verdict?.retry_target ?? 'none']}
            </small>}
            {section === 'Evidence' && a.evidence && <Sources data={a.evidence} />}
            {section === 'Judge details' && a.verdict && <>
              <Review v={a.verdict} />
              {a.answer && <details><summary>View answer</summary><Answer text={a.answer} /></details>}
            </>}
          </div>)}
        </div>
      </motion.aside>
    </Dialog.Content>
  </Dialog.Root>
}
