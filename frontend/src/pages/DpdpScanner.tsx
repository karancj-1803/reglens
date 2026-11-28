import { useEffect, useId, useState } from 'react'
import { api } from '../api'
import { Badge, Button, Callout, ConfidenceMeter, EmptyState, PageHeader, Panel, Select, Skeleton, SeverityBadge, cx, useTitle } from '../ui'

type Finding = {
  table_name: string; column_name: string; data_type: string; dpdp_category: string; category_group: string
  risk: 'high' | 'medium' | 'low'; confidence: number; match_reason: string; recommended_action: string
}
type Ignored = { table_name: string; column_name: string; data_type: string; recommended_action: string }
type Summary = { tables_scanned: number; columns_scanned: number; rows_sampled: number; flagged_columns: number; high_risk: number; by_category: Record<string, number> }
type Scan = { source: string; summary: Summary; findings: Finding[]; ignored: Ignored[] }
type Overview = { source: string; tables: { name: string; columns: number; rows: number }[] }

function Metric({ label, value, hint, tone }: { label: string; value: number; hint: string; tone?: 'danger' }) {
  return (
    <div className="px-4 py-3.5">
      <div className="text-xs font-medium text-rl-muted">{label}</div>
      <div className={cx('data mt-1.5 text-3xl font-semibold leading-none', tone === 'danger' && value > 0 ? 'text-rl-gap' : 'text-rl-ink')}>{value}</div>
      <div className="mt-1.5 text-xs text-rl-muted">{hint}</div>
    </div>
  )
}

