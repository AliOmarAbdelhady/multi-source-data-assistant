import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AnimatePresence, MotionConfig } from 'motion/react'
import { ArrowUp, ArrowUpRight, ChartNoAxesCombined, Moon, PackageOpen, ReceiptText, ShoppingBag, Square, Sun } from 'lucide-react'
import { ask, examples, initialState, reduceEvent, tokens, type Health } from '@novacart/shared'
import { Result, status, type Run } from './Workflow'
import { Details, type Panel } from './Details'
import { Glass } from './Glass'
import { Parcel } from './Parcel'
import './style.css'

function useMedia(query: string) {
  const [matches, set] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const media = matchMedia(query)
    function update() { set(media.matches) }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

function App() {
  const system = useMedia('(prefers-color-scheme: dark)')
  const phone = useMedia('(max-width: 759px)')
  const [manual, setManual] = useState<boolean>()
  const dark = manual ?? system
  const [mode, setMode] = useState<Health['mode'] | 'offline'>()
  const [runs, setRuns] = useState<Run[]>([])
  const [input, setInput] = useState('')
  const [panel, setPanel] = useState<Panel>()
  const anchor = useRef<{ article: HTMLElement, top: number } | null>(null)
  const request = useRef<AbortController | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const origin = useRef<DOMRect | undefined>(undefined)
  const list = useRef<HTMLDivElement>(null)
  const last = runs.at(-1)
  const busy = !!last && !(last.state.final || last.state.error || last.offline || last.stopped)

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = dark ? 'dark' : 'light'
    for (const [name, color] of Object.entries(dark ? tokens.dark : tokens.light)) root.style.setProperty('--' + name, color)
  }, [dark])
  async function health() {
    try {
      const res = await fetch('/api/health')
      const data: Health = await res.json()
      setMode(data.mode)
    } catch { setMode('offline') }
  }
  useEffect(() => {
    function pointer() { delete document.documentElement.dataset.keyboard }
    function keyboard(event: KeyboardEvent) {
      if (event.key === 'Tab') document.documentElement.dataset.keyboard = 'true'
    }
    window.addEventListener('pointerdown', pointer, true)
    window.addEventListener('keydown', keyboard, true)
    return () => {
      window.removeEventListener('pointerdown', pointer, true)
      window.removeEventListener('keydown', keyboard, true)
    }
  }, [])
  useEffect(() => { void health(); return () => request.current?.abort() }, [])
  useLayoutEffect(() => {
    const el = field.current!
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }, [input])
  useLayoutEffect(() => {
    const article = list.current?.lastElementChild
    article?.scrollIntoView({ block: 'start' })
    const heading = article?.querySelector('h2')
    const from = origin.current
    if (!heading?.animate || !from) return
    const to = heading.getBoundingClientRect()
    const transform = matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 'none' : `translate(${from.left - to.left}px,${from.top - to.top}px) scale(.76)`
    const move = heading.animate([{ transform, opacity: .45 }, { transform: 'none', opacity: 1 }],
      { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' })
    return () => move.cancel()
  }, [runs.length])

  // A narrower history wraps earlier questions onto more lines. Keep the
  // selected question in place across the desktop split-view change.
  function show(next?: Panel) {
    const article = (next ?? panel)?.trigger.closest('article')
    if (!phone && article) anchor.current = { article, top: article.getBoundingClientRect().top }
    setPanel(next)
  }
  useLayoutEffect(() => {
    if (!anchor.current) return
    const { article, top } = anchor.current
    window.scrollBy(0, article.getBoundingClientRect().top - top)
    anchor.current = null
  }, [panel])

  function changeLast(update: (r: Run) => Run) {
    setRuns(all => [...all.slice(0, -1), update(all[all.length - 1])])
  }
  function stop() {
    if (!request.current) return
    request.current.abort()
    request.current = null
    changeLast(r => ({ ...r, stopped: true }))
    field.current?.focus()
  }
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      if (panel) show()
      else stop()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [panel])

  async function send(question: string, source: Element | null = field.current) {
    question = question.trim()
    if (!question || request.current) return
    origin.current = source?.getBoundingClientRect()
    if (mode === 'offline') void health()
    const controller = new AbortController()
    request.current = controller
    setPanel(undefined)
    setInput('')
    field.current?.focus()
    setRuns(all => [...all, { question, state: initialState }])
    try {
      for await (const event of ask(question, { signal: controller.signal })) {
        if (controller.signal.aborted) return
        changeLast(r => ({ ...r, state: reduceEvent(r.state, event) }))
      }
    } catch {
      if (!controller.signal.aborted) {
        changeLast(r => ({ ...r, offline: true }))
        void health()
      }
    } finally {
      if (request.current === controller) request.current = null
    }
  }

  return <MotionConfig reducedMotion="user" transition={{ type: 'spring', ...tokens.spring }}>
    <main className={panel && !phone ? 'split' : ''}>
      <Glass className="top">
        <ShoppingBag size={21} /><b>NovaCart</b>
        {mode && mode !== 'live' && <small>{mode === 'demo' ? 'Demo data' : 'Gateway offline'}</small>}
        <button aria-label={dark ? 'Use light theme' : 'Use dark theme'} onClick={() => setManual(!dark)}>{dark ? <Sun /> : <Moon />}</button>
      </Glass>
      {!last ? <div className="intro">
        <Parcel />
        <h1>Ask NovaCart</h1>
        <p>Explore store policies and order data.</p>
        <div className="examples">
          {Object.values(examples).map((q, i) => {
            const Icon = [PackageOpen, ReceiptText, ChartNoAxesCombined][i]
            return <button key={q} onClick={e => send(q, e.currentTarget.querySelector("span"))}><Icon /><span>{q}</span><ArrowUpRight size={17} /></button>
          })}
        </div>
      </div> : <div className="history" ref={list}>
        {runs.map((run, i) => <Result run={run} key={i} open={(section, trigger) => show({ run, section, trigger })} />)}
      </div>}
      <div role="status" className="sr">{last && status(last)}</div>
      <Glass className="composer">
        <textarea ref={field} aria-label="Question" rows={1} maxLength={500} value={input} placeholder="Ask a question…"
          onChange={e => setInput(e.target.value)} onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(input) }
          }} />
        {input.length >= 450 && <small>{input.length}/500</small>}
        <button aria-label={busy ? 'Stop' : 'Send'} disabled={!busy && !input.trim()} onClick={() => busy ? stop() : send(input)}>
          {busy ? <Square fill="currentColor" size={16} /> : <ArrowUp />}
        </button>
      </Glass>
    </main>
    <AnimatePresence>{panel && <Details panel={panel} phone={phone} close={() => show()} />}</AnimatePresence>
  </MotionConfig>
}

createRoot(document.getElementById('root')!).render(<App />)
