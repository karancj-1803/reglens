import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getRole } from '../api'

type Seg = { op: 'equal' | 'insert' | 'delete'; text: string }
type Changed = {
  old_id: number; new_id: number; clause_id: string; old_clause_id: string
  diff: Seg[]; score: number; old_status: string; new_status: string
  note: { impact: 'stricter' | 'relaxed' | 'neutral'; description: string } | null
}
type Clause = { id: number; clause_id: string; summary: string; quote: string; status: string; has_action?: boolean }
type Diff = {
  old: { id: number; title: string; regulator: string }
  new: { id: number; title: string; regulator: string }
  counts: { unchanged: number; changed: number; new: number; withdrawn: number }
  changed: Changed[]
  new_clauses: Clause[]
  withdrawn: Clause[]
  impact: { decisions_affected: number; actions_to_rereview: number; decisions_to_carry_forward: number }
  notes_error: string | null
}
type Circ = { id: number; title: string; regulator: string; obligation_count: number }
type Applied = { decisions_affected: number; actions_flagged: number; carried_forward: number }

const impactCls = { stricter: 'bg-red-100 text-red-800', relaxed: 'bg-green-100 text-green-800', neutral: 'bg-slate-100 text-slate-700' }

function Tile({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded border bg-white p-3">
      <div className={`text-2xl font-semibold tabular-nums ${tone}`}>{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </div>
  )
}

function DiffText({ segs }: { segs: Seg[] }) {
  return (
    <p className="text-sm leading-relaxed">
      {segs.map((s, i) => (
        <span key={i}>
          {s.op === 'equal' && s.text}
          {s.op === 'delete' && <del className="rounded bg-red-100 px-0.5 text-red-800">{s.text}</del>}
          {s.op === 'insert' && <ins className="rounded bg-green-100 px-0.5 text-green-800 no-underline">{s.text}</ins>}
          {' '}
        </span>
      ))}
    </p>
  )
}

export default function Amendments() {
  const [circs, setCircs] = useState<Circ[]>([])
  const [oldId, setOldId] = useState('')
  const [newId, setNewId] = useState('')
  const [data, setData] = useState<Diff | null>(null)
  const [busy, setBusy] = useState(false)
  const [carry, setCarry] = useState(true)
  const [applied, setApplied] = useState<Applied | null>(null)
  const [err, setErr] = useState('')
  const isOfficer = getRole() === 'officer'

  useEffect(() => {
    api<Circ[]>('/circulars').then((c) => {
      const ready = c.filter((x) => x.obligation_count > 0)
      setCircs(ready)
      if (ready.length >= 2) { setOldId(String(ready[0].id)); setNewId(String(ready[ready.length - 1].id)) }
    }).catch((e) => setErr(String(e)))
  }, [])

  const compare = async () => {
    setBusy(true)
    setErr('')
    setApplied(null)
    setData(null)
    try { setData(await api<Diff>(`/diff?old_id=${oldId}&new_id=${newId}`)) }
    catch (e) { setErr(String(e).replace(/^Error: \d+ /, '')) }
    finally { setBusy(false) }
  }

  const apply = async () => {
    if (!data) return
    setBusy(true)
    setErr('')
    try {
      setApplied(await api<Applied>('/diff/apply', { method: 'POST', body: JSON.stringify({ old_id: data.old.id, new_id: data.new.id, carry_forward: carry }) }))
      setData(await api<Diff>(`/diff?old_id=${data.old.id}&new_id=${data.new.id}`))
    } catch (e) { setErr(String(e).replace(/^Error: \d+ /, '')) }
    finally { setBusy(false) }
  }

  const sel = 'rounded border bg-white px-2 py-1 text-sm'
  const i = data?.impact
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Amendment impact</h1>
      <section className="rounded border bg-white p-4">
        {circs.length < 2 ? (
          <p className="text-sm text-slate-600">Load a second version of a circular (Circulars page) and extract its obligations to compare it with the first.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs text-slate-600">Earlier version
                <select className={`${sel} block`} value={oldId} onChange={(e) => setOldId(e.target.value)}>
                  {circs.map((c) => <option key={c.id} value={c.id}>{c.regulator}: {c.title.slice(0, 50)}</option>)}
                </select>
              </label>
              <label className="text-xs text-slate-600">Amended version
                <select className={`${sel} block`} value={newId} onChange={(e) => setNewId(e.target.value)}>
                  {circs.map((c) => <option key={c.id} value={c.id}>{c.regulator}: {c.title.slice(0, 50)}</option>)}
                </select>
              </label>
              <button onClick={() => void compare()} disabled={busy || !oldId || oldId === newId} className="rounded bg-indigo-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">
                {busy && !data ? 'Comparing…' : 'Compare'}
              </button>
            </div>
            <p className="mt-2 text-xs text-slate-500">Pick two versions of the same circular. Unrelated documents will show almost everything as new or withdrawn.</p>
          </>
        )}
        {err && <p className="mt-2 text-sm text-red-700" role="alert">{err}</p>}
      </section>

      {data && i && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="Unchanged" value={data.counts.unchanged} tone="text-slate-700" />
            <Tile label="Changed" value={data.counts.changed} tone="text-amber-600" />
            <Tile label="New clauses" value={data.counts.new} tone="text-indigo-700" />
            <Tile label="Withdrawn" value={data.counts.withdrawn} tone="text-red-600" />
          </div>

          <section className="rounded border bg-white p-4 text-sm">
            <h2 className="mb-1 font-semibold">What this means for approved work</h2>
            <ul className="list-disc space-y-0.5 pl-5">
              <li><b>{i.decisions_affected}</b> approved or edited {i.decisions_affected === 1 ? 'decision rests' : 'decisions rest'} on clauses that changed or were withdrawn.</li>
              <li><b>{i.actions_to_rereview}</b> of their {i.actions_to_rereview === 1 ? 'task' : 'tasks'} will be flagged <i>needs re-review</i>.</li>
              <li><b>{i.decisions_to_carry_forward}</b> {i.decisions_to_carry_forward === 1 ? 'decision' : 'decisions'} on clauses that did not change can be carried forward, so the officer reviews only what is different.</li>
            </ul>
            {isOfficer ? (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs text-slate-600">
                  <input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} /> Carry forward decisions on unchanged clauses (audited)
                </label>
                <button onClick={() => void apply()} disabled={busy} className="rounded bg-indigo-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">Apply to review queue</button>
              </div>
            ) : <p className="mt-2 text-xs text-slate-500">Only the Compliance Officer can apply an amendment.</p>}
            {applied && (
              <p className="mt-2 text-green-700" role="status">
                Applied: {applied.actions_flagged} tasks flagged, {applied.carried_forward} decisions carried forward. Every change is in the audit log. <Link to="/review" className="underline">Open the review queue</Link>
              </p>
            )}
          </section>

          {data.notes_error && (
            <p className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
              AI notes are unavailable right now (offline or rate-limited). The word-by-word comparison below is exact and does not depend on the AI.
            </p>
          )}

          <section className="space-y-3">
            <h2 className="font-semibold">Changed clauses ({data.changed.length})</h2>
            {data.changed.map((c) => (
              <article key={c.new_id} className="rounded border bg-white p-3">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-medium text-slate-700">{c.clause_id}</span>
                  {c.note && <span className={`rounded px-1.5 py-0.5 font-medium ${impactCls[c.note.impact]}`}>{c.note.impact}</span>}
                  <span>match {c.score.toFixed(2)}</span>
                  <span>earlier decision: {c.old_status}</span>
                </div>
                {c.note && <p className="mb-1 text-sm">{c.note.description} <span className="text-xs text-slate-400">(AI-generated)</span></p>}
                <DiffText segs={c.diff} />
              </article>
            ))}
            {!data.changed.length && <p className="text-sm text-slate-500">No clause changed wording.</p>}
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <div className="rounded border bg-white p-3">
              <h2 className="mb-2 font-semibold">New clauses ({data.new_clauses.length})</h2>
              <ul className="space-y-1.5 text-sm">
                {data.new_clauses.map((n) => (
                  <li key={n.id}><Link to="/review" className="hover:underline">{n.summary}</Link><div className="text-xs text-slate-400">{n.clause_id} · {n.status}</div></li>
                ))}
                {!data.new_clauses.length && <li className="text-slate-500">None.</li>}
              </ul>
            </div>
            <div className="rounded border bg-white p-3">
              <h2 className="mb-2 font-semibold">Withdrawn clauses ({data.withdrawn.length})</h2>
              <ul className="space-y-1.5 text-sm">
                {data.withdrawn.map((w) => (
                  <li key={w.id}>{w.summary}<div className="text-xs text-slate-400">{w.clause_id} · earlier decision {w.status}{w.has_action ? ' · has a drafted task' : ''}</div></li>
                ))}
                {!data.withdrawn.length && <li className="text-slate-500">None.</li>}
              </ul>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
