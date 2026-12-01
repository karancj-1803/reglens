import { useCallback, useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, authFetch, downloadFile, errorText, openFile } from '../api'
import { AiBadge, Badge, Button, Callout, EmptyState, Field, Icon, PageHeader, Panel, SectionLabel, Skeleton, Spinner, controlCls, cx, toast, useTitle } from '../ui'

type SummaryPoint = { text: string; clauses: string[] }
type Circ = {
  id: number
  title: string
  regulator: string
  issue_date: string | null
  page_count: number
  obligation_count: number
  analysed_count: number
  pending_count: number
  register_stale: boolean // the owner changed their register after this was analysed
  summary: SummaryPoint[] | null
}
type Note = { tone: 'info' | 'ok' | 'danger'; text: string }
type Step = 'process' | 'analyze' | 'summary'


function StepCell({ n, title, hint, done, running, children }: { n: number; title: string; hint: string; done: boolean; running: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex items-start gap-3">
        <span className={cx('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-rl-tag text-xs font-semibold',
          done ? 'bg-rl-covered text-rl-surface' : 'bg-rl-neutral-wash text-rl-muted')} aria-hidden="true">
          {running ? <Spinner className="h-3.5 w-3.5" /> : done ? <Icon name="check" className="h-3.5 w-3.5" /> : n}
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold leading-6">{title}{done && <span className="sr-only"> (done)</span>}</h3>
          <p className="mt-0.5 text-[13px] leading-relaxed text-rl-muted">{hint}</p>
        </div>
      </div>
      {/* Pushed to the bottom so the three action buttons sit on one line across the cells. */}
      <div className="mt-auto">{children}</div>
    </div>
  )
}

