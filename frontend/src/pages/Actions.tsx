import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getRole } from '../api'
import { Badge, Button, Callout, EmptyState, Icon, PageHeader, Panel, Select, Skeleton, controlCls, cx, toast, useTitle, type Tone } from '../ui'

type State = 'open' | 'in_progress' | 'done' | 'needs_rereview'
type Task = {
  id: number
  obligation_id: number
  title: string
  owner: string
  draft_update: string
  due_date: string | null
  state: State
  notes: string
  overdue: boolean
  clause_id: string
  summary: string
  severity: 'high' | 'medium' | 'low' | null
  coverage: 'covered' | 'partial' | 'gap' | null
  circular: { id: number; title: string; regulator: string } | null
}

const STATE_LABEL: Record<State, string> = { open: 'Open', in_progress: 'In progress', done: 'Done', needs_rereview: 'Needs re-review' }
const STATE_TONE: Record<State, Tone> = { open: 'neutral', in_progress: 'info', done: 'ok', needs_rereview: 'warn' }
const STRIPE = { high: 'border-l-rl-gap', medium: 'border-l-rl-partial', low: 'border-l-rl-divider' } as const
// api() throws "<status> <body>" and FastAPI bodies are {"detail": "..."}; show only the detail.
const errText = (e: unknown) => String(e).replace(/^Error: /, '').replace(/^\d+ /, '').replace(/^\{"detail":"(.*)"\}$/, '$1')

function TaskRow({ t, canEdit, isOfficer, onChange }: { t: Task; canEdit: boolean; isOfficer: boolean; onChange: (t: Task) => void }) {
  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState(t.notes)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setNotes(t.notes) }, [t.notes])

  const patch = async (body: { state?: string; notes?: string }, done: string) => {
    setBusy(true)
    try {
      onChange(await api<Task>(`/actions/${t.id}`, { method: 'PATCH', body: JSON.stringify(body) }))
      toast(done, 'ok')
    } catch (e) { toast(errText(e), 'danger') } finally { setBusy(false) }
  }

  // A re-review flag can only be cleared by the officer; everyone else sees it as a fixed state.
  const stateLocked = !canEdit || (t.state === 'needs_rereview' && !isOfficer)
  const options: { value: string; label: string }[] = (['open', 'in_progress', 'done'] as const).map((v) => ({ value: v, label: STATE_LABEL[v] }))
  if (t.state === 'needs_rereview') options.unshift({ value: 'needs_rereview', label: STATE_LABEL.needs_rereview })
  const panelId = `task-${t.id}`

  return (
    <li className={cx('border-b border-rl-hairline border-l-[3px] last:border-b-0', t.severity ? STRIPE[t.severity] : 'border-l-rl-divider')}>
      <div className="grid gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_9rem_8rem_10.5rem] md:items-center">
        <div className="min-w-0">
          <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)}
            className="flex w-full items-start gap-1.5 text-left">
            <Icon name="chevron" className={cx('mt-1 h-3.5 w-3.5 shrink-0 text-rl-muted transition-transform duration-150', open && 'rotate-90')} />
            <span className={cx('text-[13px] font-medium leading-snug', t.state === 'done' && 'text-rl-muted line-through decoration-rl-muted/50')}>{t.title}</span>
          </button>
          <p className="mt-1 truncate pl-5 text-xs text-rl-muted">
            {t.circular?.regulator} · {t.clause_id}{t.severity && <> · <span className="capitalize">{t.severity}</span> severity</>}
          </p>
        </div>
        <p className="pl-5 text-sm md:pl-0"><span className="mr-1.5 text-xs text-rl-muted md:hidden">Owner</span>{t.owner}</p>
        <p className="pl-5 text-sm tabular-nums md:pl-0">
          <span className="mr-1.5 text-xs text-rl-muted md:hidden">Due</span>
          {t.due_date ?? <span className="text-rl-muted">No date</span>}
          {t.overdue && <Badge tone="danger" className="ml-1.5">Overdue</Badge>}
        </p>
        <div className="pl-5 md:pl-0">
          {stateLocked
            ? <Badge tone={STATE_TONE[t.state]} dot>{STATE_LABEL[t.state]}</Badge>
            : <Select size="sm" ariaLabel={`Status of ${t.title}`} value={t.state} options={options} disabled={busy}
                onChange={(v) => { if (v !== t.state) void patch({ state: v }, `Marked ${STATE_LABEL[v as State].toLowerCase()}. Written to the audit log.`) }} />}
        </div>
      </div>

      {open && (
        <div id={panelId} className="fade-in space-y-3 border-t border-rl-hairline bg-rl-canvas/60 px-4 py-3 pl-9">
          {t.state === 'needs_rereview' && (
            <Callout tone="warn" title="Needs re-review">The clause this task rests on was changed or withdrawn in an amendment. {isOfficer ? 'Set a status once you have checked it.' : 'The Compliance Officer clears this flag.'}</Callout>
          )}
          <p className="text-sm text-rl-ink/85">{t.summary}</p>
          <div>
            <h3 className="mb-1 text-xs font-medium text-rl-muted">Drafted update (AI-proposed)</h3>
            <pre className="whitespace-pre-wrap rounded-rl-panel border border-rl-hairline bg-rl-surface p-3 font-mono text-xs leading-relaxed">{t.draft_update}</pre>
          </div>
          <div className="grid gap-1">
            <label htmlFor={`notes-${t.id}`} className="text-xs font-medium text-rl-muted">Implementation notes</label>
            <textarea id={`notes-${t.id}`} rows={3} maxLength={2000} readOnly={!canEdit} value={notes} onChange={(e) => setNotes(e.target.value)}
              placeholder={canEdit ? 'What was changed, where, and the evidence' : 'No notes yet'} className={cx(controlCls, 'h-auto py-1.5')} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && <Button size="sm" variant="primary" loading={busy} disabled={notes.trim() === t.notes.trim()}
              onClick={() => void patch({ notes }, 'Notes saved. Written to the audit log.')}>Save notes</Button>}
            <Link to={`/review?id=${t.obligation_id}`} className="text-xs font-medium text-rl-muted underline-offset-2 hover:text-rl-ink hover:underline">Open the finding</Link>
          </div>
        </div>
      )}
    </li>
  )
}

