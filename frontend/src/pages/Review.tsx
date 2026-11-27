import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { api, getRole } from '../api'
import {
  AiBadge, Badge, Button, Callout, ConfidenceMeter, CoverageBadge, EmptyState, Icon, Kbd, KbdLight, Panel,
  SectionLabel, SeverityBadge, Skeleton, StatusBadge, confidenceTone, controlCls, cx, toast, useTitle,
} from '../ui'

type Mapping = {
  coverage: 'covered' | 'partial' | 'gap'
  severity: 'high' | 'medium' | 'low'
  reason: string
  similarity: number
  control: { id: number; name: string; owner: string } | null
  policy: { title: string; section: string } | null
}
type DraftedAction = { title: string; owner: string; draft_update: string; due_date: string | null; state: string }
type Ob = {
  id: number
  summary: string
  action: string
  responsible_function: string
  deadline: string | null
  clause_id: string
  page: number
  source_quote: string
  status: 'pending' | 'approved' | 'edited' | 'rejected'
  confidence: number
  confidence_breakdown: { llm: number; quote_match: number; map_similarity: number }
  needs_careful_review: boolean
  ai_generated_pending_review: boolean
  is_synthetic: boolean
  circular: { id: number; title: string; regulator: string } | null
  mapping: Mapping | null
  priority: { score: number; band: string; days_to_deadline: number | null } | null
  drafted_action: DraftedAction | null
}
type Circ = { id: number; title: string; regulator: string }
type AuditRow = { id: number; timestamp: string; actor: string; action: string }

const EDIT_FIELDS = [
  { key: 'summary', label: 'Summary', rows: 2 },
  { key: 'action', label: 'Action', rows: 2 },
  { key: 'responsible_function', label: 'Responsible function', rows: 1 },
  { key: 'deadline', label: 'Deadline', rows: 1, hint: 'An ISO date, a phrase such as "within 6 hours", or empty for none' },
] as const

const SEVERITY_STRIPE = { high: 'border-l-danger', medium: 'border-l-accent', low: 'border-l-line-strong' } as const
const errText = (e: unknown) => String(e).replace(/^Error: /, '')

function quoteEvidence(qm: number): { tone: 'ok' | 'info' | 'warn' | 'danger'; label: string } {
  if (qm >= 1) return { tone: 'ok', label: 'Verbatim in the PDF' }
  if (qm >= 0.5) return { tone: 'info', label: 'Found after normalising text' }
  if (qm > 0) return { tone: 'warn', label: 'Near match only' }
  return { tone: 'danger', label: 'Not found in the document' }
}

