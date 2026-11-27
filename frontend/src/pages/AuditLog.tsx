import { useCallback, useEffect, useId, useState } from 'react'
import { api } from '../api'
import { Badge, Button, Callout, EmptyState, Icon, PageHeader, Panel, Skeleton, controlCls, cx, useTitle, type Tone } from '../ui'

type Row = { id: number; timestamp: string; actor: string; entity: string; entity_id: number; action: string; before: string; after: string; hash: string }
type Chain = { ok: boolean; first_bad_row: number | null }

const ACTION_TONE: Record<string, Tone> = {
  approve: 'ok', edit: 'info', reject: 'neutral', ingest: 'brand', extract: 'brand', analyze: 'brand', summarise: 'brand',
  needs_rereview: 'warn', amendment_impact: 'warn', apply_amendment: 'warn', carry_forward: 'info', tripwire_inject: 'danger', tripwire_remove: 'neutral',
  rescore: 'neutral', rerate_severity: 'neutral', reset_extraction: 'neutral', reset_analysis: 'neutral', correct_metadata: 'neutral', reset_register: 'neutral',
}

const label = (s: string) => s.replace(/_/g, ' ')
// Flatten a one-level object into "analysed 147 · gap 45 · …" rather than showing raw JSON braces.
const fmt = (v: unknown): string => {
  if (typeof v === 'string') return v
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    return Object.entries(v).map(([k, x]) => `${label(k)} ${typeof x === 'object' && x !== null ? JSON.stringify(x) : String(x)}`).join(' · ')
  }
  return JSON.stringify(v)
}
const short = (v: unknown) => {
  const s = fmt(v)
  return s.length > 90 ? `${s.slice(0, 90)}…` : s
}
const parse = (s: string): Record<string, unknown> | null => {
  try { const v = JSON.parse(s); return v && typeof v === 'object' && !Array.isArray(v) ? v : null } catch { return null }
}

/* Turn before/after JSON into readable "field: old to new" changes, plus the officer's reason. */
function describe(before: string, after: string): { changes: { field: string; from?: string; to: string }[]; reason?: string } {
  const b = parse(before), a = parse(after)
  if (!a) return { changes: [] }
  const { reason, ...rest } = a as Record<string, unknown>
  const changes = Object.entries(rest)
    .filter(([k, v]) => !b || JSON.stringify(b[k]) !== JSON.stringify(v))
    .map(([field, v]) => ({ field, from: b && b[field] !== undefined ? short(b[field]) : undefined, to: short(v) }))
  return { changes, reason: typeof reason === 'string' ? reason : undefined }
}