export default function Actions() {
  useTitle('Actions')
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [err, setErr] = useState('')
  const [f, setF] = useState({ owner: 'all', state: 'active', circular: 'all' })
  const role = getRole()
  const canEdit = role === 'officer' || role === 'control_owner'

  const load = useCallback(() => {
    setErr('')
    api<Task[]>('/actions').then(setTasks).catch((e) => setErr(errText(e)))
  }, [])
  useEffect(load, [load])

  const replace = (t: Task) => setTasks((cur) => cur && cur.map((x) => (x.id === t.id ? t : x)))
  const owners = useMemo(() => [...new Set((tasks ?? []).map((t) => t.owner))].sort(), [tasks])
  const circs = useMemo(() => {
    const m = new Map<number, string>()
    ;(tasks ?? []).forEach((t) => t.circular && m.set(t.circular.id, `${t.circular.regulator}: ${t.circular.title.slice(0, 26)}`))
    return [...m]
  }, [tasks])
  const shown = useMemo(() => (tasks ?? []).filter((t) =>
    (f.owner === 'all' || t.owner === f.owner) &&
    (f.circular === 'all' || String(t.circular?.id) === f.circular) &&
    (f.state === 'all' ? true : f.state === 'active' ? t.state !== 'done' : t.state === f.state)), [tasks, f])
  const count = (s: State) => (tasks ?? []).filter((t) => t.state === s && (f.owner === 'all' || t.owner === f.owner)).length
  const overdue = (tasks ?? []).filter((t) => t.overdue && (f.owner === 'all' || t.owner === f.owner)).length

  return (
    <div className="fade-in">
      <PageHeader title="Actions"
        description="Tasks from findings the Compliance Officer has approved or edited. Control owners move them forward and record what was implemented." />

      {!canEdit && <div className="mb-4"><Callout tone="neutral" title="Read-only for this role">Only a Compliance Officer or a Control Owner can update tasks.</Callout></div>}
      {err && <div className="mb-4"><Callout tone="danger" title="Could not load actions" action={<Button size="sm" onClick={load}>Retry</Button>}>{err}</Callout></div>}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Select size="sm" ariaLabel="Owner" className="w-48" value={f.owner} onChange={(v) => setF({ ...f, owner: v })}
          options={[{ value: 'all', label: 'All owners' }, ...owners.map((o) => ({ value: o, label: o }))]} />
        <Select size="sm" ariaLabel="Status" className="w-44" value={f.state} onChange={(v) => setF({ ...f, state: v })} options={[
          { value: 'active', label: 'Not done' }, { value: 'open', label: 'Open' }, { value: 'in_progress', label: 'In progress' },
          { value: 'needs_rereview', label: 'Needs re-review' }, { value: 'done', label: 'Done' }, { value: 'all', label: 'All statuses' }]} />
        <Select size="sm" ariaLabel="Circular" className="w-56" value={f.circular} onChange={(v) => setF({ ...f, circular: v })}
          options={[{ value: 'all', label: 'All circulars' }, ...circs.map(([id, label]) => ({ value: String(id), label }))]} />
        {tasks && (
          <p className="ml-auto text-xs tabular-nums text-rl-muted" aria-live="polite">
            {count('open')} open · {count('in_progress')} in progress · {count('needs_rereview')} re-review · {count('done')} done
            {overdue > 0 && <span className="font-medium text-rl-gap"> · {overdue} overdue</span>}
          </p>
        )}
      </div>

      <Panel aria-label="Action items">
        <div className="hidden grid-cols-[minmax(0,1fr)_9rem_8rem_10.5rem] gap-x-4 border-b border-rl-hairline px-4 py-2 pl-[1.625rem] text-xs font-medium text-rl-muted md:grid">
          <span>Task</span><span>Owner</span><span>Due</span><span>Status</span>
        </div>
        {tasks === null && !err && (
          <div className="space-y-3 p-4" aria-busy="true"><span className="sr-only">Loading</span>{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div>
        )}
        {tasks && shown.length > 0 && <ul>{shown.map((t) => <TaskRow key={t.id} t={t} canEdit={canEdit} isOfficer={role === 'officer'} onChange={replace} />)}</ul>}
        {tasks && !shown.length && (
          <EmptyState icon={tasks.length ? 'check' : 'inbox'} title={tasks.length ? 'Nothing in this view' : 'No action items yet'}>
            {tasks.length
              ? 'No tasks match these filters.'
              : 'Tasks appear here once the Compliance Officer approves or edits a finding that needs work. Gaps and partial coverage get a drafted task.'}
          </EmptyState>
        )}
      </Panel>
    </div>
  )
}