export default function Review() {
  useTitle('Review')
  const [rows, setRows] = useState<Ob[]>([])
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadError, setLoadError] = useState('')
  const [circs, setCircs] = useState<Circ[]>([])
  const [filters, setFilters] = useState({ status: 'pending', circular: 'all', coverage: 'all', severity: 'all', sort: 'confidence' })
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [history, setHistory] = useState<AuditRow[]>([])
  const [mode, setMode] = useState<'view' | 'edit' | 'reject'>('view')
  const [draft, setDraft] = useState({ summary: '', action: '', responsible_function: '', deadline: '' })
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [img, setImg] = useState<'loading' | 'ok' | 'error'>('loading')
  const selectAfterLoad = useRef<number | null>(null)
  const isOfficer = getRole() === 'officer'

  const load = useCallback(async () => {
    const q = new URLSearchParams({ sort: filters.sort })
    if (filters.status !== 'all') q.set('status', filters.status)
    if (filters.circular !== 'all') q.set('circular_id', filters.circular)
    if (filters.coverage !== 'all') q.set('coverage', filters.coverage)
    if (filters.severity !== 'all') q.set('severity', filters.severity)
    try {
      const data = await api<Ob[]>(`/obligations?${q}`)
      setRows(data)
      setLoadState('ready')
      // Read the ref here, not inside the updater: React may call an updater twice, and it must stay pure.
      const want = selectAfterLoad.current
      selectAfterLoad.current = null
      setSelectedId((cur) => {
        if (want !== null && data.some((r) => r.id === want)) return want
        return cur !== null && data.some((r) => r.id === cur) ? cur : data[0]?.id ?? null
      })
    } catch (e) {
      setLoadError(errText(e))
      setLoadState('error')
    }
  }, [filters])

  useEffect(() => { void load() }, [load])
  useEffect(() => { api<Circ[]>('/circulars').then(setCircs).catch(() => undefined) }, [])

  const sel = useMemo(() => rows.find((r) => r.id === selectedId) ?? null, [rows, selectedId])
  const selKey = sel ? `${sel.id}:${sel.status}` : ''

  useEffect(() => {
    setMode('view')
    setReason('')
    setImg('loading')
    if (!sel) { setHistory([]); return }
    setDraft({ summary: sel.summary, action: sel.action, responsible_function: sel.responsible_function, deadline: sel.deadline ?? '' })
    api<AuditRow[]>(`/audit?entity=obligation&entity_id=${sel.id}`).then(setHistory).catch(() => setHistory([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey])

  const move = useCallback((d: number) => {
    const i = rows.findIndex((r) => r.id === selectedId)
    const next = rows[Math.min(Math.max(i + d, 0), rows.length - 1)]
    if (next) setSelectedId(next.id)
  }, [rows, selectedId])

  const decide = useCallback(async (decision: 'approve' | 'edit' | 'reject') => {
    if (!sel || busy) return
    setBusy(true)
    const body: Record<string, string> = { decision }
    if (decision === 'edit') Object.assign(body, draft)
    if (decision === 'reject' && reason.trim()) body.reason = reason.trim()
    try {
      const updated = await api<Ob>(`/obligations/${sel.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      const idx = rows.findIndex((r) => r.id === sel.id)
      const stays = filters.status === 'all' || filters.status === updated.status
      const next = stays ? rows.map((r) => (r.id === updated.id ? updated : r)) : rows.filter((r) => r.id !== updated.id)
      setRows(next)
      if (!stays) setSelectedId(next[Math.min(idx, next.length - 1)]?.id ?? null)
      toast(`Finding ${updated.status}. Written to the audit log.`, 'ok')
    } catch (e) {
      toast(errText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }, [sel, busy, draft, reason, rows, filters.status])

  const tripwire = async () => {
    setBusy(true)
    try {
      const r = await api<{ id: number; clause_id: string; llm_confidence: number; quote_match: number; confidence: number; caught: boolean }>('/debug/tripwire', { method: 'POST' })
      selectAfterLoad.current = r.id
      const reset = filters.status !== 'pending' || filters.sort !== 'confidence' || filters.circular !== 'all' || filters.coverage !== 'all' || filters.severity !== 'all'
      if (reset) setFilters({ status: 'pending', circular: 'all', coverage: 'all', severity: 'all', sort: 'confidence' })
      else await load()
      toast(`Tripwire: the AI was ${Math.round(r.llm_confidence * 100)}% sure of a clause that does not exist. Confidence ${r.confidence.toFixed(2)}: ${r.caught ? 'caught and flagged' : 'NOT caught'}.`, r.caught ? 'ok' : 'danger')
    } catch (e) {
      toast(errText(e), 'danger')
    } finally { setBusy(false) }
  }

  const clearTripwire = async () => {
    setBusy(true)
    try {
      const r = await api<{ removed: number }>('/debug/tripwire', { method: 'DELETE' })
      await load()
      toast(`Removed ${r.removed} demo finding${r.removed === 1 ? '' : 's'}. Real findings were not touched.`, 'ok')
    } catch (e) {
      toast(errText(e), 'danger')
    } finally { setBusy(false) }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || e.metaKey || e.ctrlKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 'j' || k === 'arrowdown') { e.preventDefault(); move(1) }
      else if (k === 'k' || k === 'arrowup') { e.preventDefault(); move(-1) }
      else if (!isOfficer || !sel) return
      else if (k === 'a') { e.preventDefault(); void decide('approve') }
      else if (k === 'e') { e.preventDefault(); setMode('edit') }
      else if (k === 'r') { e.preventDefault(); setMode('reject') } // else the "r" is typed into the reason box
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [move, decide, isOfficer, sel])

  const setFilter = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLSelectElement>) => setFilters({ ...filters, [k]: e.target.value })
  const sCls = cx(controlCls, 'h-8 text-xs')
  const selQuote = sel ? quoteEvidence(sel.confidence_breakdown.quote_match) : null
  const conf = sel ? confidenceTone(sel.confidence) : null

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:h-[calc(100dvh-6.5rem)] lg:grid-cols-[minmax(260px,300px)_minmax(0,1fr)_minmax(0,1fr)]">
      {/* ---------------- Queue ---------------- */}
      <Panel className="flex min-h-0 flex-col" aria-label="Review queue">
        <div className="space-y-2.5 border-b border-line p-3">
          <div className="flex items-center justify-between">
            <h1 className="font-serif text-lg font-semibold">Review queue</h1>
            <Badge tone="brand"><span className="tabular-nums">{rows.length}</span> shown</Badge>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <select aria-label="Status" className={sCls} value={filters.status} onChange={setFilter('status')}>
              <option value="pending">Status: Pending</option><option value="approved">Status: Approved</option>
              <option value="edited">Status: Edited</option><option value="rejected">Status: Rejected</option>
              <option value="all">Status: All</option>
            </select>
            <select aria-label="Sort order" className={sCls} value={filters.sort} onChange={setFilter('sort')}>
              <option value="confidence">Least confident</option>
              <option value="priority">Top priority</option>
            </select>
            <select aria-label="Circular" className={sCls} value={filters.circular} onChange={setFilter('circular')}>
              <option value="all">All circulars</option>
              {circs.map((c) => <option key={c.id} value={c.id}>{c.regulator}: {c.title.slice(0, 22)}</option>)}
            </select>
            <select aria-label="Coverage" className={sCls} value={filters.coverage} onChange={setFilter('coverage')}>
              <option value="all">Any coverage</option><option value="gap">Gap</option>
              <option value="partial">Partial</option><option value="covered">Covered</option>
            </select>
            <select aria-label="Severity" className={cx(sCls, 'col-span-2')} value={filters.severity} onChange={setFilter('severity')}>
              <option value="all">Any severity</option><option value="high">High</option>
              <option value="medium">Medium</option><option value="low">Low</option>
            </select>
          </div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-faint max-lg:hidden">
            <span><KbdLight>J</KbdLight> <KbdLight>K</KbdLight> move</span>
            <span><KbdLight>A</KbdLight> approve</span><span><KbdLight>E</KbdLight> edit</span><span><KbdLight>R</KbdLight> reject</span>
          </p>
        </div>

        <ul className="min-h-0 flex-1 overflow-y-auto max-lg:h-72 max-lg:flex-none" aria-label="Findings">
          {loadState === 'loading' && Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="space-y-2 border-b border-line px-3 py-3"><Skeleton className="h-3 w-24" /><Skeleton className="h-4 w-full" /><Skeleton className="h-3 w-2/3" /></li>
          ))}
          {loadState === 'error' && (
            <li className="p-3"><Callout tone="danger" title="Could not load findings" action={<Button size="sm" onClick={() => { setLoadState('loading'); void load() }}>Retry</Button>}>{loadError}</Callout></li>
          )}
          {loadState === 'ready' && rows.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => setSelectedId(r.id)} aria-current={r.id === selectedId ? 'true' : undefined}
                className={cx('block w-full border-b border-line border-l-[3px] px-3 py-2.5 text-left transition-colors duration-150',
                  r.mapping ? SEVERITY_STRIPE[r.mapping.severity] : 'border-l-line-strong',
                  r.id === selectedId ? 'bg-brand-soft' : 'hover:bg-paper')}>
                <div className="mb-1.5 flex flex-wrap items-center gap-1">
                  {r.mapping && <CoverageBadge level={r.mapping.coverage} />}
                  {r.mapping && <SeverityBadge level={r.mapping.severity} />}
                  {r.status !== 'pending' && <StatusBadge status={r.status} />}
                  {r.is_synthetic && <Badge tone="brand">Demo</Badge>}
                  {r.needs_careful_review && <Badge tone="danger">Review carefully</Badge>}
                </div>
                <p className="line-clamp-2 text-[13px] font-medium leading-snug">{r.summary}</p>
                <div className="mt-1.5 flex items-center gap-2 text-[11px] text-faint">
                  <span className={cx('inline-flex items-center gap-1 font-medium tabular-nums', r.confidence < 0.6 ? 'text-danger' : 'text-muted')}>
                    <span className={cx('h-1.5 w-1.5 rounded-full', confidenceTone(r.confidence).bar)} aria-hidden="true" />{r.confidence.toFixed(2)}
                  </span>
                  <span className="truncate">{r.circular?.regulator} · {r.clause_id} · p.{r.page}</span>
                </div>
              </button>
            </li>
          ))}
          {loadState === 'ready' && !rows.length && (
            <li>
              <EmptyState icon={filters.status === 'pending' ? 'check' : 'inbox'} title={filters.status === 'pending' ? 'All caught up' : 'Nothing in this view'}
                action={filters.status !== 'all' ? <Button size="sm" onClick={() => setFilters({ ...filters, status: 'all' })}>Show all statuses</Button> : undefined}>
                {filters.status === 'pending' ? 'No findings are waiting for a decision with these filters.' : 'Try changing the filters.'}
              </EmptyState>
            </li>
          )}
        </ul>

        {isOfficer && (
          <details className="border-t border-line px-3 py-2">
            <summary className="cursor-pointer select-none text-xs font-medium text-muted hover:text-ink">Demo tools</summary>
            <div className="mt-2 grid gap-1.5">
              <Button size="sm" variant="danger-outline" icon="zap" disabled={busy} onClick={() => void tripwire()}
                title="Inject a fabricated clause and watch the checker catch it">Inject a fake clause</Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void clearTripwire()}
                title="Remove every demo finding. Real findings are never touched.">Clear demo findings</Button>
            </div>
          </details>
        )}
      </Panel>

      {/* ---------------- Finding ---------------- */}
      <Panel className="flex min-h-0 flex-col" aria-label="Finding">
        {!sel ? (
          loadState === 'loading'
            ? <div className="space-y-3 p-5"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-7 w-3/4" /><Skeleton className="h-24 w-full" /></div>
            : <EmptyState icon="review" title="Select a finding">Choose a finding from the queue to see its evidence, the matched control and the drafted action.</EmptyState>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
              <div className="fade-in space-y-3" key={selKey}>
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusBadge status={sel.status} />
                  {sel.ai_generated_pending_review && <AiBadge />}
                  {sel.needs_careful_review && <Badge tone="danger"><Icon name="alert" className="h-3 w-3" />Needs careful review</Badge>}
                  {sel.is_synthetic && <Badge tone="brand">Demo tripwire</Badge>}
                </div>
                <nav aria-label="Clause" className="flex flex-wrap items-center gap-1 text-xs text-muted">
                  <span className="font-medium text-ink">{sel.circular?.regulator}</span>
                  {sel.clause_id.split(' > ').map((part, i) => (
                    <Fragment key={i}><Icon name="chevron" className="h-3 w-3 text-faint" /><span>{part}</span></Fragment>
                  ))}
                  <span className="text-faint">· page {sel.page}</span>
                </nav>

                {sel.is_synthetic && (
                  <Callout tone="info" title="Demo tripwire">This clause was fabricated to test the checker. It is not in the circular and is excluded from analysis, summaries and exports.</Callout>
                )}

                {mode === 'edit' ? (
                  <div className="space-y-3 rounded-lg border border-info/30 bg-info-soft/50 p-3">
                    {EDIT_FIELDS.map((f) => (
                      <div key={f.key} className="grid gap-1">
                        <label htmlFor={`edit-${f.key}`} className="text-xs font-medium text-muted">{f.label}</label>
                        <textarea id={`edit-${f.key}`} rows={f.rows} className={cx(controlCls, 'h-auto py-1.5')} value={draft[f.key]}
                          onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} />
                        {'hint' in f && <p className="text-xs text-faint">{f.hint}</p>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <>
                    <h2 className="font-serif text-[21px] font-semibold leading-snug tracking-tight">{sel.summary}</h2>
                    <dl className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
                      <dt className="text-muted">Action</dt><dd>{sel.action}</dd>
                      <dt className="text-muted">Responsible</dt><dd>{sel.responsible_function}</dd>
                      <dt className="text-muted">Deadline</dt>
                      <dd>{sel.deadline ?? <span className="text-faint">None stated</span>}{sel.priority?.days_to_deadline != null && <span className="text-muted"> ({sel.priority.days_to_deadline} days)</span>}</dd>
                    </dl>
                  </>
                )}
              </div>

              <section aria-labelledby="ev">
                <SectionLabel id="ev">Evidence from the circular</SectionLabel>
                <figure>
                  <blockquote className="rounded-r-lg border-l-[3px] border-accent bg-accent-soft/70 px-3.5 py-2.5 font-serif text-[15px] leading-relaxed">
                    “{sel.source_quote}”
                  </blockquote>
                  {selQuote && (
                    <figcaption className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                      <Badge tone={selQuote.tone} dot>{selQuote.label}</Badge><span>checked against page {sel.page}</span>
                    </figcaption>
                  )}
                </figure>
              </section>

              <section aria-labelledby="cf" className="border-t border-line pt-4">
                <div className="mb-2 flex items-center justify-between">
                  <SectionLabel id="cf">Why this confidence?</SectionLabel>
                  {conf && <Badge tone={conf.tone}>{sel.confidence.toFixed(2)} · {conf.label}</Badge>}
                </div>
                <div className="space-y-2">
                  <ConfidenceMeter value={sel.confidence_breakdown.llm} label="AI certainty" weight="40%" />
                  <ConfidenceMeter value={sel.confidence_breakdown.quote_match} label="Quote found in PDF" weight="40%" />
                  <ConfidenceMeter value={sel.confidence_breakdown.map_similarity} label="Control match" weight="20%" />
                </div>
              </section>

              {sel.mapping && (
                <section aria-labelledby="ga" className="border-t border-line pt-4">
                  <SectionLabel id="ga">Gap analysis</SectionLabel>
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <CoverageBadge level={sel.mapping.coverage} />
                    <SeverityBadge level={sel.mapping.severity} suffix=" severity" />
                    {sel.priority && <Badge tone={sel.priority.band === 'critical' || sel.priority.band === 'high' ? 'danger' : sel.priority.band === 'medium' ? 'warn' : 'neutral'}>Priority {sel.priority.score}</Badge>}
                  </div>
                  <p className="text-sm">
                    {sel.mapping.control
                      ? <>Matched control <b className="font-semibold">{sel.mapping.control.name}</b> <span className="text-muted">(owner {sel.mapping.control.owner}{sel.mapping.policy ? ` · ${sel.mapping.policy.section}` : ''} · similarity {sel.mapping.similarity.toFixed(2)})</span></>
                      : <span className="text-muted">No existing control matches this obligation.</span>}
                  </p>
                  <p className="mt-1.5 text-sm text-ink/80">{sel.mapping.reason}</p>
                </section>
              )}

              {sel.drafted_action && (
                <section aria-labelledby="da" className="border-t border-line pt-4">
                  <SectionLabel id="da">Drafted action</SectionLabel>
                  {sel.drafted_action.state === 'needs_rereview' && (
                    <div className="mb-2"><Callout tone="warn" title="Needs re-review">The clause this task rests on was changed or withdrawn in an amendment.</Callout></div>
                  )}
                  <p className="text-sm font-semibold">{sel.drafted_action.title}</p>
                  <p className="mb-2 text-xs text-muted">Owner {sel.drafted_action.owner}{sel.drafted_action.due_date ? ` · due ${sel.drafted_action.due_date}` : ''}</p>
                  <pre className="whitespace-pre-wrap rounded-lg border border-line bg-paper p-3 font-mono text-xs leading-relaxed">{sel.drafted_action.draft_update}</pre>
                </section>
              )}

              <section aria-labelledby="hi" className="border-t border-line pt-4">
                <SectionLabel id="hi">Decision history</SectionLabel>
                {history.length ? (
                  <ol className="space-y-1 text-xs text-muted">
                    {history.map((h) => (
                      <li key={h.id} className="flex items-center gap-2">
                        <span className="tabular-nums">{new Date(h.timestamp + 'Z').toLocaleString()}</span>
                        <Badge tone="neutral">{h.action.replace(/_/g, ' ')}</Badge><span>by {h.actor.replace(/_/g, ' ')}</span>
                      </li>
                    ))}
                  </ol>
                ) : <p className="text-xs text-faint">No decisions recorded yet.</p>}
              </section>
            </div>

            <div className="border-t border-line bg-paper/60 p-3">
              {!isOfficer ? (
                <Callout tone="neutral" title="Read-only for this role">Switch to Compliance Officer (top right) to approve, edit or reject.</Callout>
              ) : mode === 'edit' ? (
                <div className="flex gap-2">
                  <Button variant="primary" size="lg" icon="check" loading={busy} onClick={() => void decide('edit')}>Save edit</Button>
                  <Button size="lg" onClick={() => setMode('view')}>Cancel</Button>
                </div>
              ) : mode === 'reject' ? (
                <div className="flex flex-wrap gap-2">
                  <label htmlFor="reject-reason" className="sr-only">Reason for rejecting</label>
                  <input id="reject-reason" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)"
                    onKeyDown={(e) => { if (e.key === 'Enter') void decide('reject') }} className={cx(controlCls, 'h-10 min-w-0 flex-1 basis-44')} />
                  <Button variant="danger" size="lg" loading={busy} onClick={() => void decide('reject')}>Confirm reject</Button>
                  <Button size="lg" onClick={() => setMode('view')}>Cancel</Button>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button variant="success" size="lg" icon="check" loading={busy} onClick={() => void decide('approve')}>Approve <Kbd>A</Kbd></Button>
                  <Button variant="primary" size="lg" icon="pencil" onClick={() => setMode('edit')}>Edit <Kbd>E</Kbd></Button>
                  <Button variant="danger-outline" size="lg" icon="x" onClick={() => setMode('reject')}>Reject <KbdLight>R</KbdLight></Button>
                </div>
              )}
            </div>
          </>
        )}
      </Panel>

      {/* ---------------- Source page ---------------- */}
      <Panel className="flex min-h-0 flex-col" aria-label="Source page">
        <div className="flex items-center gap-2 border-b border-line px-4 py-3">
          <Icon name="file" className="h-4 w-4 text-muted" />
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold" title={sel?.circular?.title}>{sel?.circular?.title ?? 'Source document'}</h2>
          {sel && <Badge tone="neutral">Page {sel.page}</Badge>}
        </div>
        {sel && sel.confidence_breakdown.quote_match === 0 && (
          <div className="border-b border-line p-3"><Callout tone="danger" role="alert" title="Quote not found">The quoted text does not appear anywhere in this document. Do not rely on this finding.</Callout></div>
        )}
        {sel && sel.confidence_breakdown.quote_match > 0 && sel.confidence_breakdown.quote_match < 0.5 && (
          <div className="border-b border-line p-3"><Callout tone="warn" role="alert" title="Near match only">Check the wording against the highlighted text on the page.</Callout></div>
        )}
        <div className="min-h-0 flex-1 overflow-auto bg-neutral-soft p-3 max-lg:max-h-[40rem]">
          {sel && img === 'loading' && <Skeleton className="mx-auto h-[28rem] w-full max-w-[760px] bg-surface" />}
          {sel && img !== 'error' && (
            <img key={selKey} src={`/api/obligations/${sel.id}/page-image`} alt={`Page ${sel.page} of the source circular, with the quoted clause highlighted`}
              onLoad={() => setImg('ok')} onError={() => setImg('error')}
              className={cx('mx-auto w-full max-w-[760px] rounded bg-surface shadow-card', img === 'loading' && 'sr-only')} />
          )}
          {sel && img === 'error' && (
            <EmptyState icon="file" title="Source page unavailable">The original PDF is missing or unreadable, so the clause cannot be shown in place.</EmptyState>
          )}
          {!sel && <EmptyState icon="file" title="No finding selected">The source page appears here with the clause highlighted.</EmptyState>}
        </div>
      </Panel>
    </div>
  )
}
