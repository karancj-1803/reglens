import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { api, authFetch, errorText, getRole } from '../api'
import { Badge, Button, Callout, EmptyState, Field, PageHeader, Panel, Select, Skeleton, controlCls, cx, toast, useTitle } from '../ui'

type Policy = { id: number; title: string; section: string; text: string; control_count: number }
type Control = { id: number; name: string; description: string; owner: string; system: string; policy_id: number | null }
type Reg = { using: 'own' | 'sample'; policies: Policy[]; controls: Control[] }
type ImportResult = { added: number; skipped: number; warnings: string[] }
type Tab = 'controls' | 'policies'

const NONE = 'none'
// api() throws "<status> <body>"; FastAPI bodies are {"detail": "..."}. Show only the detail.
const msg = (e: unknown) => String(e).replace(/^Error: /, '').replace(/^\d+ /, '').replace(/^\{"detail":"(.*)"\}$/, '$1')

function ControlForm({ initial, policies, busy, onSave, onCancel }: {
  initial?: Control; policies: Policy[]; busy: boolean; onSave: (v: Record<string, unknown>) => void; onCancel: () => void
}) {
  const uid = useId()
  const [v, setV] = useState({ name: initial?.name ?? '', description: initial?.description ?? '', owner: initial?.owner ?? '', system: initial?.system ?? '', policy: initial?.policy_id ? String(initial.policy_id) : NONE })
  const ready = v.name.trim() && v.description.trim() && v.owner.trim()
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (ready) onSave({ name: v.name, description: v.description, owner: v.owner, system: v.system, policy_id: v.policy === NONE ? null : Number(v.policy) }) }}>
      <Field label="Control name" htmlFor={`${uid}-n`}><input id={`${uid}-n`} autoFocus className={controlCls} maxLength={200} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      <Field label="Owner (department)" htmlFor={`${uid}-o`}><input id={`${uid}-o`} className={controlCls} maxLength={100} value={v.owner} placeholder="IT Security" onChange={(e) => setV({ ...v, owner: e.target.value })} /></Field>
      <div className="sm:col-span-2"><Field label="What the control does" htmlFor={`${uid}-d`} hint="Write it the way the regulator would test it: who, what, how often.">
        <textarea id={`${uid}-d`} rows={2} maxLength={4000} className={cx(controlCls, 'h-auto py-1.5')} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field></div>
      <Field label="System (optional)" htmlFor={`${uid}-s`}><input id={`${uid}-s`} className={controlCls} maxLength={100} value={v.system} onChange={(e) => setV({ ...v, system: e.target.value })} /></Field>
      <div className="grid gap-1"><span className="text-xs font-medium text-rl-muted">Implements policy section</span>
        <Select ariaLabel="Policy section" value={v.policy} onChange={(p) => setV({ ...v, policy: p })}
          options={[{ value: NONE, label: 'No policy link' }, ...policies.map((p) => ({ value: String(p.id), label: `${p.title}: ${p.section}` }))]} /></div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" loading={busy} disabled={!ready}>{initial ? 'Save control' : 'Add control'}</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

function PolicyForm({ initial, busy, onSave, onCancel }: { initial?: Policy; busy: boolean; onSave: (v: Record<string, unknown>) => void; onCancel: () => void }) {
  const uid = useId()
  const [v, setV] = useState({ title: initial?.title ?? '', section: initial?.section ?? '', text: initial?.text ?? '' })
  const ready = v.title.trim() && v.section.trim() && v.text.trim()
  return (
    <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (ready) onSave(v) }}>
      <Field label="Policy title" htmlFor={`${uid}-t`}><input id={`${uid}-t`} autoFocus className={controlCls} maxLength={200} value={v.title} placeholder="Information Security Policy" onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
      <Field label="Section" htmlFor={`${uid}-s`}><input id={`${uid}-s`} className={controlCls} maxLength={100} value={v.section} placeholder="IS-2 Access Control" onChange={(e) => setV({ ...v, section: e.target.value })} /></Field>
      <div className="sm:col-span-2"><Field label="Policy text" htmlFor={`${uid}-x`} hint="The wording as approved. The chatbot answers only from this text.">
        <textarea id={`${uid}-x`} rows={4} maxLength={20000} className={cx(controlCls, 'h-auto py-1.5')} value={v.text} onChange={(e) => setV({ ...v, text: e.target.value })} /></Field></div>
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" variant="primary" loading={busy} disabled={!ready}>{initial ? 'Save section' : 'Add section'}</Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

