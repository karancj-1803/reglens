import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api, downloadFile } from '../api'
import { Badge, Button, Callout, CoverageBadge, EmptyState, Icon, PageHeader, Panel, PanelHeader, SeverityBadge, Skeleton, Stat, buttonCls, controlCls, cx, toast, useTitle } from '../ui'

type Item = { id: number; clause_id: string; summary: string; severity: string; coverage: string; status: string; priority: number; band: string; regulator: string }
type Dash = {
  totals: { obligations: number; open: number; pending_review: number; low_confidence_pending: number; open_actions: number; unmapped: number; actions_needing_rereview: number }
  by_status: Record<string, number>
  by_severity: Record<string, number>
  by_coverage: Record<string, number>
  severity_by_coverage: { coverage: string; high: number; medium: number; low: number }[]
  priority_bands: Record<string, number>
  by_circular: { id: number; title: string; regulator: string; open: number; pending: number; gaps: number; high: number }[]
  deadlines: (Item & { deadline: string; days: number | null })[]
  relative_deadline_count: number
  top_priority: Item[]
}
type Circ = { id: number; title: string; regulator: string }

// Chart colours come from the theme tokens in index.css; each fill is >= 3:1 on white.
const SEV = { high: 'var(--color-sev-high)', medium: 'var(--color-sev-medium)', low: 'var(--color-sev-low)' }
const STATUS = {
  pending: 'var(--color-status-pending)', approved: 'var(--color-status-approved)',
  edited: 'var(--color-status-edited)', rejected: 'var(--color-status-rejected)',
}
const AXIS = { fontSize: 12, fill: 'var(--color-muted)' }
const TOOLTIP = {
  cursor: { fill: 'var(--color-neutral-soft)', opacity: 0.6 },
  contentStyle: { borderRadius: 8, border: '1px solid var(--color-line)', fontSize: 12, boxShadow: 'var(--shadow-pop)' },
  labelStyle: { color: 'var(--color-ink)', fontWeight: 600 },
  itemStyle: { color: 'var(--color-ink)' }, // Recharts tints item text with the series colour by default
}
// Segments in a stack or ring are split by a surface-coloured hairline, so neighbours never touch.
const SEGMENT = { stroke: 'var(--color-surface)', strokeWidth: 1 }
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
// Recharts colours legend text with the series colour; wrap it so the text stays ink and only the swatch is coloured.
const legendText = (text: string) => <span className="text-ink">{text}</span>

function DueChip({ days }: { days: number | null }) {
  if (days === null) return null
  return <Badge tone={days <= 30 ? 'danger' : days <= 90 ? 'warn' : 'neutral'}>{days < 0 ? `${-days} days overdue` : `Due in ${days} days`}</Badge>
}

