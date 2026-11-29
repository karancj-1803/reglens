import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { api, getRole, openFile, useAuthedImage } from '../api'
import UploadFlow from '../UploadFlow'
import {
  AiBadge, Badge, Button, Callout, ConfidenceMeter, CoverageBadge, EmptyState, Icon, KbdLight, Panel,
  SectionLabel, Select, SeverityBadge, Skeleton, StatusBadge, buttonCls, confidenceTone, controlCls, cx, toast, useTitle,
} from '../ui'

type Mapping = {
  coverage: 'covered' | 'partial' | 'gap'
  severity: 'high' | 'medium' | 'low'
  reason: string
  similarity: number
  overridden: boolean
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
type ControlRow = { id: number; name: string; owner: string; policy: string | null }
type BulkPreview = { eligible: number; threshold: number; sample: { id: number; clause_id: string; summary: string; confidence: number }[] }
const NO_CONTROL = 'none'
type AuditRow = { id: number; timestamp: string; actor: string; action: string }

const EDIT_FIELDS = [
  { key: 'summary', label: 'Summary', rows: 2 },
  { key: 'action', label: 'Action', rows: 2 },
  { key: 'responsible_function', label: 'Responsible function', rows: 1 },
  { key: 'deadline', label: 'Deadline', rows: 1, hint: 'An ISO date, a phrase such as "within 6 hours", or empty for none' },
] as const

const SEVERITY_STRIPE = { high: 'border-l-rl-gap', medium: 'border-l-rl-partial', low: 'border-l-rl-divider' } as const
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
  const [circsKnown, setCircsKnown] = useState(false) // true once we know whether this user has any circulars
  const [noCircs, setNoCircs] = useState(false)
  const [filters, setFilters] = useState({ status: 'pending', circular: 'all', coverage: 'all', severity: 'all', sort: 'confidence' })
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [history, setHistory] = useState<AuditRow[]>([])
  const [mode, setMode] = useState<'view' | 'edit' | 'reject'>('view')
  const [draft, setDraft] = useState({ summary: '', action: '', responsible_function: '', deadline: '' })
  const [map, setMap] = useState({ control: NO_CONTROL, coverage: 'gap', severity: 'medium' }) // mapping override draft
  const [controls, setControls] = useState<ControlRow[]>([])
  const [bulk, setBulk] = useState<BulkPreview | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [fullScreen, setFullScreen] = useState(false)
  const [modalZoom, setModalZoom] = useState(false)
  // /review?id=123 (from the dashboard or amendments) opens that finding. Read once, then drop it from the URL.
  const [params, setParams] = useSearchParams()
  const selectAfterLoad = useRef<number | null>(Number(params.get('id')) || null)
  const revealRow = useRef(false)
  const listRef = useRef<HTMLUListElement>(null)
  const findingRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (params.has('id')) setParams({}, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const isOfficer = getRole() === 'officer'

  const load = useCallback(async () => {
    const q = new URLSearchParams({ sort: filters.sort })
    if (filters.status !== 'all') q.set('status', filters.status)
    if (filters.circular !== 'all') q.set('circular_id', filters.circular)
    if (filters.coverage !== 'all') q.set('coverage', filters.coverage)
    if (filters.severity !== 'all') q.set('severity', filters.severity)
    try {
      const data = await api<Ob[]>(`/obligations?${q}`)
      // Read the ref here, not inside the updater: React may call an updater twice, and it must stay pure.
      const want = selectAfterLoad.current
      if (want !== null && filters.status !== 'all' && !data.some((r) => r.id === want)) {
        // The requested finding is outside this view (already decided, say): widen to every status and keep the target.
        setFilters((f) => ({ ...f, status: 'all' }))
        return
      }
      setRows(data)
      setLoadState('ready')
      selectAfterLoad.current = null
      revealRow.current = want !== null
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
  const loadCircs = useCallback(() => api<Circ[]>('/circulars')
    .then((c) => { setCircs(c); setNoCircs(c.length === 0) })
    .catch(() => undefined)
    .finally(() => setCircsKnown(true)), [])
  useEffect(() => { void loadCircs() }, [loadCircs])
  useEffect(() => { if (isOfficer) api<ControlRow[]>('/controls').then(setControls).catch(() => undefined) }, [isOfficer])

  const sel = useMemo(() => rows.find((r) => r.id === selectedId) ?? null, [rows, selectedId])

  // After a deep link or the tripwire picks a finding, bring its row into view in the queue.
  useEffect(() => {
    if (!revealRow.current || selectedId === null) return
    revealRow.current = false
    listRef.current?.querySelector(`[data-ob-id="${selectedId}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [rows, selectedId])

  // Below lg the finding sits under the queue, so picking a row scrolls it into view.
  const pick = (e: React.MouseEvent<HTMLButtonElement>, id: number) => {
    e.currentTarget.focus() // Safari does not focus buttons on click, and the shortcuts need focus here
    setSelectedId(id)
    if (window.matchMedia('(max-width: 1023.98px)').matches) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      findingRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' })
      // Follow the scroll with focus, so Tab continues inside the finding instead of jumping back to the queue.
      findingRef.current?.focus({ preventScroll: true })
    }
  }
  const selKey = sel ? `${sel.id}:${sel.status}` : ''
  // The page image needs the bearer token, which an <img src> cannot send, so it is fetched as a blob.
  const { url: imgUrl, status: img } = useAuthedImage(sel ? `/obligations/${sel.id}/page-image${fullScreen ? '?dpi=150' : ''}` : null)

  // Full-screen modal popup key handling (Esc to close) and body scroll lock
  useEffect(() => {
    if (!fullScreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setFullScreen(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = prevOverflow
    }
  }, [fullScreen])

  useEffect(() => {
    setMode('view')
    setReason('')
    if (!sel) { setHistory([]); return }
    setDraft({ summary: sel.summary, action: sel.action, responsible_function: sel.responsible_function, deadline: sel.deadline ?? '' })
    if (sel.mapping) setMap({ control: sel.mapping.control ? String(sel.mapping.control.id) : NO_CONTROL, coverage: sel.mapping.coverage, severity: sel.mapping.severity })
    api<AuditRow[]>(`/audit?entity=obligation&entity_id=${sel.id}`).then(setHistory).catch(() => setHistory([]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selKey])

  // Opening Edit always starts the mapping draft from what is on screen now, even if the row's mapping
  // appeared or changed without its id/status changing (an analysis run, an earlier override).
  useEffect(() => {
    if (mode === 'edit' && sel?.mapping) setMap({ control: sel.mapping.control ? String(sel.mapping.control.id) : NO_CONTROL, coverage: sel.mapping.coverage, severity: sel.mapping.severity })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  // Keep keyboard focus on the queue row that is selected, so shortcuts keep working as rows change.
  // The target row is already in the DOM (only the selection or a sibling changes), so focus it now.
  const focusRow = (id: number | null | undefined) => {
    if (id == null) return
    listRef.current?.querySelector<HTMLButtonElement>(`[data-ob-id="${id}"]`)?.focus()
  }

  const move = useCallback((d: number, keepFocus: boolean) => {
    const i = rows.findIndex((r) => r.id === selectedId)
    const next = rows[Math.min(Math.max(i + d, 0), rows.length - 1)]
    if (!next) return
    setSelectedId(next.id)
    if (keepFocus) focusRow(next.id)
  }, [rows, selectedId])

  const decide = useCallback(async (decision: 'approve' | 'edit' | 'reject') => {
    if (!sel || busy) return
    const hadQueueFocus = !!listRef.current?.contains(document.activeElement)
    setBusy(true)
    const body: Record<string, string> = { decision }
    const payload: Record<string, string | number | null> = body
    if (decision === 'edit') {
      Object.assign(body, draft)
      // Send only the mapping fields the officer actually changed; an explicit null clears the control.
      const m = sel.mapping
      if (m) {
        if (map.control !== (m.control ? String(m.control.id) : NO_CONTROL)) payload.control_id = map.control === NO_CONTROL ? null : Number(map.control)
        if (map.coverage !== m.coverage) payload.coverage = map.coverage
        if (map.severity !== m.severity) payload.severity = map.severity
      }
    }
    if (decision === 'reject' && reason.trim()) body.reason = reason.trim()
    try {
      const updated = await api<Ob>(`/obligations/${sel.id}`, { method: 'PATCH', body: JSON.stringify(payload) })
      const idx = rows.findIndex((r) => r.id === sel.id)
      const stays = filters.status === 'all' || filters.status === updated.status
      const next = stays ? rows.map((r) => (r.id === updated.id ? updated : r)) : rows.filter((r) => r.id !== updated.id)
      setRows(next)
      if (!stays) {
        const nextId = next[Math.min(idx, next.length - 1)]?.id ?? null
        setSelectedId(nextId)
        if (hadQueueFocus) focusRow(nextId)
      }
      toast(`Finding ${updated.status}. Written to the audit log.`, 'ok')
    } catch (e) {
      toast(errText(e), 'danger')
    } finally {
      setBusy(false)
    }
  }, [sel, busy, draft, map, reason, rows, filters.status])

  // Bulk approval of routine findings: the server decides who is eligible; we preview, then confirm the count we saw.
  const bulkQuery = { circular_id: filters.circular !== 'all' ? Number(filters.circular) : null }
  const previewBulk = async () => {
    setBusy(true)
    try {
      const p = await api<BulkPreview>('/obligations/bulk-review', { method: 'POST', body: JSON.stringify(bulkQuery) })
      if (p.eligible === 0) toast('No routine findings are waiting in this view.', 'info')
      else setBulk(p)
    } catch (e) { toast(errText(e), 'danger') } finally { setBusy(false) }
  }
  const confirmBulk = async () => {
    if (!bulk) return
    setBusy(true)
    try {
      const r = await api<{ approved: number }>('/obligations/bulk-review', {
        method: 'POST', body: JSON.stringify({ ...bulkQuery, confirm: true, expected_count: bulk.eligible }) })
      setBulk(null)
      await load()
      toast(`${r.approved} routine finding${r.approved === 1 ? '' : 's'} approved. One audit entry each.`, 'ok')
    } catch (e) {
      setBulk(null) // most likely the set changed since the preview: make the officer look again
      toast(errText(e), 'danger')
    } finally { setBusy(false) }
  }
  useEffect(() => { setBulk(null) }, [filters])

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

  /*
    Shortcuts are scoped, not global (WCAG 2.1.4): they fire only while focus is inside the queue or the
    finding panel, never in a text field or the source page. Arrow keys move through findings only while
    focus is in the queue list; everywhere else they scroll as usual.
  */
  const onWorkspaceKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
    // Escape leaves edit or reject without saving, from anywhere including the text fields, and puts focus back on the row.
    if (e.key === 'Escape' && mode !== 'view') {
      e.preventDefault()
      setMode('view')
      focusRow(selectedId)
      return
    }
    if (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return
    if (t.closest('[data-no-shortcuts]')) return
    const inQueue = !!listRef.current?.contains(t)
    const k = e.key.toLowerCase()
    if (inQueue && (k === 'arrowdown' || k === 'arrowup')) { e.preventDefault(); move(k === 'arrowdown' ? 1 : -1, true); return }
    if (k === 'j' || k === 'k') { e.preventDefault(); move(k === 'j' ? 1 : -1, inQueue); return }
    if (!isOfficer || !sel) return
    if (k === 'a') { e.preventDefault(); void decide('approve') }
    else if (k === 'e') { e.preventDefault(); setMode('edit') }
    else if (k === 'r') { e.preventDefault(); setMode('reject') } // else the "r" is typed into the reason box
  }

  const setFilter = (k: keyof typeof filters) => (v: string) => setFilters({ ...filters, [k]: v })
  const selQuote = sel ? quoteEvidence(sel.confidence_breakdown.quote_match) : null
  const conf = sel ? confidenceTone(sel.confidence) : null

  // A new account has no circulars: ask for one, run the pipeline, then show the findings.
  if (!circsKnown) return <div className="space-y-4" aria-busy="true"><span className="sr-only">Loading</span><Skeleton className="h-8 w-64" /><Skeleton className="h-64 rounded-rl-panel" /></div>
  if (noCircs) return <UploadFlow onDone={() => { setLoadState('loading'); void loadCircs(); void load() }} />

  return (
    // Key events bubble here from the queue and finding panels; this div is not itself focusable.
    // Layout: stacked below lg; queue + finding with the source page underneath from lg; three panes from xl.
    <div onKeyDown={onWorkspaceKey} className={cx('grid grid-cols-[minmax(0,1fr)] gap-4',
      'lg:grid-cols-[minmax(240px,280px)_minmax(0,1fr)] lg:grid-rows-[calc(100dvh-6.5rem)_auto]',
      'xl:h-[calc(100dvh-6.5rem)] xl:grid-cols-[minmax(260px,300px)_minmax(0,1fr)_minmax(0,1fr)] xl:grid-rows-[minmax(0,1fr)]')}>
      {/* ---------------- Queue ---------------- */}
      <Panel className="flex min-h-0 flex-col" aria-label="Review queue">
        <div className="space-y-3 border-b border-rl-hairline p-4">
          <div className="flex items-center justify-between">
            <h1 className="text-lg font-semibold">Review queue</h1>
            <Badge tone="neutral"><span className="tabular-nums">{rows.length}</span> shown</Badge>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Select size="sm" ariaLabel="Status" className="col-span-2" value={filters.status} onChange={setFilter('status')} options={[
              { value: 'pending', label: 'Status: Pending' }, { value: 'approved', label: 'Status: Approved' },
              { value: 'edited', label: 'Status: Edited' }, { value: 'rejected', label: 'Status: Rejected' }, { value: 'all', label: 'Status: All' }]} />
            <Select size="sm" ariaLabel="Sort order" value={filters.sort} onChange={setFilter('sort')} options={[
              { value: 'confidence', label: 'Confidence' }, { value: 'priority', label: 'Priority' }]} />
            <Select size="sm" ariaLabel="Circular" value={filters.circular} onChange={setFilter('circular')} options={[
              { value: 'all', label: 'All circulars' }, ...circs.map((c) => ({ value: String(c.id), label: `${c.regulator}: ${c.title.slice(0, 22)}` }))]} />
            <Select size="sm" ariaLabel="Coverage" value={filters.coverage} onChange={setFilter('coverage')} options={[
              { value: 'all', label: 'Any coverage' }, { value: 'gap', label: 'Gap' }, { value: 'partial', label: 'Partial' }, { value: 'covered', label: 'Covered' }]} />
            <Select size="sm" ariaLabel="Severity" className="col-span-2" value={filters.severity} onChange={setFilter('severity')} options={[
              { value: 'all', label: 'Any severity' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]} />
          </div>
          {isOfficer && filters.status === 'pending' && (bulk ? (
            <Callout tone="info" title={`Approve ${bulk.eligible} routine finding${bulk.eligible === 1 ? '' : 's'}?`}>
              <p className="text-xs">Covered, quote verbatim in the PDF, confidence at least <span className="tabular-nums">{bulk.threshold.toFixed(2)}</span>. Each gets its own audit entry.</p>
              <ul className="mt-1.5 space-y-0.5 text-xs text-rl-muted">
                {bulk.sample.map((s) => <li key={s.id} className="truncate"><span className="tabular-nums">{s.confidence.toFixed(2)}</span> · {s.clause_id}: {s.summary}</li>)}
                {bulk.eligible > bulk.sample.length && <li>and <span className="tabular-nums">{bulk.eligible - bulk.sample.length}</span> more</li>}
              </ul>
              <div className="mt-2 flex gap-2">
                <Button size="sm" variant="primary" icon="check" loading={busy} onClick={() => void confirmBulk()}>Approve {bulk.eligible}</Button>
                <Button size="sm" onClick={() => setBulk(null)}>Cancel</Button>
              </div>
            </Callout>
          ) : (
            <Button size="sm" variant="secondary" className="w-full" disabled={busy} onClick={() => void previewBulk()}
              title="Preview Covered findings with a verbatim quote and high confidence, then approve them together">Review routine findings</Button>
          ))}
        </div>

        <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto max-lg:h-72 max-lg:flex-none" aria-label="Findings">
          {loadState === 'loading' && Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="space-y-2 border-b border-rl-hairline px-3 py-3"><Skeleton className="h-3 w-24" /><Skeleton className="h-4 w-full" /><Skeleton className="h-3 w-2/3" /></li>
          ))}
          {loadState === 'error' && (
            <li className="p-3"><Callout tone="danger" title="Could not load findings" action={<Button size="sm" onClick={() => { setLoadState('loading'); void load() }}>Retry</Button>}>{loadError}</Callout></li>
          )}
          {loadState === 'ready' && rows.map((r) => (
            <li key={r.id}>
              <button type="button" data-ob-id={r.id} onClick={(e) => pick(e, r.id)} aria-current={r.id === selectedId ? 'true' : undefined}
                className={cx('block w-full border-b border-rl-hairline border-l-[3px] px-4 py-3 text-left transition-colors duration-150',
                  r.mapping ? SEVERITY_STRIPE[r.mapping.severity] : 'border-l-rl-divider',
                  r.id === selectedId ? 'bg-rl-accent-wash' : 'hover:bg-rl-canvas')}>
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  {r.mapping && <CoverageBadge level={r.mapping.coverage} />}
                  {r.mapping && <SeverityBadge level={r.mapping.severity} />}
                  {r.status !== 'pending' && <StatusBadge status={r.status} />}
                  {r.is_synthetic && <Badge tone="brand">Demo</Badge>}
                  {r.needs_careful_review && <Badge tone="danger">Review carefully</Badge>}
                </div>
                <p className="line-clamp-2 text-[13px] font-medium leading-snug">{r.summary}</p>
                <div className="mt-2 flex items-center gap-2 text-xs text-rl-muted">
                  <span className={cx('inline-flex items-center gap-1 font-medium tabular-nums', r.confidence < 0.6 ? 'text-rl-gap' : 'text-rl-muted')}>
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

        {/* Shortcut legend lives under the list, so the filters and the queue get the room. */}
        <p className="grid grid-cols-2 gap-x-3 gap-y-2 border-t border-rl-hairline px-4 py-3 text-xs text-rl-muted max-lg:hidden">
          <span className="inline-flex items-center gap-1.5"><span className="inline-flex gap-1"><KbdLight>J</KbdLight><KbdLight>K</KbdLight></span> move</span>
          <span className="inline-flex items-center gap-1.5"><KbdLight>A</KbdLight> approve</span>
          <span className="inline-flex items-center gap-1.5"><KbdLight>E</KbdLight> edit</span>
          <span className="inline-flex items-center gap-1.5"><KbdLight>R</KbdLight> reject</span>
        </p>

        {isOfficer && (
          <details className="border-t border-rl-hairline px-4 py-2.5">
            <summary className="cursor-pointer select-none text-xs font-medium text-rl-muted hover:text-rl-ink">Demo tools</summary>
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
      <Panel ref={findingRef} tabIndex={-1} className="flex min-h-0 flex-col" aria-label="Finding">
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
                <nav aria-label="Clause" className="flex flex-wrap items-center gap-1 text-xs text-rl-muted">
                  <span className="font-medium text-rl-ink">{sel.circular?.regulator}</span>
                  {sel.clause_id.split(' > ').map((part, i, all) => (
                    <Fragment key={i}>
                      <Icon name="chevron" className="h-3 w-3 text-rl-muted" />
                      {/* No-break spaces tie the page reference to the last crumb's final word, so it never wraps alone. */}
                      {i === all.length - 1
                        ? <span>{part}<span className="text-rl-muted">{` · page ${sel.page}`}</span></span>
                        : <span>{part}</span>}
                    </Fragment>
                  ))}
                </nav>

                {sel.is_synthetic && (
                  <Callout tone="info" title="Demo tripwire">This clause was fabricated to test the checker. It is not in the circular and is excluded from analysis, summaries and exports.</Callout>
                )}

                {mode === 'edit' ? (
                  <div className="space-y-3 rounded-rl-panel border border-rl-ink/30 bg-rl-neutral-wash/50 p-3">
                    {EDIT_FIELDS.map((f, i) => (
                      <div key={f.key} className="grid gap-1">
                        <label htmlFor={`edit-${f.key}`} className="text-xs font-medium text-rl-muted">{f.label}</label>
                        <textarea id={`edit-${f.key}`} rows={f.rows} autoFocus={i === 0} className={cx(controlCls, 'h-auto py-1.5')} value={draft[f.key]}
                          onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} />
                        {'hint' in f && <p className="text-xs text-rl-muted">{f.hint}</p>}
                      </div>
                    ))}
                    {sel.mapping && (
                      <fieldset className="grid gap-2 border-t border-rl-hairline pt-3">
                        <legend className="mb-1 text-xs font-medium text-rl-muted">Control mapping (overrides the AI)</legend>
                        <Select ariaLabel="Matched control" value={map.control} onChange={(v) => setMap({ ...map, control: v, ...(v === NO_CONTROL ? { coverage: 'gap' } : {}) })} options={[
                          { value: NO_CONTROL, label: 'No matching control' },
                          ...controls.map((c) => ({ value: String(c.id), label: `${c.name} · ${c.owner}` }))]} />
                        <div className="grid grid-cols-2 gap-2">
                          <Select ariaLabel="Coverage" value={map.coverage} onChange={(v) => setMap({ ...map, coverage: v })} options={[
                            { value: 'covered', label: 'Covered' }, { value: 'partial', label: 'Partial' }, { value: 'gap', label: 'Gap' }]} />
                          <Select ariaLabel="Severity" value={map.severity} onChange={(v) => setMap({ ...map, severity: v })} options={[
                            { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]} />
                        </div>
                        {map.coverage !== 'gap' && map.control === NO_CONTROL && (
                          <p className="text-xs text-rl-gap">{map.coverage === 'covered' ? 'Covered' : 'Partial'} needs a matched control. Pick one, or set coverage to Gap.</p>
                        )}
                        <p className="text-xs text-rl-muted">Confidence stays as the AI scored it. The change is flagged as an officer override and written to the audit log.</p>
                      </fieldset>
                    )}
                  </div>
                ) : (
                  <>
                    <h2 className="text-xl font-semibold leading-snug tracking-tight">{sel.summary}</h2>
                    <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-2.5 pt-1 text-sm leading-relaxed">
                      <dt className="text-rl-muted">Action</dt><dd>{sel.action}</dd>
                      <dt className="text-rl-muted">Responsible</dt><dd>{sel.responsible_function}</dd>
                      <dt className="text-rl-muted">Deadline</dt>
                      <dd>{sel.deadline ?? <span className="text-rl-muted">None stated</span>}{sel.priority?.days_to_deadline != null && <span className="text-rl-muted"> ({sel.priority.days_to_deadline} days)</span>}</dd>
                    </dl>
                  </>
                )}
              </div>

              <section aria-labelledby="ev">
                <SectionLabel id="ev">Evidence from the circular</SectionLabel>
                <figure>
                  <blockquote className="rounded-r-rl-tag border-l-[3px] border-rl-partial bg-rl-partial-wash/70 px-3.5 py-2.5 text-[15px] leading-relaxed">
                    “{sel.source_quote}”
                  </blockquote>
                  {selQuote && (
                    <figcaption className="mt-2 flex flex-wrap items-center gap-2 text-xs text-rl-muted">
                      <Badge tone={selQuote.tone} dot>{selQuote.label}</Badge><span>checked against page {sel.page}</span>
                    </figcaption>
                  )}
                </figure>
              </section>

              <section aria-labelledby="cf" className="border-t border-rl-hairline pt-4">
                <div className="mb-2 flex items-center justify-between">
                  <SectionLabel id="cf">Why this confidence?</SectionLabel>
                  {conf && <Badge tone={conf.tone}>{sel.confidence.toFixed(2)} · {conf.label}</Badge>}
                </div>
                <div className="space-y-3">
                  <ConfidenceMeter value={sel.confidence_breakdown.llm} label="AI certainty" weight="40%" />
                  <ConfidenceMeter value={sel.confidence_breakdown.quote_match} label="Quote found in PDF" weight="40%" />
                  <ConfidenceMeter value={sel.confidence_breakdown.map_similarity} label="Control match" weight="20%" />
                </div>
              </section>

              {sel.mapping && (
                <section aria-labelledby="ga" className="border-t border-rl-hairline pt-4">
                  <SectionLabel id="ga">Gap analysis</SectionLabel>
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    <CoverageBadge level={sel.mapping.coverage} />
                    <SeverityBadge level={sel.mapping.severity} suffix=" severity" />
                    {sel.mapping.overridden && <Badge tone="info">Officer override</Badge>}
                    {sel.priority && <Badge tone={sel.priority.band === 'critical' || sel.priority.band === 'high' ? 'danger' : sel.priority.band === 'medium' ? 'warn' : 'neutral'}>Priority {sel.priority.score}</Badge>}
                  </div>
                  <p className="text-sm">
                    {sel.mapping.control
                      ? <>Matched control <b className="font-semibold">{sel.mapping.control.name}</b> <span className="text-rl-muted">(owner {sel.mapping.control.owner}{sel.mapping.policy ? ` · ${sel.mapping.policy.section}` : ''} · similarity {sel.mapping.similarity.toFixed(2)})</span></>
                      : <span className="text-rl-muted">No existing control matches this obligation.</span>}
                  </p>
                  <p className="mt-1.5 text-sm text-rl-ink/80">{sel.mapping.reason}</p>
                </section>
              )}

              {sel.drafted_action && (
                <section aria-labelledby="da" className="border-t border-rl-hairline pt-4">
                  <SectionLabel id="da">Drafted action</SectionLabel>
                  {sel.drafted_action.state === 'needs_rereview' && (
                    <div className="mb-2"><Callout tone="warn" title="Needs re-review">The clause this task rests on was changed or withdrawn in an amendment.</Callout></div>
                  )}
                  <p className="text-sm font-semibold">{sel.drafted_action.title}</p>
                  <p className="mb-2 text-xs text-rl-muted">Owner {sel.drafted_action.owner}{sel.drafted_action.due_date ? ` · due ${sel.drafted_action.due_date}` : ''}</p>
                  <pre className="whitespace-pre-wrap rounded-rl-panel border border-rl-hairline bg-rl-canvas p-3 font-mono text-xs leading-relaxed">{sel.drafted_action.draft_update}</pre>
                </section>
              )}

              <section aria-labelledby="hi" className="border-t border-rl-hairline pt-4">
                <SectionLabel id="hi">Decision history</SectionLabel>
                {history.length ? (
                  <ol className="space-y-1 text-xs text-rl-muted">
                    {history.map((h) => (
                      <li key={h.id} className="flex items-center gap-2">
                        <span className="tabular-nums">{new Date(h.timestamp + 'Z').toLocaleString()}</span>
                        <Badge tone="neutral">{h.action.replace(/_/g, ' ')}</Badge><span>by {h.actor.replace(/_/g, ' ')}</span>
                      </li>
                    ))}
                  </ol>
                ) : <p className="text-xs text-rl-muted">No decisions recorded yet.</p>}
              </section>
            </div>

            <div className="border-t border-rl-hairline bg-rl-canvas/60 p-3">
              {!isOfficer ? (
                <Callout tone="neutral" title="Read-only for this role">Only a Compliance Officer can approve, edit or reject. Sign out and sign in with an officer account.</Callout>
              ) : mode === 'edit' ? (
                <div className="flex gap-2">
                  <Button variant="primary" size="lg" icon="check" loading={busy}
                    disabled={!!sel.mapping && map.coverage !== 'gap' && map.control === NO_CONTROL} onClick={() => void decide('edit')}>Save edit</Button>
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
                <div className="grid grid-cols-3 gap-2">{/* Three equal buttons on one row at any width; the shortcut legend sits under the queue. */}
                  <Button variant="primary" size="lg" icon="check" className="w-full px-2" loading={busy} title="Approve (A)" aria-keyshortcuts="A" onClick={() => void decide('approve')}>Approve</Button>
                  <Button variant="secondary" size="lg" icon="pencil" className="w-full px-2" title="Edit (E)" aria-keyshortcuts="E" onClick={() => setMode('edit')}>Edit</Button>
                  <Button variant="danger-outline" size="lg" icon="x" className="w-full px-2" title="Reject (R)" aria-keyshortcuts="R" onClick={() => setMode('reject')}>Reject</Button>
                </div>
              )}
            </div>
          </>
        )}
      </Panel>

      {/* ---------------- Source page ---------------- */}
      <Panel className="flex min-h-0 flex-col lg:col-span-2 xl:col-span-1" aria-label="Source page" data-no-shortcuts="">
        <div className="flex items-center gap-2.5 border-b border-rl-hairline px-4 py-3">
          <Icon name="file" className="h-4 w-4 text-rl-muted" />
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold" title={sel?.circular?.title}>{sel?.circular?.title ?? 'Source document'}</h2>
          {sel && <Badge tone="neutral">Page {sel.page}</Badge>}
          {sel && img !== 'error' && (
            <div className="flex items-center gap-0.5">
              <button type="button" onClick={() => setFullScreen(true)}
                aria-label="Open full screen view"
                title="Full screen view"
                className={cx(buttonCls('ghost', 'sm'), 'px-2')}>
                <Icon name="expand" className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => openFile(`/obligations/${sel.id}/page-image?dpi=150`).catch(() => toast('Could not open the page image.', 'danger'))}
                className={cx(buttonCls('ghost', 'sm'), 'px-2')} title="Open this page in a new tab" aria-label={`Open page ${sel.page} full size in a new tab`}>
                <Icon name="link" className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
        {sel && sel.confidence_breakdown.quote_match === 0 && (
          <div className="border-b border-rl-hairline p-3"><Callout tone="danger" role="alert" title="Quote not found">The quoted text does not appear anywhere in this document. Do not rely on this finding.</Callout></div>
        )}
        {sel && sel.confidence_breakdown.quote_match > 0 && sel.confidence_breakdown.quote_match < 0.5 && (
          <div className="border-b border-rl-hairline p-3"><Callout tone="warn" role="alert" title="Near match only">Check the wording against the highlighted text on the page.</Callout></div>
        )}
        <div className="min-h-0 flex-1 overflow-auto bg-rl-neutral-wash p-3 max-xl:max-h-[44rem]">
          {sel && img === 'loading' && <Skeleton className="mx-auto h-[28rem] w-full max-w-[760px] bg-rl-surface" />}
          {sel && imgUrl && (
            <img key={selKey} src={imgUrl} alt={`Page ${sel.page} of the source circular, with the quoted clause highlighted`}
              className="mx-auto rounded-rl-tag bg-rl-surface w-full max-w-[760px]" />
          )}
          {sel && img === 'error' && (
            <EmptyState icon="file" title="Source page unavailable">The original PDF is missing or unreadable, so the clause cannot be shown in place.</EmptyState>
          )}
          {!sel && <EmptyState icon="file" title="No finding selected">The source page appears here with the clause highlighted.</EmptyState>}
        </div>
      </Panel>

      {/* Full-screen PDF viewer modal popup */}
      {fullScreen && sel && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Source document page full screen viewer"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-3 sm:p-6 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setFullScreen(false)
          }}
        >
          <div className="flex h-full max-h-[96vh] w-full max-w-6xl flex-col rounded-rl-panel border border-rl-hairline bg-rl-surface shadow-rl-overlay overflow-hidden">
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 border-b border-rl-hairline px-4 py-3 bg-rl-surface shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon name="file" className="h-4 w-4 text-rl-muted shrink-0" />
                <h2 className="min-w-0 truncate text-sm font-semibold text-rl-ink" title={sel.circular?.title}>
                  {sel.circular?.title ?? 'Source document'}
                </h2>
                <Badge tone="neutral">Page {sel.page}</Badge>
                {sel.clause_id && <Badge tone="neutral">Clause {sel.clause_id}</Badge>}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setModalZoom((z) => !z)}
                  aria-label={modalZoom ? 'Fit page to view' : 'Zoom to actual size'}
                  title={modalZoom ? 'Fit page to view' : 'Zoom to actual size'}
                  className={cx(buttonCls('ghost', 'sm'), 'px-2.5 text-xs text-rl-muted hover:text-rl-ink', modalZoom && 'bg-rl-neutral-wash text-rl-ink')}
                >
                  <Icon name="expand" className="h-4 w-4" />
                  <span className="hidden sm:inline">{modalZoom ? 'Fit' : '100%'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => openFile(`/obligations/${sel.id}/page-image?dpi=150`).catch(() => toast('Could not open the page image.', 'danger'))}
                  className={cx(buttonCls('ghost', 'sm'), 'px-2 text-rl-muted hover:text-rl-ink')}
                  title="Open this page in a new tab"
                  aria-label={`Open page ${sel.page} full size in a new tab`}
                >
                  <Icon name="link" className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setFullScreen(false)}
                  className={cx(buttonCls('secondary', 'sm'), 'px-2.5 text-xs gap-1.5')}
                  aria-label="Close modal popup"
                  title="Close (Esc)"
                >
                  <Icon name="x" className="h-4 w-4" />
                  <span>Close</span>
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="min-h-0 flex-1 overflow-auto bg-rl-neutral-wash p-4 text-center">
              {img === 'loading' && (
                <Skeleton className="mx-auto h-[70vh] w-full max-w-[850px] bg-rl-surface" />
              )}
              {imgUrl && (
                <img
                  src={imgUrl}
                  alt={`Page ${sel.page} of the source circular, with the quoted clause highlighted`}
                  className={cx(
                    'mx-auto rounded-rl-tag bg-rl-surface shadow-sm transition-all',
                    modalZoom ? 'w-auto max-w-none' : 'max-h-[84vh] w-auto max-w-full object-contain'
                  )}
                />
              )}
              {img === 'error' && (
                <EmptyState icon="file" title="Source page unavailable">
                  The original PDF is missing or unreadable, so the clause cannot be shown in place.
                </EmptyState>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}