function RowActions({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  return (
    <div className="flex gap-1 md:justify-end">
      <Button size="sm" variant="ghost" icon="pencil" onClick={onEdit}>Edit</Button>
      <Button size="sm" variant="ghost" icon="x" onClick={onDelete}>Delete</Button>
    </div>
  )
}

export default function Register() {
  useTitle('Register')
  const [reg, setReg] = useState<Reg | null>(null)
  const [err, setErr] = useState('')
  const [tab, setTab] = useState<Tab>('controls')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [result, setResult] = useState<ImportResult | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const isOfficer = getRole() === 'officer'

  const load = useCallback(() => {
    setErr('')
    api<Reg>('/register').then(setReg).catch((e) => setErr(msg(e)))
  }, [])
  useEffect(load, [load])
  useEffect(() => { setAdding(false); setEditing(null); setResult(null); setQ('') }, [tab])

  const policyName = useMemo(() => new Map((reg?.policies ?? []).map((p) => [p.id, `${p.title}: ${p.section}`])), [reg])
  const match = (s: string[]) => !q.trim() || s.join(' ').toLowerCase().includes(q.trim().toLowerCase())
  const controls = (reg?.controls ?? []).filter((c) => match([c.name, c.description, c.owner, c.system]))
  const policies = (reg?.policies ?? []).filter((p) => match([p.title, p.section, p.text]))

  const send = async (path: string, method: string, body: unknown, done: string) => {
    setBusy(true)
    try {
      await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) })
      toast(done, 'ok')
      setAdding(false)
      setEditing(null)
      load()
    } catch (e) { toast(msg(e), 'danger') } finally { setBusy(false) }
  }

  const copySample = () => void send('/register/copy-sample', 'POST', undefined, 'Sample copied. This register is now yours to edit.')
  const remove = (kind: Tab, id: number, label: string) => {
    if (!window.confirm(`Delete "${label}" from your register? This is written to the audit log.`)) return
    void send(`/register/${kind}/${id}`, 'DELETE', undefined, 'Deleted. Written to the audit log.')
  }

  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy(true)
    setResult(null)
    const fd = new FormData()
    fd.append('kind', tab)
    fd.append('file', file)
    try {
      const res = await authFetch('/register/import', { method: 'POST', body: fd })
      if (!res.ok) throw new Error(await errorText(res))
      const r = (await res.json()) as ImportResult
      setResult(r)
      if (r.added) { toast(`Imported ${r.added} ${tab === 'controls' ? 'control' : 'policy section'}${r.added === 1 ? '' : 's'}. Written to the audit log.`, 'ok'); load() }
    } catch (e) { toast(msg(e), 'danger') } finally { setBusy(false); if (fileRef.current) fileRef.current.value = '' }
  }

  const sample = reg?.using === 'sample'
  const canEdit = isOfficer && !sample // sample rows are shared: edit a copy, or add your own

  return (
    <div className="fade-in mx-auto max-w-6xl">
      <PageHeader title="Register" description="The policies and controls your circulars are analysed against, and the policy chatbot answers from. Each user has a private register." />

      {err && <div className="mb-4"><Callout tone="danger" title="Could not load the register" action={<Button size="sm" onClick={load}>Retry</Button>}>{err}</Callout></div>}
      {!reg && !err && <div className="space-y-3" aria-busy="true"><span className="sr-only">Loading</span><Skeleton className="h-16" /><Skeleton className="h-64" /></div>}

      {reg && sample && (
        <div className="mb-4">
          <Callout tone="info" title="You are using the shared sample register"
            action={isOfficer ? <Button size="sm" variant="primary" loading={busy} onClick={copySample}>Copy the sample to edit</Button> : undefined}>
            It is example data, so findings are mapped to controls that are not yours. {isOfficer
              ? 'Copy it and edit it, or add your own entries: your first entry starts a register that replaces the sample for your analyses.'
              : 'Only a Compliance Officer can set up a register.'}
          </Callout>
        </div>
      )}

      {reg && (
        <Panel>
          <div className="flex flex-wrap items-center gap-3 border-b border-rl-hairline px-4 py-3">
            <div role="tablist" aria-label="Register sections" className="flex gap-1">
              {(['controls', 'policies'] as const).map((t) => (
                <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                  className={cx('h-8 rounded-rl-panel px-3 text-sm font-medium transition-colors duration-150', tab === t ? 'bg-rl-neutral-wash text-rl-ink' : 'text-rl-muted hover:text-rl-ink')}>
                  {t === 'controls' ? 'Controls' : 'Policies'} <span className="tabular-nums text-rl-muted">{t === 'controls' ? reg.controls.length : reg.policies.length}</span>
                </button>
              ))}
            </div>
            {!sample && <Badge tone="ok" dot>Your register</Badge>}
            <label className="sr-only" htmlFor="reg-search">Filter {tab}</label>
            <input id="reg-search" className={cx(controlCls, 'ml-auto w-full sm:w-56')} placeholder={`Filter ${tab}`} value={q} onChange={(e) => setQ(e.target.value)} />
            {isOfficer && (
              <div className="flex gap-2">
                <Button size="sm" icon="plus" onClick={() => { setAdding(true); setEditing(null) }}>Add</Button>
                <Button size="sm" icon="upload" loading={busy} onClick={() => fileRef.current?.click()}>Import</Button>
                <input ref={fileRef} type="file" className="sr-only" tabIndex={-1} aria-label={`Import ${tab} file`}
                  accept={tab === 'controls' ? '.csv,.xlsx' : '.md,.txt,.csv,.xlsx'} onChange={(e) => void upload(e.target.files?.[0])} />
              </div>
            )}
          </div>

          {isOfficer && (
            <p className="border-b border-rl-hairline px-4 py-2 text-xs text-rl-muted">
              {tab === 'controls'
                ? 'Import a .csv or .xlsx with columns name, description, owner, and optionally system and policy_section. Existing names are skipped.'
                : 'Import a .md or .txt handbook ("# Policy title", "## Section"), or a .csv/.xlsx with columns title, section, text. Existing sections are skipped.'}
            </p>
          )}

          {result && (
            <div className="border-b border-rl-hairline p-4" role="status">
              <Callout tone={result.added ? 'ok' : 'info'} title={`${result.added} added, ${result.skipped} skipped`}>
                {result.warnings.length > 0 ? <ul className="list-disc pl-4 text-xs">{result.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul> : 'No problems found.'}
              </Callout>
            </div>
          )}

          {adding && (
            <div className="border-b border-rl-hairline bg-rl-canvas/60 p-4">
              {sample && <p className="mb-3 text-xs text-rl-muted">This starts your own register with only this entry. To keep the sample's entries, copy it first.</p>}
              {tab === 'controls'
                ? <ControlForm policies={sample ? [] : reg.policies} busy={busy} onCancel={() => setAdding(false)} onSave={(v) => void send('/register/controls', 'POST', v, 'Control added. Written to the audit log.')} />
                : <PolicyForm busy={busy} onCancel={() => setAdding(false)} onSave={(v) => void send('/register/policies', 'POST', v, 'Policy section added. Written to the audit log.')} />}
            </div>
          )}

          {tab === 'controls' && (
            <ul aria-label="Controls">
              {controls.map((c) => (
                <li key={c.id} className="border-b border-rl-hairline px-4 py-3 last:border-b-0">
                  {editing === c.id ? (
                    <ControlForm initial={c} policies={reg.policies} busy={busy} onCancel={() => setEditing(null)} onSave={(v) => void send(`/register/controls/${c.id}`, 'PATCH', v, 'Control saved. Written to the audit log.')} />
                  ) : (
                    <div className="grid gap-x-4 gap-y-1 md:grid-cols-[minmax(0,1fr)_9rem_14rem_auto] md:items-start">
                      <div className="min-w-0"><p className="text-[13px] font-medium">{c.name}</p><p className="mt-0.5 text-xs leading-relaxed text-rl-muted">{c.description}</p></div>
                      <p className="text-sm">{c.owner}{c.system && <span className="block text-xs text-rl-muted">{c.system}</span>}</p>
                      <p className="text-xs text-rl-muted">{c.policy_id ? policyName.get(c.policy_id) : 'No policy link'}</p>
                      {canEdit && <RowActions onEdit={() => { setEditing(c.id); setAdding(false) }} onDelete={() => remove('controls', c.id, c.name)} />}
                    </div>
                  )}
                </li>
              ))}
              {!controls.length && <li><EmptyState icon="inbox" title={q ? 'No controls match' : 'No controls yet'}>{q ? 'Try a different filter.' : 'Add a control or import your control register.'}</EmptyState></li>}
            </ul>
          )}

          {tab === 'policies' && (
            <ul aria-label="Policies">
              {policies.map((p) => (
                <li key={p.id} className="border-b border-rl-hairline px-4 py-3 last:border-b-0">
                  {editing === p.id ? (
                    <PolicyForm initial={p} busy={busy} onCancel={() => setEditing(null)} onSave={(v) => void send(`/register/policies/${p.id}`, 'PATCH', v, 'Policy section saved. Written to the audit log.')} />
                  ) : (
                    <div className="grid gap-x-4 gap-y-1 md:grid-cols-[minmax(0,1fr)_8rem_auto] md:items-start">
                      <div className="min-w-0">
                        <p className="text-[13px] font-medium">{p.title} <span className="font-normal text-rl-muted">· {p.section}</span></p>
                        <p className="mt-0.5 line-clamp-3 text-xs leading-relaxed text-rl-muted">{p.text}</p>
                      </div>
                      <p className="text-xs tabular-nums text-rl-muted">{p.control_count} control{p.control_count === 1 ? '' : 's'}</p>
                      {canEdit && <RowActions onEdit={() => { setEditing(p.id); setAdding(false) }} onDelete={() => remove('policies', p.id, `${p.title}: ${p.section}`)} />}
                    </div>
                  )}
                </li>
              ))}
              {!policies.length && <li><EmptyState icon="file" title={q ? 'No policies match' : 'No policies yet'}>{q ? 'Try a different filter.' : 'Add a policy section or import your handbook.'}</EmptyState></li>}
            </ul>
          )}
        </Panel>
      )}
    </div>
  )
}
