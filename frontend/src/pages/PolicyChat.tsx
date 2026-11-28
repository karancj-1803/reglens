import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { api } from '../api'
import { Button, Icon, Select, Spinner, cx, toast, useTitle } from '../ui'

type Citation = { policy_id: number; title: string; section: string; snippet: string; score: number }
type Reply = { reply: string; refused: boolean; citations: Citation[]; mode: 'llm' | 'extractive' | 'refusal' }
type Msg = { id: number; role: 'user' | 'assistant'; content: string; refused?: boolean; citations?: Citation[]; fresh?: boolean }

const STARTERS = [
  'How quickly is access revoked when someone leaves?',
  'How often is user access reviewed?',
  'How are personal data breaches handled?',
  'What is the policy on remote working from abroad?',
]

const reduced = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** Reveals a new answer progressively, like a streamed reply. Older messages and reduced-motion users get the full text. */
function useReveal(text: string, animate: boolean) {
  const [n, setN] = useState(animate && !reduced() ? 0 : text.length)
  useEffect(() => {
    if (!animate || reduced()) { setN(text.length); return }
    let raf = 0
    const start = performance.now()
    const tick = (t: number) => {
      const k = Math.min(text.length, Math.floor(((t - start) / 1000) * 260))
      setN(k)
      if (k < text.length) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [text, animate])
  return n
}

const Avatar = () => (
  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-rl-panel border border-rl-hairline bg-rl-surface text-rl-ink" aria-hidden="true">
    <Icon name="shield" className="h-4 w-4" />
  </span>
)

function Sources({ items }: { items: Citation[] }) {
  const [open, setOpen] = useState<number | null>(null)
  const active = items.find((c) => c.policy_id === open)
  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs font-medium text-rl-muted">Sources</span>
        {items.map((c, i) => (
          <button key={c.policy_id} type="button" aria-expanded={open === c.policy_id} onClick={() => setOpen(open === c.policy_id ? null : c.policy_id)}
            className={cx('inline-flex h-7 items-center gap-1.5 rounded-rl-tag border px-2 text-xs transition-colors duration-150',
              open === c.policy_id ? 'border-rl-accent bg-rl-accent-wash text-rl-ink' : 'border-rl-hairline bg-rl-surface text-rl-muted hover:border-rl-divider hover:text-rl-ink')}>
            <span className="data text-rl-ink">{i + 1}</span>
            <span className="max-w-[14rem] truncate">{c.section}</span>
          </button>
        ))}
      </div>
      {active && (
        <div className="mt-2 rounded-rl-panel border border-rl-hairline bg-rl-surface p-3 text-xs">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="font-semibold text-rl-ink">{active.title}<span className="font-normal text-rl-muted"> · {active.section}</span></span>
            <span className="data text-rl-muted" title="Retrieval similarity">match {active.score.toFixed(2)}</span>
          </div>
          <p className="mt-2 border-l border-rl-divider pl-2.5 leading-relaxed text-rl-muted">{active.snippet}</p>
        </div>
      )}
    </div>
  )
}

function Assistant({ m }: { m: Msg }) {
  const n = useReveal(m.content, !!m.fresh)
  const done = n >= m.content.length
  const copy = () => { void navigator.clipboard?.writeText(m.content).then(() => toast('Answer copied', 'ok'), () => toast('Could not copy', 'danger')) }
  return (
    <div className="flex gap-3">
      <Avatar />
      <div className="min-w-0 flex-1">
        {m.refused ? (
          <div className="border-l-2 border-rl-partial pl-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-rl-partial"><Icon name="alert" className="h-3.5 w-3.5" />Not covered by approved policies</p>
            <p className="mt-1 text-[15px] leading-7 text-rl-ink">{m.content.slice(0, n)}</p>
          </div>
        ) : (
          <p className="whitespace-pre-wrap text-[15px] leading-7 text-rl-ink">{m.content.slice(0, n)}</p>
        )}
        {done && m.citations && m.citations.length > 0 && <Sources items={m.citations} />}
        {done && !m.refused && (
          <div className="mt-2 -ml-1.5">
            <button type="button" onClick={copy} aria-label="Copy answer" title="Copy"
              className="grid h-7 w-7 place-items-center rounded-rl-panel text-rl-muted transition-colors hover:bg-rl-neutral-wash hover:text-rl-ink">
              <Icon name="copy" className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function Thinking() {
  return (
    <div className="flex items-center gap-3" role="status">
      <Avatar />
      <span className="flex items-center gap-1" aria-hidden="true">
        {[0, 1, 2].map((i) => <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-rl-dot bg-rl-muted" style={{ animationDelay: `${i * 160}ms` }} />)}
      </span>
      <span className="text-sm text-rl-muted">Searching approved policies</span>
    </div>
  )
}

export default function PolicyChat() {
  useTitle('Policy chatbot')
  const uid = useId()
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [policies, setPolicies] = useState<string[]>([])
  const [policy, setPolicy] = useState('')
  const seq = useRef(0)
  const scroller = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    api<{ policies: string[] }>('/policy-chat/policies').then((r) => setPolicies(r.policies)).catch(() => setPolicies([]))
  }, [])

  // Keep the newest text in view while an answer reveals, unless the reader has scrolled up.
  useEffect(() => {
    const el = inner.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => { if (stick.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const onScroll = () => {
    const s = scroller.current
    if (s) stick.current = s.scrollHeight - s.scrollTop - s.clientHeight < 80
  }

  const grow = () => {
    const t = box.current
    if (!t) return
    t.style.height = 'auto'
    t.style.height = `${Math.min(t.scrollHeight, 168)}px`
  }
  useEffect(grow, [input])

  const send = async (text: string, replay = false) => {
    const message = text.trim()
    if (!message || busy) return
    const history = msgs.slice(-10).map(({ role, content }) => ({ role, content }))
    stick.current = true
    if (!replay) setMsgs((m) => [...m, { id: ++seq.current, role: 'user', content: message }])
    setInput('')
    setErr('')
    setBusy(true)
    try {
      const r = await api<Reply>('/policy-chat', { method: 'POST', body: JSON.stringify({ message, history, policy: policy || null }) })
      setMsgs((m) => [...m, { id: ++seq.current, role: 'assistant', content: r.reply, refused: r.refused, citations: r.citations, fresh: true }])
    } catch (e) {
      setErr(String(e).replace(/^Error: /, ''))
    } finally {
      setBusy(false)
      box.current?.focus()
    }
  }

  const retry = () => { const last = [...msgs].reverse().find((m) => m.role === 'user'); if (last) void send(last.content, true) }
  const onSubmit = (e: FormEvent) => { e.preventDefault(); void send(input) }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(input) }
  }
  const reset = () => { setMsgs([]); setErr(''); setInput(''); box.current?.focus() }
  const empty = !msgs.length && !busy

  return (
    <div className="fade-in -my-2 flex h-[calc(100dvh-7.5rem)] min-h-[26rem] flex-col">
      <div className="flex h-9 items-center justify-end">
        {msgs.length > 0 && <Button size="sm" variant="ghost" icon="plus" onClick={reset}>New chat</Button>}
      </div>

      <div ref={scroller} onScroll={onScroll} role="log" aria-live="polite" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto">
        <div ref={inner} className={cx('mx-auto flex w-full max-w-3xl flex-col gap-7 px-1 pb-6 pt-2', empty && 'min-h-full justify-center')}>
          {empty && (
            <div className="text-center">
              <span className="mx-auto grid h-11 w-11 place-items-center rounded-rl-panel border border-rl-hairline bg-rl-surface text-rl-ink"><Icon name="shield" className="h-5 w-5" /></span>
              <h1 className="mt-5 text-2xl font-semibold tracking-tight text-rl-ink">What would you like to know about our policies?</h1>
              <p className="mx-auto mt-2 max-w-md text-sm text-rl-muted">Answers come only from the approved policy handbook and cite their source. If nothing approved covers it, you will be told.</p>
              <div className="mt-8 grid gap-2 text-left sm:grid-cols-2">
                {STARTERS.map((s) => (
                  <button key={s} type="button" onClick={() => void send(s)}
                    className="rounded-rl-panel border border-rl-hairline bg-rl-surface px-3.5 py-3 text-sm text-rl-ink transition-colors duration-150 hover:border-rl-divider hover:bg-rl-neutral-wash">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          {msgs.map((m) => m.role === 'user' ? (
            <div key={m.id} className="flex justify-end">
              <p className="max-w-[85%] whitespace-pre-wrap rounded-rl-panel bg-rl-neutral-wash px-3.5 py-2.5 text-[15px] leading-7 text-rl-ink">{m.content}</p>
            </div>
          ) : <Assistant key={m.id} m={m} />)}

          {busy && <Thinking />}
          {err && (
            <div className="flex items-center gap-3 pl-10 text-sm text-rl-gap" role="alert">
              <Icon name="alert" className="h-4 w-4" />
              <span className="min-w-0 flex-1 truncate" title={err}>Could not get an answer. {err}</span>
              <Button size="sm" onClick={retry}>Retry</Button>
            </div>
          )}
        </div>
      </div>

      <div className="mx-auto w-full max-w-3xl px-1 pb-1 pt-2">
        <form onSubmit={onSubmit}
          className="rounded-rl-panel border border-rl-divider bg-rl-surface transition-colors duration-150 focus-within:border-rl-accent focus-within:ring-1 focus-within:ring-rl-accent">
          <label htmlFor={`${uid}-m`} className="sr-only">Your question</label>
          <textarea ref={box} id={`${uid}-m`} rows={1} maxLength={2000} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKey} autoFocus
            placeholder="Ask about an approved policy"
            className="block max-h-[168px] w-full resize-none bg-transparent px-3.5 pb-1 pt-3 text-[15px] leading-6 text-rl-ink placeholder:text-rl-muted focus:outline-none" />
          <div className="flex items-center justify-between gap-2 px-2 pb-2">
            <div className="flex min-w-0 items-center gap-1.5 text-xs text-rl-muted">
              <Icon name="file" className="ml-1 h-3.5 w-3.5" />
              <label htmlFor={`${uid}-p`} className="sr-only">Policy scope</label>
              <Select id={`${uid}-p`} bare value={policy} onChange={setPolicy} className="max-w-[12rem] sm:max-w-xs"
                options={[{ value: '', label: 'All approved policies' }, ...policies.map((p) => ({ value: p, label: p }))]} />
            </div>
            <button type="submit" disabled={!input.trim() || busy} aria-label="Send"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-rl-panel bg-rl-accent text-rl-on-accent transition-colors duration-150 hover:bg-rl-accent-hover disabled:cursor-not-allowed disabled:opacity-35">
              {busy ? <Spinner className="h-4 w-4" /> : <Icon name="arrowup" className="h-4 w-4" />}
            </button>
          </div>
        </form>
        <p className="mt-2 text-center text-xs text-rl-muted">AI-generated from approved policies only. Check the cited source before acting.</p>
      </div>
    </div>
  )
}