export default function AuditLog() {
  useTitle('Audit log')
  const uid = useId()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [err, setErr] = useState('')
  const [chain, setChain] = useState<Chain | null>(null)
  const [verifying, setVerifying] = useState(false)
  const [entity, setEntity] = useState('all')
  const [actor, setActor] = useState('all')

  const load = useCallback(() => {
    setErr('')
    setRows(null)
    const q = new URLSearchParams({ limit: '200' })
    if (entity !== 'all') q.set('entity', entity)
    if (actor !== 'all') q.set('actor', actor)
    api<Row[]>(`/audit?${q}`).then(setRows).catch((e) => setErr(String(e).replace(/^Error: /, '')))
  }, [entity, actor])
  useEffect(load, [load])

  const verify = async () => {
    setVerifying(true)
    try { setChain(await api<Chain>('/audit/verify')) }
    catch (e) { setErr(String(e).replace(/^Error: /, '')) }
    finally { setVerifying(false) }
  }

  return (
    <div className="fade-in">
      <PageHeader title="Audit log"
        description="Every decision and pipeline step, newest first. The log is append-only and hash-chained: each row commits to the one before it, so any later edit is detectable."
        actions={<Button variant="primary" icon="shield" loading={verifying} onClick={() => void verify()}>Verify chain</Button>} />

      {chain && (
        <div className="mb-4" role="status">
          {chain.ok
            ? <Callout tone="ok" title="Chain intact">Every row matches its hash and links to the row before it. No tampering detected.</Callout>
            : <Callout tone="danger" title="Tampering detected">The chain breaks at row {chain.first_bad_row}. Rows from that point cannot be trusted.</Callout>}
        </div>
      )}

      <Panel>
        <div className="flex flex-wrap items-end gap-3 border-b border-line px-4 py-3">
          <div className="grid gap-1">
            <label htmlFor={`${uid}-e`} className="text-xs font-medium text-muted">Entity</label>
            <select id={`${uid}-e`} className={cx(controlCls, 'w-auto min-w-36')} value={entity} onChange={(e) => setEntity(e.target.value)}>
              <option value="all">All entities</option><option value="obligation">Findings</option><option value="circular">Circulars</option>
              <option value="action">Actions</option><option value="pipeline">Pipeline</option>
            </select>
          </div>
          <div className="grid gap-1">
            <label htmlFor={`${uid}-a`} className="text-xs font-medium text-muted">Actor</label>
            <select id={`${uid}-a`} className={cx(controlCls, 'w-auto min-w-36')} value={actor} onChange={(e) => setActor(e.target.value)}>
              <option value="all">Anyone</option><option value="officer">Compliance Officer</option><option value="system">System</option>
              <option value="control_owner">Control Owner</option><option value="head_of_compliance">Head of Compliance</option>
            </select>
          </div>
          {rows && <p className="ml-auto text-xs text-muted"><span className="tabular-nums">{rows.length}</span> {rows.length === 1 ? 'entry' : 'entries'}{rows.length === 200 ? ' (latest 200)' : ''}</p>}
        </div>

        {err && <div className="p-4"><Callout tone="danger" title="Could not load the audit log" action={<Button size="sm" onClick={load}>Retry</Button>}>{err}</Callout></div>}
        {!rows && !err && <div className="space-y-3 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>}
        {rows && !rows.length && <EmptyState icon="ledger" title="No entries match">Decisions and pipeline steps appear here as they happen.</EmptyState>}

        {rows && rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs text-muted">
                  <th scope="col" className="px-4 py-2 font-medium">Time</th>
                  <th scope="col" className="px-3 py-2 font-medium">Actor</th>
                  <th scope="col" className="px-3 py-2 font-medium">Action</th>
                  <th scope="col" className="px-3 py-2 font-medium">What changed</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Hash</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const d = describe(r.before, r.after)
                  return (
                    <tr key={r.id} className="border-b border-line align-top last:border-0 hover:bg-paper">
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs tabular-nums text-muted">{new Date(r.timestamp + 'Z').toLocaleString()}</td>
                      <td className="px-3 py-2.5 text-xs capitalize">{label(r.actor)}</td>
                      <td className="px-3 py-2.5"><Badge tone={ACTION_TONE[r.action] ?? 'neutral'}>{label(r.action)}</Badge><div className="mt-1 text-xs text-faint">{r.entity}{r.entity_id ? ` #${r.entity_id}` : ''}</div></td>
                      <td className="px-3 py-2.5">
                        {d.changes.length > 0 && (
                          <ul className="space-y-0.5 text-xs">
                            {d.changes.map((c) => (
                              <li key={c.field}>
                                <span className="font-medium text-muted">{label(c.field)}:</span>{' '}
                                {c.from !== undefined && <><span className="text-danger line-through decoration-1">{c.from}</span><Icon name="chevron" className="mx-0.5 inline h-3 w-3 text-faint" /></>}
                                <span className="text-ink">{c.to}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {d.reason && <p className="mt-1 text-xs italic text-muted">“{d.reason}”</p>}
                        {!d.changes.length && !d.reason && <span className="text-xs text-faint">—</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right"><code className="rounded bg-paper px-1.5 py-0.5 font-mono text-xs text-muted ring-1 ring-inset ring-line" title={r.hash}>{r.hash.slice(0, 8)}</code></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  )
}
