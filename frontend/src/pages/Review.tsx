import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, getRole } from '../api'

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

const chip: Record<string, string> = {
  gap: 'bg-red-100 text-red-800', partial: 'bg-amber-100 text-amber-800', covered: 'bg-green-100 text-green-800',
  high: 'bg-red-100 text-red-800', medium: 'bg-amber-100 text-amber-800', low: 'bg-slate-100 text-slate-700',
  pending: 'bg-slate-100 text-slate-700', approved: 'bg-green-100 text-green-800',
  edited: 'bg-blue-100 text-blue-800', rejected: 'bg-slate-200 text-slate-500 line-through',
}

const confColor = (c: number) => (c < 0.6 ? 'bg-red-500' : c < 0.8 ? 'bg-amber-500' : 'bg-green-500')
const Chip = ({ k, children }: { k: string; children: React.ReactNode }) => (
  <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${chip[k] ?? 'bg-slate-100'}`}>{children}</span>
)

function Bar({ label, value, weight }: { label: string; value: number; weight: string }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="w-36 text-slate-600">{label} <span className="text-slate-400">({weight})</span></span>
      <div className="h-2 flex-1 rounded bg-slate-200">
        <div className={`h-2 rounded ${confColor(value)}`} style={{ width: `${Math.round(value * 100)}%` }} />
      </div>
      <span className="w-10 text-right tabular-nums">{value.toFixed(2)}</span>
    </div>
  )
}

const EDIT_FIELDS = ['summary', 'action', 'responsible_function', 'deadline'] as const

export default function Review() {
  const [rows, setRows] = useState<Ob[]>([])
  const [circs, setCircs] = useState<Circ[]>([])
  const [filters, setFilters] = useState({ status: 'pending', circular: 'all', coverage: 'all', severity: 'all', sort: 'confidence' })
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [history, setHistory] = useState<AuditRow[]>([])
  const [mode, setMode] = useState<'view' | 'edit' | 'reject'>('view')
  const [draft, setDraft] = useState({ summary: '', action: '', responsible_function: '', deadline: '' })
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [imgFailed, setImgFailed] = useState(false)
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
      setSelectedId((cur) => (cur !== null && data.some((r) => r.id === cur) ? cur : data[0]?.id ?? null))
    } catch (e) {
      setMsg({ ok: false, text: String(e) })
    }
  }, [filters])

  useEffect(() => { void load() }, [load])
  useEffect(() => { api<Circ[]>('/circulars').then(setCircs).catch(() => undefined) }, [])

  const sel = useMemo(() => rows.find((r) => r.id === selectedId) ?? null, [rows, selectedId])
  const selKey = sel ? `${sel.id}:${sel.status}` : ''

  useEffect(() => {
    setMode('view')
    setReason('')
    setImgFailed(false)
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
    setMsg(null)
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
      setMsg({ ok: true, text: `#${updated.id} ${updated.status}. Written to the audit log.` })
    } catch (e) {
      setMsg({ ok: false, text: String(e).replace(/^Error: /, '') })
    } finally {
      setBusy(false)
    }
  }, [sel, busy, draft, reason, rows, filters.status])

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

  const tripwire = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await api<{ id: number; clause_id: string; llm_confidence: number; quote_match: number; confidence: number; caught: boolean }>('/debug/tripwire', { method: 'POST' })
      setFilters((f) => ({ ...f, status: 'pending', sort: 'confidence' }))
      await load()
      setSelectedId(r.id)
      setMsg({
        ok: r.caught,
        text: `Tripwire: fabricated clause ${r.clause_id}. The AI was ${Math.round(r.llm_confidence * 100)}% sure, but the quote was ${r.quote_match === 0 ? 'not found in the document' : 'only a weak match'}. Confidence ${r.confidence.toFixed(2)}: ${r.caught ? 'caught and flagged.' : 'NOT caught.'}`,
      })
    } catch (e) {
      setMsg({ ok: false, text: String(e).replace(/^Error: /, '') })
    } finally { setBusy(false) }
  }

  const clearTripwire = async () => {
    setBusy(true)
    try {
      const r = await api<{ removed: number }>('/debug/tripwire', { method: 'DELETE' })
      await load()
      setMsg({ ok: true, text: `Removed ${r.removed} demo finding${r.removed === 1 ? '' : 's'}. Real findings were not touched.` })
    } catch (e) {
      setMsg({ ok: false, text: String(e).replace(/^Error: /, '') })
    } finally { setBusy(false) }
  }

  const select = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLSelectElement>) =>
    setFilters({ ...filters, [k]: e.target.value })
  const sCls = 'rounded border bg-white px-1.5 py-1 text-xs'

  return (
    <div className="grid h-[calc(100vh-110px)] grid-cols-[330px_minmax(0,1fr)_minmax(0,1fr)] gap-4">
      {/* Queue */}
      <section className="flex min-h-0 flex-col rounded border bg-white">
        <div className="space-y-2 border-b p-3">
          <div className="flex items-center justify-between">
            <h1 className="font-semibold">Review queue</h1>
            <span className="text-xs text-slate-500">{rows.length} shown</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <select aria-label="Status" className={sCls} value={filters.status} onChange={select('status')}>
              <option value="pending">Pending</option><option value="approved">Approved</option>
              <option value="edited">Edited</option><option value="rejected">Rejected</option>
              <option value="all">All statuses</option>
            </select>
            <select aria-label="Sort" className={sCls} value={filters.sort} onChange={select('sort')}>
              <option value="confidence">Lowest confidence first</option>
              <option value="priority">Highest priority first</option>
            </select>
            <select aria-label="Circular" className={sCls} value={filters.circular} onChange={select('circular')}>
              <option value="all">All circulars</option>
              {circs.map((c) => <option key={c.id} value={c.id}>{c.regulator}: {c.title.slice(0, 22)}</option>)}
            </select>
            <select aria-label="Coverage" className={sCls} value={filters.coverage} onChange={select('coverage')}>
              <option value="all">Any coverage</option><option value="gap">Gap</option>
              <option value="partial">Partial</option><option value="covered">Covered</option>
            </select>
            <select aria-label="Severity" className={`${sCls} col-span-2`} value={filters.severity} onChange={select('severity')}>
              <option value="all">Any severity</option><option value="high">High</option>
              <option value="medium">Medium</option><option value="low">Low</option>
            </select>
          </div>
          <p className="text-[11px] text-slate-400">Keys: J/K move · A approve · E edit · R reject</p>
          {isOfficer && (
            <div className="flex gap-1.5 border-t pt-2">
              <button disabled={busy} onClick={() => void tripwire()} className="rounded border border-red-300 px-2 py-1 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50"
                title="Inject a fabricated clause and watch the checker catch it">Demo: inject fake clause</button>
              <button disabled={busy} onClick={() => void clearTripwire()} className="rounded border px-2 py-1 text-xs text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                title="Remove every demo finding. Real findings are never touched.">Clear demo findings</button>
            </div>
          )}
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto">
          {rows.map((r) => (
            <li key={r.id}>
              <button onClick={() => setSelectedId(r.id)}
                className={`block w-full border-b px-3 py-2 text-left hover:bg-slate-50 ${r.id === selectedId ? 'bg-indigo-50' : ''}`}>
                <div className="mb-1 flex flex-wrap items-center gap-1">
                  <span className={`inline-block h-2 w-2 rounded-full ${confColor(r.confidence)}`} />
                  <span className="text-xs tabular-nums text-slate-500">{r.confidence.toFixed(2)}</span>
                  {r.mapping && <Chip k={r.mapping.coverage}>{r.mapping.coverage}</Chip>}
                  {r.mapping && <Chip k={r.mapping.severity}>{r.mapping.severity}</Chip>}
                  {r.status !== 'pending' && <Chip k={r.status}>{r.status}</Chip>}
                  {r.is_synthetic && <span className="rounded bg-purple-100 px-1.5 py-0.5 text-[10px] font-semibold text-purple-800">DEMO</span>}
                  {r.needs_careful_review && (
                    <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-semibold text-white">REVIEW CAREFULLY</span>
                  )}
                </div>
                <p className="line-clamp-2 text-sm">{r.summary}</p>
                <p className="mt-0.5 truncate text-[11px] text-slate-400">{r.circular?.regulator} · {r.clause_id} · p.{r.page}</p>
              </button>
            </li>
          ))}
          {!rows.length && <li className="p-4 text-sm text-slate-500">Nothing in this view. Change the filters.</li>}
        </ul>
      </section>

      {/* Finding */}
      <section className="flex min-h-0 flex-col rounded border bg-white">
        {!sel ? <p className="p-6 text-slate-500">Select a finding from the queue.</p> : (
          <>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Chip k={sel.status}>{sel.status}</Chip>
                {sel.ai_generated_pending_review && (
                  <span className="rounded border border-amber-400 bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800">AI-generated, pending review</span>
                )}
                {sel.needs_careful_review && (
                  <span className="rounded bg-red-600 px-1.5 py-0.5 text-xs font-semibold text-white">Needs careful review</span>
                )}
                <span className="text-xs text-slate-500">{sel.circular?.regulator} · {sel.clause_id} · page {sel.page}</span>
              </div>
              {sel.is_synthetic && (
                <p className="rounded border border-purple-300 bg-purple-50 p-2 text-xs text-purple-900">
                  Demo tripwire: this clause was fabricated to test the checker. It is not in the circular and is excluded from analysis, summaries and exports.
                </p>
              )}

              {mode === 'edit' ? (
                <div className="space-y-2 rounded border border-blue-300 bg-blue-50 p-3 text-sm">
                  {EDIT_FIELDS.map((f) => (
                    <label key={f} className="block">
                      <span className="text-xs font-medium capitalize text-slate-600">
                        {f.replace('_', ' ')}{f === 'deadline' ? ' (ISO date, phrase, or empty)' : ''}
                      </span>
                      <textarea rows={f === 'summary' || f === 'action' ? 2 : 1} className="mt-0.5 w-full rounded border bg-white p-1.5"
                        value={draft[f]} onChange={(e) => setDraft({ ...draft, [f]: e.target.value })} />
                    </label>
                  ))}
                </div>
              ) : (
                <div>
                  <h2 className="text-lg font-semibold leading-snug">{sel.summary}</h2>
                  <dl className="mt-2 grid grid-cols-[110px_1fr] gap-y-1 text-sm">
                    <dt className="text-slate-500">Action</dt><dd>{sel.action}</dd>
                    <dt className="text-slate-500">Responsible</dt><dd>{sel.responsible_function}</dd>
                    <dt className="text-slate-500">Deadline</dt>
                    <dd>{sel.deadline ?? 'None stated'}{sel.priority?.days_to_deadline != null && ` (${sel.priority.days_to_deadline} days)`}</dd>
                  </dl>
                </div>
              )}

              <blockquote className="border-l-4 border-amber-400 bg-amber-50 p-2 text-sm italic">“{sel.source_quote}”</blockquote>

              <div className="space-y-1 rounded border p-3">
                <div className="mb-1 flex items-center justify-between text-sm font-medium">
                  <span>Why this confidence?</span>
                  <span className={`rounded px-1.5 text-white ${confColor(sel.confidence)}`}>{sel.confidence.toFixed(2)}</span>
                </div>
                <Bar label="AI certainty" value={sel.confidence_breakdown.llm} weight="40%" />
                <Bar label="Quote found in PDF" value={sel.confidence_breakdown.quote_match} weight="40%" />
                <Bar label="Control match" value={sel.confidence_breakdown.map_similarity} weight="20%" />
              </div>

              {sel.mapping && (
                <div className="space-y-1.5 rounded border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2 font-medium">
                    Gap analysis <Chip k={sel.mapping.coverage}>{sel.mapping.coverage}</Chip>
                    <Chip k={sel.mapping.severity}>{sel.mapping.severity} severity</Chip>
                    {sel.priority && <span className="text-xs font-normal text-slate-500">priority {sel.priority.score} ({sel.priority.band})</span>}
                  </div>
                  <p>
                    {sel.mapping.control
                      ? <>Matched control: <b>{sel.mapping.control.name}</b> (owner {sel.mapping.control.owner}) · {sel.mapping.policy?.section} · similarity {sel.mapping.similarity.toFixed(2)}</>
                      : <>No existing control matches.</>}
                  </p>
                  <p className="text-slate-700">{sel.mapping.reason}</p>
                </div>
              )}

              {sel.drafted_action && (
                <div className="space-y-1.5 rounded border p-3 text-sm">
                  <div className="font-medium">
                    Drafted action <span className="font-normal text-slate-500">for {sel.drafted_action.owner}{sel.drafted_action.due_date ? ` · due ${sel.drafted_action.due_date}` : ''}</span>
                  </div>
                  {sel.drafted_action.state === 'needs_rereview' && (
                    <p className="rounded border border-orange-300 bg-orange-50 p-1.5 text-xs font-medium text-orange-900">
                      Needs re-review: the clause this task rests on was changed or withdrawn in an amendment.
                    </p>
                  )}
                  <p className="font-medium">{sel.drafted_action.title}</p>
                  <pre className="whitespace-pre-wrap rounded bg-slate-50 p-2 font-sans text-xs">{sel.drafted_action.draft_update}</pre>
                </div>
              )}

              <div className="text-xs text-slate-500">
                <div className="mb-1 font-medium text-slate-600">Decision history</div>
                {history.length
                  ? history.map((h) => <div key={h.id}>{new Date(h.timestamp + 'Z').toLocaleString()} · {h.actor} · {h.action}</div>)
                  : 'No decisions yet.'}
              </div>
            </div>

            <div className="border-t bg-slate-50 p-3">
              {msg && <p className={`mb-2 text-sm ${msg.ok ? 'text-green-700' : 'text-red-700'}`} role="status">{msg.text}</p>}
              {!isOfficer ? (
                <p className="text-sm text-slate-600">Read-only for this role. Switch to Compliance Officer to decide.</p>
              ) : mode === 'edit' ? (
                <div className="flex gap-2">
                  <button disabled={busy} onClick={() => void decide('edit')} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">Save edit</button>
                  <button onClick={() => setMode('view')} className="rounded border px-3 py-1.5 text-sm">Cancel</button>
                </div>
              ) : mode === 'reject' ? (
                <div className="flex flex-wrap gap-2">
                  <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)" className="min-w-0 flex-1 basis-40 rounded border px-2 text-sm" />
                  <button disabled={busy} onClick={() => void decide('reject')} className="whitespace-nowrap rounded bg-red-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">Confirm reject</button>
                  <button onClick={() => setMode('view')} className="rounded border px-3 py-1.5 text-sm">Cancel</button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <button disabled={busy} onClick={() => void decide('approve')} className="rounded bg-green-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">Approve <kbd className="opacity-70">A</kbd></button>
                  <button onClick={() => setMode('edit')} className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white">Edit <kbd className="opacity-70">E</kbd></button>
                  <button onClick={() => setMode('reject')} className="rounded bg-red-600 px-3 py-1.5 text-sm text-white">Reject <kbd className="opacity-70">R</kbd></button>
                </div>
              )}
            </div>
          </>
        )}
      </section>

      {/* Source page */}
      <section className="flex min-h-0 flex-col rounded border bg-white">
        <div className="border-b p-3 text-sm font-medium">
          Source: {sel?.circular?.title ?? '…'} <span className="font-normal text-slate-500">page {sel?.page}</span>
        </div>
        {sel && sel.confidence_breakdown.quote_match === 0 && (
          <p className="border-b border-red-300 bg-red-50 p-2 text-sm font-medium text-red-800" role="alert">
            The quoted text was not found anywhere in this document. Do not rely on this finding.
          </p>
        )}
        {sel && sel.confidence_breakdown.quote_match > 0 && sel.confidence_breakdown.quote_match < 0.5 && (
          <p className="border-b border-amber-300 bg-amber-50 p-2 text-sm text-amber-900" role="alert">
            Only a near match was found on this page. Check the wording against the highlighted text.
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-3">
          {sel && !imgFailed && (
            <img key={selKey} src={`/api/obligations/${sel.id}/page-image`}
              alt={`Source page ${sel.page} with the quoted clause highlighted`}
              className="mx-auto w-full max-w-[760px] bg-white shadow" onError={() => setImgFailed(true)} />
          )}
          {imgFailed && <p className="text-sm text-slate-500">The source page could not be loaded. The original PDF is missing or unreadable.</p>}
        </div>
      </section>
    </div>
  )
}
