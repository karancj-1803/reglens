import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { api } from '../api'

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

const SEV = { high: '#dc2626', medium: '#f59e0b', low: '#94a3b8' }
const STATUS = { pending: '#94a3b8', approved: '#16a34a', edited: '#2563eb', rejected: '#cbd5e1' }
const bandCls: Record<string, string> = {
  critical: 'bg-red-600 text-white', high: 'bg-red-100 text-red-800', medium: 'bg-amber-100 text-amber-800', low: 'bg-slate-100 text-slate-700',
}

function Tile({ label, value, tone = 'text-slate-900', to }: { label: string; value: number; tone?: string; to?: string }) {
  const body = (
    <div className="rounded border bg-white p-3">
      <div className={`text-2xl font-semibold tabular-nums ${tone}`}>{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  )
  return to ? <Link to={to} className="block hover:opacity-80">{body}</Link> : body
}

function DueChip({ days }: { days: number | null }) {
  if (days === null) return null
  const cls = days <= 30 ? 'bg-red-100 text-red-800' : days <= 90 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'
  return <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${cls}`}>{days < 0 ? `${-days}d overdue` : `due in ${days}d`}</span>
}

export default function Dashboard() {
  const [data, setData] = useState<Dash | null>(null)
  const [circs, setCircs] = useState<Circ[]>([])
  const [circ, setCirc] = useState('all')
  const [err, setErr] = useState('')

  useEffect(() => { api<Circ[]>('/circulars').then(setCircs).catch(() => undefined) }, [])
  useEffect(() => {
    setErr('')
    api<Dash>(`/dashboard${circ === 'all' ? '' : `?circular_id=${circ}`}`).then(setData).catch((e) => setErr(String(e)))
  }, [circ])

  if (err) return <p className="text-red-600">{err}</p>
  if (!data) return <p className="text-slate-500">Loading…</p>
  const t = data.totals
  const statusData = Object.entries(data.by_status).map(([name, value]) => ({ name, value }))

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Compliance dashboard</h1>
        <select aria-label="Circular" value={circ} onChange={(e) => setCirc(e.target.value)} className="rounded border bg-white px-2 py-1 text-sm">
          <option value="all">All circulars</option>
          {circs.map((c) => <option key={c.id} value={c.id}>{c.regulator}: {c.title.slice(0, 40)}</option>)}
        </select>
        <a href={`/api/export${circ === 'all' ? '' : `?circular_id=${circ}`}`} download
          className="ml-auto rounded bg-indigo-600 px-3 py-1.5 text-sm text-white">Export approved action plan (CSV)</a>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Tile label="Open obligations" value={t.open} />
        <Tile label="Pending officer review" value={t.pending_review} tone="text-indigo-700" to="/review" />
        <Tile label="Low confidence, pending" value={t.low_confidence_pending} tone={t.low_confidence_pending ? 'text-red-600' : undefined} to="/review" />
        <Tile label="High severity (open)" value={data.by_severity.high} tone="text-red-600" />
        <Tile label="Gaps (open)" value={data.by_coverage.gap} />
        <Tile label="Open actions" value={t.open_actions} />
      </div>
      {t.actions_needing_rereview > 0 && (
        <Link to="/amendments" className="block rounded border border-orange-300 bg-orange-50 p-3 text-sm text-orange-900 hover:bg-orange-100">
          <b>{t.actions_needing_rereview}</b> approved tasks need re-review because an amendment changed or withdrew the clause they rest on.
        </Link>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded border bg-white p-3 lg:col-span-2">
          <h2 className="mb-2 text-sm font-semibold">Coverage by severity <span className="font-normal text-slate-500">(open findings)</span></h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.severity_by_coverage} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="coverage" tickFormatter={(v: string) => v[0].toUpperCase() + v.slice(1)} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Legend />
                <Bar dataKey="high" stackId="s" fill={SEV.high} name="High" />
                <Bar dataKey="medium" stackId="s" fill={SEV.medium} name="Medium" />
                <Bar dataKey="low" stackId="s" fill={SEV.low} name="Low" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="rounded border bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold">Review status <span className="font-normal text-slate-500">(all findings)</span></h2>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={statusData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80}>
                  {statusData.map((s) => <Cell key={s.name} fill={STATUS[s.name as keyof typeof STATUS]} />)}
                </Pie>
                <Tooltip />
                <Legend formatter={(name: string) => `${name} ${data.by_status[name] ?? 0}`} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded border bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold">Deadline radar</h2>
          {data.deadlines.length ? (
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-xs text-slate-500"><th className="py-1">Due</th><th>Finding</th><th>Severity</th></tr></thead>
              <tbody>
                {data.deadlines.map((d) => (
                  <tr key={d.id} className="border-b align-top">
                    <td className="py-1 pr-2 whitespace-nowrap"><div>{d.deadline}</div><DueChip days={d.days} /></td>
                    <td className="pr-2"><Link to="/review" className="hover:underline">{d.summary}</Link><div className="text-xs text-slate-400">{d.regulator} · {d.clause_id}</div></td>
                    <td><span className={`rounded px-1.5 py-0.5 text-xs ${bandCls[d.severity] ?? ''}`}>{d.severity}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-slate-500">No calendar deadlines were found in the loaded circulars. Add a dated circular (for example the DPDP Rules) to populate the radar.</p>
          )}
          {data.relative_deadline_count > 0 && (
            <p className="mt-2 text-xs text-slate-500">{data.relative_deadline_count} more obligations have relative deadlines such as “within 6 hours”. They have no calendar date, so they are not on the timeline.</p>
          )}
        </section>

        <section className="rounded border bg-white p-3">
          <h2 className="mb-2 text-sm font-semibold">Act on first <span className="font-normal text-slate-500">(highest priority, awaiting review)</span></h2>
          <ul className="space-y-1.5">
            {data.top_priority.map((p) => (
              <li key={p.id} className="flex items-start gap-2 text-sm">
                <span className={`mt-0.5 rounded px-1.5 py-0.5 text-xs font-medium ${bandCls[p.band] ?? ''}`}>{p.priority}</span>
                <div><Link to="/review" className="hover:underline">{p.summary}</Link><div className="text-xs text-slate-400">{p.regulator} · {p.clause_id} · {p.coverage} · {p.severity}</div></div>
              </li>
            ))}
            {!data.top_priority.length && <li className="text-sm text-slate-500">Nothing awaiting review.</li>}
          </ul>
        </section>
      </div>

      <section className="rounded border bg-white p-3">
        <h2 className="mb-2 text-sm font-semibold">By circular</h2>
        <table className="w-full text-sm">
          <thead><tr className="border-b text-left text-xs text-slate-500"><th className="py-1">Circular</th><th>Open</th><th>Pending review</th><th>Gaps</th><th>High severity</th></tr></thead>
          <tbody>
            {data.by_circular.map((c) => (
              <tr key={c.id} className="border-b"><td className="py-1">{c.regulator}: {c.title}</td><td>{c.open}</td><td>{c.pending}</td><td>{c.gaps}</td><td>{c.high}</td></tr>
            ))}
          </tbody>
        </table>
        {t.unmapped > 0 && <p className="mt-2 text-xs text-amber-700">{t.unmapped} open findings have not been analysed yet and are not in the severity and coverage counts.</p>}
      </section>
    </div>
  )
}