export default function Dashboard() {
  useTitle('Dashboard')
  const [data, setData] = useState<Dash | null>(null)
  const [circs, setCircs] = useState<Circ[]>([])
  const [circ, setCirc] = useState('all')
  const [err, setErr] = useState('')

  const load = useCallback(() => {
    setErr('')
    setData(null)
    api<Dash>(`/dashboard${circ === 'all' ? '' : `?circular_id=${circ}`}`).then(setData).catch((e) => setErr(String(e).replace(/^Error: /, '')))
  }, [circ])

  useEffect(() => { api<Circ[]>('/circulars').then(setCircs).catch(() => undefined) }, [])
  useEffect(load, [load])

  const header = (
    <PageHeader title="Compliance dashboard" description="Where the open obligations stand, and what to act on first."
      actions={<>
        <select aria-label="Circular" value={circ} onChange={(e) => setCirc(e.target.value)} className={cx(controlCls, 'w-auto min-w-48')}>
          <option value="all">All circulars</option>
          {circs.map((c) => <option key={c.id} value={c.id}>{c.regulator}: {c.title.slice(0, 40)}</option>)}
        </select>
        <button type="button" className={buttonCls('primary')}
          onClick={() => downloadFile(`/export${circ === 'all' ? '' : `?circular_id=${circ}`}`, 'reglens_action_plan.csv').catch(() => toast('Could not export the plan.', 'danger'))}>
          <Icon name="download" className="h-4 w-4" />Export approved plan (CSV)
        </button>
      </>} />
  )

  if (err) return <>{header}<Callout tone="danger" title="Could not load the dashboard" action={<Button size="sm" onClick={load}>Retry</Button>}>{err}</Callout></>
  if (!data) return (
    <>{header}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3"><Skeleton className="h-72 rounded-xl lg:col-span-2" /><Skeleton className="h-72 rounded-xl" /></div>
    </>
  )

  const t = data.totals
  if (t.obligations === 0) return (
    <>{header}<EmptyState icon="inbox" title="No findings yet"
      action={<Link to="/review" className={buttonCls('primary')}>Upload a circular</Link>}>
      Upload a circular and RegLens will extract its obligations and compare them with your controls. The results will appear here.
    </EmptyState></>
  )
  const statusData = Object.entries(data.by_status).map(([name, value]) => ({ name, value }))
  const statusTotal = statusData.reduce((a, s) => a + s.value, 0)

  return (
    <div className="fade-in">
      {header}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="Open obligations" value={t.open} hint={`${t.obligations} in total`} />
        <Stat label="Pending officer review" value={t.pending_review} tone="brand" to="/review" hint="Open the queue" />
        <Stat label="Low confidence, pending" value={t.low_confidence_pending} tone={t.low_confidence_pending ? 'danger' : undefined} to="/review" />
        <Stat label="High severity (open)" value={data.by_severity.high} tone="danger" />
        <Stat label="Gaps (open)" value={data.by_coverage.gap} />
        <Stat label="Open actions" value={t.open_actions} />
      </div>

      {t.actions_needing_rereview > 0 && (
        <div className="mt-4">
          <Callout tone="warn" title={`${t.actions_needing_rereview} approved ${t.actions_needing_rereview === 1 ? 'task needs' : 'tasks need'} re-review`}
            action={<Link to="/amendments" className="whitespace-nowrap text-sm font-medium text-brand underline underline-offset-2">See the amendment</Link>}>
            An amendment changed or withdrew the clause they rest on.
          </Callout>
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Panel className="lg:col-span-2">
          <PanelHeader title="Coverage by severity" aside={<span>Open findings</span>} />
          <div className="h-72 p-3">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.severity_by_coverage} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barCategoryGap="28%" accessibilityLayer>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-line)" />
                <XAxis dataKey="coverage" tickFormatter={cap} tick={AXIS} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={AXIS} axisLine={false} tickLine={false} />
                <Tooltip {...TOOLTIP} labelFormatter={(l) => cap(String(l))} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} formatter={legendText}
                  itemSorter={(item) => ['high', 'medium', 'low'].indexOf(String(item.dataKey))} />
                <Bar dataKey="high" stackId="s" fill={SEV.high} name="High" {...SEGMENT} />
                <Bar dataKey="medium" stackId="s" fill={SEV.medium} name="Medium" {...SEGMENT} />
                <Bar dataKey="low" stackId="s" fill={SEV.low} name="Low" radius={[4, 4, 0, 0]} {...SEGMENT} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="sr-only">{data.severity_by_coverage.map((r) => `${cap(r.coverage)}: ${r.high} high, ${r.medium} medium, ${r.low} low.`).join(' ')}</p>
        </Panel>

        <Panel>
          <PanelHeader title="Review status" aside={<span>All findings</span>} />
          <div className="relative h-72 p-3">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={statusData} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="82%" paddingAngle={statusData.filter((s) => s.value).length > 1 ? 2 : 0} {...SEGMENT}>
                  {statusData.map((s) => <Cell key={s.name} fill={STATUS[s.name as keyof typeof STATUS]} />)}
                </Pie>
                <Tooltip {...TOOLTIP} formatter={(v, n) => [v, cap(String(n))]} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} formatter={(name: string) => legendText(`${cap(name)} ${data.by_status[name] ?? 0}`)} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-x-0 top-[38%] text-center">
              <div className="text-2xl font-semibold tabular-nums leading-none">{statusTotal}</div>
              <div className="mt-1 text-xs text-muted">findings</div>
            </div>
          </div>
        </Panel>
      </div>

      {/* items-start: an empty radar keeps its own height instead of stretching to match the priority list. */}
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
        <Panel>
          <PanelHeader title="Deadline radar" aside={data.relative_deadline_count > 0 ? <span>{data.relative_deadline_count} relative</span> : undefined} />
          {data.deadlines.length ? (
            <ul className="divide-y divide-line">
              {data.deadlines.map((d) => (
                <li key={d.id} className="flex items-start gap-3 px-4 py-3">
                  <div className="w-28 shrink-0"><div className="text-sm font-medium tabular-nums">{d.deadline}</div><DueChip days={d.days} /></div>
                  <div className="min-w-0 flex-1">
                    <Link to={`/review?id=${d.id}`} className="text-sm font-medium hover:underline">{d.summary}</Link>
                    <div className="mt-0.5 text-xs text-faint">{d.regulator} · {d.clause_id}</div>
                  </div>
                  <SeverityBadge level={d.severity} />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon="ledger" title="No calendar deadlines found">
              The loaded circulars state no dates. Load a dated circular, for example the DPDP Rules, to populate the radar.
              {data.relative_deadline_count > 0 && <> {data.relative_deadline_count} obligations have relative deadlines such as “within 6 hours”, which cannot be placed on a timeline.</>}
            </EmptyState>
          )}
        </Panel>

        <Panel>
          <PanelHeader title="Act on first" aside={<span>Highest priority, awaiting review</span>} />
          <ol className="divide-y divide-line">
            {data.top_priority.map((p, i) => (
              <li key={p.id} className="flex items-start gap-3 px-4 py-3">
                <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-neutral-soft text-xs font-semibold tabular-nums text-muted">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <Link to={`/review?id=${p.id}`} className="text-sm font-medium hover:underline">{p.summary}</Link>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5"><CoverageBadge level={p.coverage} /><SeverityBadge level={p.severity} /><span className="text-xs text-faint">{p.regulator} · {p.clause_id}</span></div>
                </div>
                <span title={`Priority score ${p.priority} (${p.band})`}>
                  <Badge tone={p.band === 'critical' || p.band === 'high' ? 'danger' : p.band === 'medium' ? 'warn' : 'neutral'}>
                    <span className="sr-only">Priority score </span>{p.priority}
                  </Badge>
                </span>
              </li>
            ))}
            {!data.top_priority.length && <li><EmptyState icon="check" title="Nothing awaiting review">Every finding has a decision.</EmptyState></li>}
          </ol>
        </Panel>
      </div>

      <Panel className="mt-4">
        <PanelHeader title="By circular" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[32rem] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs font-medium text-muted">
                <th scope="col" className="px-4 py-2 font-medium">Circular</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Open</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Pending review</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Gaps</th>
                <th scope="col" className="px-4 py-2 text-right font-medium">High severity</th>
              </tr>
            </thead>
            <tbody>
              {data.by_circular.map((c) => (
                <tr key={c.id} className="border-b border-line last:border-0 hover:bg-paper">
                  <td className="px-4 py-2.5"><Badge tone="brand" className="mr-2">{c.regulator}</Badge>{c.title}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{c.open}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{c.pending}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{c.gaps}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{c.high}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {t.unmapped > 0 && <p className="border-t border-line px-4 py-2.5 text-xs text-warn">{t.unmapped} open findings have not been analysed yet and are not in the severity and coverage counts.</p>}
      </Panel>
    </div>
  )
}
