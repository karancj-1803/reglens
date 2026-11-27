import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getRole } from '../api'
import { Badge, Button, Callout, EmptyState, Field, Icon, PageHeader, Panel, PanelHeader, Stat, StatusBadge, controlCls, toast, useTitle } from '../ui'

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

const IMPACT_TONE = { stricter: 'danger', relaxed: 'ok', neutral: 'neutral' } as const
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

function DiffText({ segs }: { segs: Seg[] }) {
  return (
    <p className="font-serif text-[15px] leading-relaxed">
      {segs.map((s, i) => (
        <span key={i}>
          {s.op === 'equal' && s.text}
          {s.op === 'delete' && <del className="rounded bg-danger-soft px-0.5 text-danger decoration-danger/60"><span className="sr-only">removed: </span>{s.text}</del>}
          {s.op === 'insert' && <ins className="rounded bg-ok-soft px-0.5 text-ok no-underline"><span className="sr-only">added: </span>{s.text}</ins>}
          {' '}
        </span>
      ))}
    </p>
  )
}

export default function Amendments() {
  useTitle('Amendments')
  const uid = useId()
  const [circs, setCircs] = useState<Circ[] | null>(null)
  const [oldId, setOldId] = useState('')
  const [newId, setNewId] = useState('')
  const [data, setData] = useState<Diff | null>(null)
  const [busy, setBusy] = useState<'compare' | 'apply' | null>(null)
  const [carry, setCarry] = useState(true)
  const [applied, setApplied] = useState<Applied | null>(null)
  const [err, setErr] = useState('')
  const isOfficer = getRole() === 'officer'

  useEffect(() => {
    api<Circ[]>('/circulars').then((c) => {
      const ready = c.filter((x) => x.obligation_count > 0)
      setCircs(ready)
      if (ready.length >= 2) {
        // Prefer two versions from the same regulator (oldest and newest); comparing unrelated documents is noise.
        const byReg = new Map<string, Circ[]>()
        ready.forEach((x) => byReg.set(x.regulator, [...(byReg.get(x.regulator) ?? []), x]))
        const pair = [...byReg.values()].find((g) => g.length >= 2) ?? ready
        setOldId(String(pair[0].id)); setNewId(String(pair[pair.length - 1].id))
      }
    }).catch((e) => { setErr(String(e).replace(/^Error: /, '')); setCircs([]) })
  }, [])

  const compare = async () => {
    setBusy('compare')
    setErr('')
    setApplied(null)
    setData(null)
    try { setData(await api<Diff>(`/diff?old_id=${oldId}&new_id=${newId}`)) }
    catch (e) { setErr(String(e).replace(/^Error: \d+ /, '')) }
    finally { setBusy(null) }
  }

  const apply = async () => {
    if (!data) return
    setBusy('apply')
    setErr('')
    try {
      const r = await api<Applied>('/diff/apply', { method: 'POST', body: JSON.stringify({ old_id: data.old.id, new_id: data.new.id, carry_forward: carry }) })
      setApplied(r)
      setData(await api<Diff>(`/diff?old_id=${data.old.id}&new_id=${data.new.id}`))
      toast(`Applied: ${r.actions_flagged} ${plural(r.actions_flagged, 'task', 'tasks')} flagged, ${r.carried_forward} ${plural(r.carried_forward, 'decision', 'decisions')} carried forward. Audited.`, 'ok')
    } catch (e) { setErr(String(e).replace(/^Error: \d+ /, '')) }
    finally { setBusy(null) }
  }

  const i = data?.impact
  const nothingToDo = i && i.actions_to_rereview === 0 && i.decisions_to_carry_forward === 0
  return (
    <div className="fade-in">
      <PageHeader title="Amendment impact" description="Compare two versions of a circular to see exactly which clauses changed, and what that means for work already approved." />

      <Panel className="mb-5">
        {circs === null ? (
          <div className="p-4 text-sm text-muted">Loading circulars…</div>
        ) : circs.length < 2 ? (
          <EmptyState icon="diff" title="Two versions are needed" action={<Link to="/circulars" className="text-sm font-medium text-brand hover:underline">Go to Circulars</Link>}>
            Load a second version of a circular and extract its obligations, then compare it with the first.
          </EmptyState>
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
            <Field label="Earlier version" htmlFor={`${uid}-old`}>
              <select id={`${uid}-old`} className={controlCls} value={oldId} onChange={(e) => setOldId(e.target.value)}>
                {circs.map((c) => <option key={c.id} value={c.id}>{c.regulator}: {c.title.slice(0, 60)}</option>)}
              </select>
            </Field>
            <Field label="Amended version" htmlFor={`${uid}-new`}>
              <select id={`${uid}-new`} className={controlCls} value={newId} onChange={(e) => setNewId(e.target.value)}>
                {circs.map((c) => <option key={c.id} value={c.id}>{c.regulator}: {c.title.slice(0, 60)}</option>)}
              </select>
            </Field>
            <Button variant="primary" icon="diff" loading={busy === 'compare'} disabled={!oldId || oldId === newId} onClick={() => void compare()}>Compare</Button>
            <p className="text-xs text-faint sm:col-span-2 lg:col-span-3">Pick two versions of the same circular. Unrelated documents show almost everything as new or withdrawn.</p>
          </div>
        )}
        {err && <div className="px-4 pb-4"><Callout tone="danger" title="Could not compare">{err}</Callout></div>}
      </Panel>

      {data && i && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Unchanged" value={data.counts.unchanged} />
            <Stat label="Changed" value={data.counts.changed} tone="warn" />
            <Stat label="New clauses" value={data.counts.new} tone="brand" />
            <Stat label="Withdrawn" value={data.counts.withdrawn} tone="danger" />
          </div>

          <Panel>
            <PanelHeader title="What this means for approved work" />
            <div className="space-y-3 p-4 text-sm">
              <ul className="space-y-1.5">
                <li className="flex gap-2"><Icon name="alert" className="mt-0.5 h-4 w-4 text-warn" />
                  <span><b className="tabular-nums">{i.decisions_affected}</b> approved or edited {plural(i.decisions_affected, 'decision rests', 'decisions rest')} on clauses that changed or were withdrawn.</span></li>
                <li className="flex gap-2"><Icon name="alert" className="mt-0.5 h-4 w-4 text-warn" />
                  <span><b className="tabular-nums">{i.actions_to_rereview}</b> of their {plural(i.actions_to_rereview, 'task', 'tasks')} will be flagged <i>needs re-review</i>.</span></li>
                <li className="flex gap-2"><Icon name="check" className="mt-0.5 h-4 w-4 text-ok" />
                  <span><b className="tabular-nums">{i.decisions_to_carry_forward}</b> {plural(i.decisions_to_carry_forward, 'decision', 'decisions')} on unchanged clauses can be carried forward, so the officer reviews only what is different.</span></li>
              </ul>
              {isOfficer ? (
                <div className="flex flex-wrap items-center gap-4 border-t border-line pt-3">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
                    <input type="checkbox" checked={carry} onChange={(e) => setCarry(e.target.checked)} className="h-4 w-4 rounded border-line-strong accent-brand" />
                    Carry forward decisions on unchanged clauses (audited)
                  </label>
                  <Button variant="primary" loading={busy === 'apply'} disabled={!!nothingToDo} onClick={() => void apply()}>Apply to review queue</Button>
                  {nothingToDo && <span className="text-xs text-muted">Nothing left to apply.</span>}
                </div>
              ) : <Callout tone="neutral" title="Read-only for this role">Only the Compliance Officer can apply an amendment.</Callout>}
              {applied && (
                <Callout tone="ok" role="status" title="Applied">
                  {applied.actions_flagged} {plural(applied.actions_flagged, 'task', 'tasks')} flagged and {applied.carried_forward} {plural(applied.carried_forward, 'decision', 'decisions')} carried forward. Every change is in the audit log.{' '}
                  <Link to="/review" className="font-medium text-brand underline underline-offset-2">Open the review queue</Link>
                </Callout>
              )}
            </div>
          </Panel>

          {data.notes_error && <Callout tone="warn" title="AI notes unavailable">The AI is offline or rate-limited. The word-by-word comparison below is exact and does not depend on it.</Callout>}

          <section aria-labelledby={`${uid}-ch`}>
            <h2 id={`${uid}-ch`} className="mb-3 font-serif text-lg font-semibold">Changed clauses <span className="font-sans text-sm font-normal text-muted tabular-nums">({data.changed.length})</span></h2>
            <div className="space-y-3">
              {data.changed.map((c) => (
                <Panel key={c.new_id} as="article" className="p-4">
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className="font-semibold text-ink">{c.clause_id}</span>
                    {c.note && <Badge tone={IMPACT_TONE[c.note.impact]} dot>{c.note.impact[0].toUpperCase() + c.note.impact.slice(1)}</Badge>}
                    <span>match <span className="tabular-nums">{c.score.toFixed(2)}</span></span>
                    <span className="inline-flex items-center gap-1">earlier decision <StatusBadge status={c.old_status} /></span>
                  </div>
                  {c.note && <p className="mb-2 text-sm">{c.note.description} <span className="text-xs text-faint">(AI-generated)</span></p>}
                  <div className="rounded-lg border border-line bg-paper/60 px-3 py-2.5"><DiffText segs={c.diff} /></div>
                </Panel>
              ))}
              {!data.changed.length && <Panel><EmptyState icon="check" title="No clause changed wording" /></Panel>}
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel>
              <PanelHeader title="New clauses" aside={<span className="tabular-nums">{data.new_clauses.length}</span>} />
              <ul className="divide-y divide-line">
                {data.new_clauses.map((n) => (
                  <li key={n.id} className="px-4 py-2.5"><Link to={`/review?id=${n.id}`} className="text-sm font-medium hover:underline">{n.summary}</Link><div className="mt-0.5 text-xs text-faint">{n.clause_id}</div></li>
                ))}
                {!data.new_clauses.length && <li className="px-4 py-4 text-sm text-muted">None.</li>}
              </ul>
            </Panel>
            <Panel>
              <PanelHeader title="Withdrawn clauses" aside={<span className="tabular-nums">{data.withdrawn.length}</span>} />
              <ul className="divide-y divide-line">
                {data.withdrawn.map((w) => (
                  <li key={w.id} className="px-4 py-2.5">
                    <div className="text-sm font-medium">{w.summary}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-faint"><span>{w.clause_id}</span><StatusBadge status={w.status} />{w.has_action && <Badge tone="warn">Has a drafted task</Badge>}</div>
                  </li>
                ))}
                {!data.withdrawn.length && <li className="px-4 py-4 text-sm text-muted">None.</li>}
              </ul>
            </Panel>
          </div>
        </div>
      )}
    </div>
  )
}