export default function DpdpScanner() {
  useTitle('DPDP scanner')
  const uid = useId()
  const [overview, setOverview] = useState<Overview | null>(null)
  const [table, setTable] = useState('')
  const [risk, setRisk] = useState('all')
  const [showClean, setShowClean] = useState(false)
  const [scan, setScan] = useState<Scan | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    api<Overview>('/dpdp-scan/sample').then(setOverview).catch(() => setOverview(null))
  }, [])

  const run = async () => {
    setBusy(true)
    setErr('')
    try {
      setScan(await api<Scan>('/dpdp-scan', { method: 'POST', body: JSON.stringify({ tables: table ? [table] : null }) }))
    } catch (e) {
      setErr(String(e).replace(/^Error: /, ''))
    } finally {
      setBusy(false)
    }
  }

  const rows = scan ? scan.findings.filter((f) => risk === 'all' || f.risk === risk) : []
  const s = scan?.summary

  return (
    <div className="fade-in">
      <PageHeader title="DPDP scanner"
        description="Finds columns that hold personal data under the DPDP Act, using column names and the format of sampled values. Runs on a bundled synthetic sample database. Results show match rates and reasons, never the underlying values."
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${uid}-t`} className="text-xs font-medium text-rl-muted">Target</label>
            <Select id={`${uid}-t`} className="min-w-48" value={table} onChange={setTable} disabled={busy} align="right" options={[
              { value: '', label: `All tables${overview ? ` (${overview.tables.length})` : ''}` },
              ...(overview?.tables.map((t) => ({ value: t.name, label: `${t.name} · ${t.rows} rows` })) ?? [])]} />
            <Button variant="primary" icon="scan" loading={busy} onClick={() => void run()}>Run sample scan</Button>
          </div>
        )} />

      {err && <div className="mb-4"><Callout tone="danger" title="Scan failed" action={<Button size="sm" onClick={() => void run()}>Retry</Button>}>{err}</Callout></div>}

      {busy && !scan && <div className="space-y-3"><Skeleton className="h-24" /><Skeleton className="h-64" /></div>}

      {!scan && !busy && !err && (
        <Panel>
          <EmptyState icon="scan" title="No scan run yet"
            action={<Button variant="primary" icon="scan" onClick={() => void run()}>Run sample scan</Button>}>
            The sample database has {overview ? `${overview.tables.length} tables and ${overview.tables.reduce((n, t) => n + t.columns, 0)} columns` : 'customer, HR, claims and payment tables'}.
            Run the scan to see which columns are personal data and what to do about each.
          </EmptyState>
        </Panel>
      )}

      {scan && s && (
        <div className={cx('space-y-4', busy && 'opacity-60')} aria-busy={busy}>
          <Panel className="grid grid-cols-1 divide-y divide-rl-hairline sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <Metric label="Columns scanned" value={s.columns_scanned} hint={`${s.tables_scanned} ${s.tables_scanned === 1 ? 'table' : 'tables'}, ${s.rows_sampled} rows sampled`} />
            <Metric label="Flagged DPDP columns" value={s.flagged_columns} hint={`${Math.round((s.flagged_columns / Math.max(1, s.columns_scanned)) * 100)}% of columns hold personal data`} />
            <Metric label="High-risk columns" value={s.high_risk} tone="danger" hint="Identifiers, financial, health and biometric data" />
          </Panel>

          <Panel>
            <div className="flex flex-wrap items-end gap-3 border-b border-rl-hairline px-4 py-3">
              <div className="grid gap-1">
                <label htmlFor={`${uid}-r`} className="text-xs font-medium text-rl-muted">Risk</label>
                <Select id={`${uid}-r`} className="min-w-36" value={risk} onChange={setRisk} options={[
                  { value: 'all', label: 'All risks' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]} />
              </div>
              <label className="flex h-9 items-center gap-2 text-sm text-rl-ink">
                <input type="checkbox" checked={showClean} onChange={(e) => setShowClean(e.target.checked)} className="h-4 w-4 accent-[var(--color-rl-accent)]" />
                Show {scan.ignored.length} columns with no personal data
              </label>
              <p className="ml-auto text-xs text-rl-muted"><span className="tabular-nums">{rows.length}</span> of <span className="tabular-nums">{scan.findings.length}</span> flagged</p>
            </div>

            {!rows.length && <EmptyState icon="shield" title="No columns match this filter">Try another risk level.</EmptyState>}

            {rows.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[46rem] text-sm">
                  <thead>
                    <tr className="border-b border-rl-hairline text-left text-xs text-rl-muted">
                      <th scope="col" className="px-4 py-2 font-medium">Table · column</th>
                      <th scope="col" className="px-3 py-2 font-medium">DPDP category · risk</th>
                      <th scope="col" className="px-3 py-2 font-medium">Confidence and reason</th>
                      <th scope="col" className="px-4 py-2 font-medium">Recommended action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((f) => (
                      <tr key={`${f.table_name}.${f.column_name}`} className="border-b border-rl-hairline align-top last:border-0 hover:bg-rl-canvas">
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="font-mono text-xs text-rl-muted">{f.table_name}</div>
                          <div className="font-mono text-sm font-medium text-rl-ink">{f.column_name}</div>
                          <div className="mt-0.5 font-mono text-xs text-rl-muted">{f.data_type}</div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap items-center gap-1.5"><Badge tone="info">{f.dpdp_category}</Badge><SeverityBadge level={f.risk} /></div>
                          <div className="mt-1 text-xs text-rl-muted">{f.category_group}</div>
                        </td>
                        <td className="w-64 px-3 py-3">
                          <ConfidenceMeter value={f.confidence} label="Detection confidence" compact />
                          <p className="mt-1.5 text-xs leading-relaxed text-rl-muted">{f.match_reason}</p>
                        </td>
                        <td className="max-w-sm px-4 py-3 text-xs leading-relaxed text-rl-ink">{f.recommended_action}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {showClean && (
              <div className="border-t border-rl-hairline">
                <h3 className="px-4 pt-3 text-xs font-medium text-rl-muted">No personal-data signal</h3>
                <ul className="grid gap-x-6 gap-y-1 px-4 py-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
                  {scan.ignored.map((i) => (
                    <li key={`${i.table_name}.${i.column_name}`} className="truncate font-mono text-rl-muted" title={i.recommended_action}>
                      {i.table_name}.<span className="text-rl-ink">{i.column_name}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  )
}