export default function Circulars() {
  useTitle('Circulars')
  const uid = useId()
  const [circs, setCircs] = useState<Circ[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState({ title: '', regulator: '', issue_date: '' })
  const [file, setFile] = useState<File | null>(null)
  const [range, setRange] = useState<Record<number, { from: string; to: string }>>({})
  const [busy, setBusy] = useState<string | null>(null) // "<id>:<step>" or "upload"
  const [confirmDelete, setConfirmDelete] = useState<Circ | null>(null)
  const [notes, setNotes] = useState<Record<number, Note>>({})
  const [uploadError, setUploadError] = useState('')

  const load = useCallback(() => {
    setLoadError('')
    api<Circ[]>('/circulars').then(setCircs).catch((e) => setLoadError(String(e).replace(/^Error: /, '')))
  }, [])
  useEffect(load, [load])

  const upload = async () => {
    if (!file) return
    setBusy('upload')
    setUploadError('')
    const fd = new FormData()
    fd.append('file', file)
    Object.entries(form).forEach(([k, v]) => fd.append(k, v))
    try {
      const res = await authFetch('/circulars', { method: 'POST', body: fd })
      if (!res.ok) throw new Error(await errorText(res))
      const j = (await res.json()) as { title: string; page_count: number }
      toast(`Loaded "${j.title}" (${j.page_count} pages). Run step 1 to extract its obligations.`, 'ok')
      setFile(null)
      setForm({ title: '', regulator: '', issue_date: '' })
      const input = document.getElementById(`${uid}-file`) as HTMLInputElement | null
      if (input) input.value = ''
      load()
    } catch (e) {
      setUploadError(String(e).replace(/^Error: /, ''))
    } finally { setBusy(null) }
  }

  const run = async (c: Circ, step: Step, reanalyze = false) => {
    setBusy(`${c.id}:${step}`)
    setNotes((n) => ({ ...n, [c.id]: { tone: 'info', text: 'Running. A large document can take a few minutes on the free LLM tier.' } }))
    let path = `/circulars/${c.id}/${step}`
    if (step === 'analyze' && reanalyze) path += '?reanalyze=true'
    if (step === 'process') {
      const r = range[c.id]
      const q = new URLSearchParams()
      if (r?.from) q.set('first_page', r.from)
      if (r?.to) q.set('last_page', r.to)
      if (q.size) path += `?${q}`
    }
    try {
      const res = await authFetch(path, { method: 'POST' })
      if (!res.ok) throw new Error(await errorText(res))
      const j = await res.json()
      const text = step === 'process'
        ? `Extracted ${j.new_obligations} new obligations (${j.low_confidence} flagged for careful review).`
        : step === 'analyze'
          ? `Analysed ${j.mapping.analysed}: ${j.mapping.gap} gaps, ${j.mapping.partial} partial, ${j.mapping.covered} covered. Drafted ${j.actions.drafted} actions.`
          : `Summary written (${j.summary.length} points).`
      setNotes((n) => ({ ...n, [c.id]: { tone: 'ok', text } }))
      load()
    } catch (e) {
      setNotes((n) => ({ ...n, [c.id]: { tone: 'danger', text: String(e).replace(/^Error: /, '') } }))
    } finally { setBusy(null) }
  }

  useEffect(() => {
    if (!confirmDelete) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && busy === null) setConfirmDelete(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirmDelete, busy])

  const remove = async (c: Circ) => {
    setBusy(`${c.id}:delete`)
    try {
      const res = await authFetch(`/circulars/${c.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(await errorText(res))
      setConfirmDelete(null)
      toast(`Removed "${c.title}".`, 'ok')
      load()
    } catch (e) {
      setConfirmDelete(null)
      setNotes((n) => ({ ...n, [c.id]: { tone: 'danger', text: String(e).replace(/^Error: /, '') } }))
    } finally { setBusy(null) }
  }

  return (
    <div className="fade-in mx-auto max-w-6xl">
      <PageHeader title="Circulars" description="Load a regulatory circular, extract its obligations with their clauses, then analyse the gaps against your controls." />

      <Panel className="mb-6">
        <div className="border-b border-rl-hairline px-5 py-4">
          <h2 className="text-sm font-semibold">Add a circular</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-rl-muted">Text-based PDFs only. Scanned PDFs are rejected because every obligation must be checkable against its quote.</p>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 p-5 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.4fr)_9rem_10.5rem_auto] lg:items-end">
          <Field label="PDF file" htmlFor={`${uid}-file`}>
            <input id={`${uid}-file`} type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className={cx(controlCls, 'cursor-pointer py-1.5 text-xs file:mr-3 file:cursor-pointer file:rounded-rl-tag file:border-0 file:bg-rl-neutral-wash file:px-2.5 file:py-1 file:text-xs file:font-medium file:text-rl-ink hover:file:bg-rl-hairline')} />
          </Field>
          <Field label="Title" htmlFor={`${uid}-title`}>
            <input id={`${uid}-title`} className={controlCls} value={form.title} placeholder="Defaults to the file name" onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <Field label="Regulator" htmlFor={`${uid}-reg`}>
            <input id={`${uid}-reg`} className={controlCls} value={form.regulator} placeholder="RBI, SEBI…" onChange={(e) => setForm({ ...form, regulator: e.target.value })} />
          </Field>
          <Field label="Issue date" htmlFor={`${uid}-date`}>
            <input id={`${uid}-date`} type="date" className={controlCls} value={form.issue_date} onChange={(e) => setForm({ ...form, issue_date: e.target.value })} />
          </Field>
          <Button variant="primary" icon="upload" loading={busy === 'upload'} disabled={!file} onClick={() => void upload()}>Upload</Button>
        </div>
        {uploadError && <div className="px-5 pb-5"><Callout tone="danger" title="Upload failed">{uploadError}</Callout></div>}
      </Panel>

      {loadError && <Callout tone="danger" title="Could not load circulars" action={<Button size="sm" onClick={load}>Retry</Button>}>{loadError}</Callout>}
      {!circs && !loadError && <div className="space-y-4"><Skeleton className="h-52 rounded-rl-panel" /><Skeleton className="h-52 rounded-rl-panel" /></div>}
      {circs && !circs.length && <Panel><EmptyState icon="file" title="No circulars yet">Upload a PDF above to begin.</EmptyState></Panel>}

      <div className="space-y-6">
        {circs?.map((c) => {
          const r = range[c.id] ?? { from: '', to: '' }
          const key = (s: Step) => `${c.id}:${s}`
          const note = notes[c.id]
          const analysed = c.obligation_count > 0 && c.analysed_count >= c.obligation_count
          return (
            <Panel key={c.id} as="article" aria-labelledby={`${uid}-c${c.id}`}>
              <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4 border-b border-rl-hairline px-5 py-4">
                <div className="min-w-0">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2">
                    <Badge tone="brand">{c.regulator || 'Regulator'}</Badge>
                    <span className="text-xs text-rl-muted">{c.page_count} pages{c.issue_date ? ` · issued ${c.issue_date}` : ''}</span>
                  </div>
                  <h2 id={`${uid}-c${c.id}`} className="text-lg font-semibold leading-snug">{c.title}</h2>
                </div>
                <div className="flex flex-wrap items-center gap-5">
                  <dl className="flex divide-x divide-rl-hairline">
                    {/* dt before dd so screen readers read "Pending review, 88"; flex-col-reverse keeps the number on top. */}
                    {[['Extracted', c.obligation_count], ['Analysed', c.analysed_count], ['Pending review', c.pending_count]].map(([label, n]) => (
                      <div key={label as string} className="flex min-w-[5.5rem] flex-col-reverse gap-1 px-5 first:pl-0 last:pr-0"><dt className="text-xs text-rl-muted">{label}</dt><dd className="data text-2xl font-semibold leading-none">{n}</dd></div>
                    ))}
                  </dl>
                  <Button size="sm" variant="danger-outline" icon="x" loading={busy === `${c.id}:delete`} disabled={busy !== null}
                    onClick={() => setConfirmDelete(c)}>
                    Remove
                  </Button>
                </div>
              </div>

              <div className="grid divide-y divide-rl-hairline md:grid-cols-3 md:divide-x md:divide-y-0">
                <StepCell n={1} title="Extract obligations" hint="Reads the PDF and pulls out each obligation with its clause, page and verbatim quote." done={c.obligation_count > 0} running={busy === key('process')}>
                  <div className="flex items-end gap-2">
                    <Field label="From page" htmlFor={`${uid}-f${c.id}`}>
                      <input id={`${uid}-f${c.id}`} inputMode="numeric" className={cx(controlCls, 'w-20')} placeholder="1" value={r.from} onChange={(e) => setRange({ ...range, [c.id]: { ...r, from: e.target.value.replace(/\D/g, '') } })} />
                    </Field>
                    <Field label="To page" htmlFor={`${uid}-t${c.id}`}>
                      <input id={`${uid}-t${c.id}`} inputMode="numeric" className={cx(controlCls, 'w-20')} placeholder={String(c.page_count)} value={r.to} onChange={(e) => setRange({ ...range, [c.id]: { ...r, to: e.target.value.replace(/\D/g, '') } })} />
                    </Field>
                    <Button variant={c.obligation_count > 0 ? 'secondary' : 'primary'} loading={busy === key('process')} disabled={busy !== null} onClick={() => void run(c, 'process')}>
                      {c.obligation_count > 0 ? 'Run again' : 'Extract'}
                    </Button>
                  </div>
                </StepCell>
                <StepCell n={2} title="Analyse gaps and draft actions" hint="Maps each obligation to a control, labels Covered, Partial or Gap, rates severity and drafts tasks." done={analysed} running={busy === key('analyze')}>
                  <div><Button variant={analysed ? 'secondary' : 'primary'} loading={busy === key('analyze')} disabled={busy !== null || c.obligation_count === 0} onClick={() => void run(c, 'analyze')}>
                    {analysed ? 'Run again' : 'Analyse'}</Button></div>
                </StepCell>
                <StepCell n={3} title="Summarise" hint="A short plain-language summary that cites the clauses it relies on." done={!!c.summary?.length} running={busy === key('summary')}>
                  <div><Button variant={c.summary?.length ? 'secondary' : 'primary'} loading={busy === key('summary')} disabled={busy !== null || c.obligation_count === 0} onClick={() => void run(c, 'summary')}>
                    {c.summary?.length ? 'Regenerate' : 'Summarise'}</Button></div>
                </StepCell>
              </div>

              {c.register_stale && (
                <div className="border-t border-rl-hairline px-5 py-4">
                  <Callout tone="warn" title="Your register changed after this was analysed"
                    action={<Button size="sm" disabled={busy !== null} loading={busy === key('analyze')} onClick={() => void run(c, 'analyze', true)}>Re-analyse pending</Button>}>
                    The mappings may not reflect your current policies and controls. Re-analysing redoes only findings still pending; approved findings and your overrides are left as they are.
                  </Callout>
                </div>
              )}
              {note && <div className="border-t border-rl-hairline px-5 py-4" role="status"><Callout tone={note.tone}>{note.text}</Callout></div>}

              {c.summary && c.summary.length > 0 && (
                <div className="border-t border-rl-hairline px-5 py-5">
                  <div className="mb-3 flex flex-wrap items-center gap-2"><SectionLabel>What changes for us</SectionLabel><AiBadge /></div>
                  <ul className="space-y-3 text-sm leading-relaxed">
                    {c.summary.map((p, i) => (
                      <li key={i} className="flex gap-2.5">
                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-rl-accent" aria-hidden="true" />
                        <div>{p.text}{' '}{p.clauses.map((cl) => <span key={cl} className="mr-1 inline-block rounded-rl-tag bg-rl-canvas px-1.5 py-0.5 align-baseline font-mono text-xs text-rl-muted ring-1 ring-inset ring-rl-hairline">{cl}</span>)}</div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {c.analysed_count > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rl-hairline px-5 py-3.5">
                  <div className="min-w-0 flex-1 basis-64">
                    <h3 className="text-sm font-semibold">Executive briefing</h3>
                    <p className="text-[13px] text-rl-muted">Two pages for the CRO or a Board committee. Covers only findings the officer has approved or edited{c.pending_count > 0 ? `; ${c.pending_count} pending are left out` : ''}.</p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" icon="file" onClick={() => openFile(`/circulars/${c.id}/briefing`).catch(() => toast('Could not open the briefing.', 'danger'))}>View or print</Button>
                    <Button size="sm" variant="secondary" icon="download" onClick={() => downloadFile(`/circulars/${c.id}/briefing?format=md`, `reglens_briefing_${c.id}.md`).catch(() => toast('Could not download the briefing.', 'danger'))}>Markdown</Button>
                  </div>
                </div>
              )}
              {c.pending_count > 0 && (
                <div className="border-t border-rl-hairline px-5 py-3.5 text-sm">
                  <Link to="/review" className="inline-flex items-center gap-1 font-medium text-rl-accent hover:underline">Review {c.pending_count} pending findings<Icon name="chevron" className="h-3.5 w-3.5" /></Link>
                </div>
              )}
            </Panel>
          )
        })}
      </div>

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => { if (busy === null) setConfirmDelete(null) }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-del-title`}
            className="w-full max-w-md rounded-rl-panel border border-rl-divider bg-rl-surface p-5 shadow-rl-overlay"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id={`${uid}-del-title`} className="text-base font-semibold text-rl-ink">Remove circular</h2>
              <button
                type="button"
                aria-label="Close"
                disabled={busy !== null}
                onClick={() => setConfirmDelete(null)}
                className="rounded-rl-tag p-1 text-rl-muted hover:bg-rl-neutral-wash hover:text-rl-ink disabled:opacity-50"
              >
                <Icon name="x" className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-rl-muted">
              Remove <span className="font-medium text-rl-ink">“{confirmDelete.title}”</span>? This permanently deletes the uploaded PDF and all extracted obligations, mappings, and actions for it.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="secondary" disabled={busy !== null} onClick={() => setConfirmDelete(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={busy === `${confirmDelete.id}:delete`}
                disabled={busy !== null}
                onClick={() => void remove(confirmDelete)}
              >
                Remove circular
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
