import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, getRole } from '../api'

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
  summary: SummaryPoint[] | null
}
type Note = { ok: boolean; text: string }

async function detail(res: Response): Promise<string> {
  const body = await res.text()
  try { return (JSON.parse(body) as { detail?: string }).detail ?? body } catch { return body }
}

function Step({ n, label, hint, done, busy, disabled, onClick }: {
  n: number; label: string; hint: string; done: boolean; busy: boolean; disabled: boolean; onClick: () => void
}) {
  return (
    <button onClick={onClick} disabled={disabled || busy} title={hint}
      className={`rounded border px-3 py-1.5 text-sm disabled:opacity-50 ${done ? 'border-green-300 bg-green-50 text-green-800' : 'bg-white hover:bg-slate-50'}`}>
      {busy ? 'Working…' : `${n}. ${label}`}{done && !busy ? ' ✓' : ''}
    </button>
  )
}

export default function Circulars() {
  const [circs, setCircs] = useState<Circ[]>([])
  const [form, setForm] = useState({ title: '', regulator: '', issue_date: '' })
  const [file, setFile] = useState<File | null>(null)
  const [range, setRange] = useState<Record<number, { from: string; to: string }>>({})
  const [busy, setBusy] = useState<string | null>(null) // "<id>:<step>"
  const [notes, setNotes] = useState<Record<number, Note>>({})
  const [uploadNote, setUploadNote] = useState<Note | null>(null)

  const load = useCallback(() => { api<Circ[]>('/circulars').then(setCircs).catch((e) => setUploadNote({ ok: false, text: String(e) })) }, [])
  useEffect(load, [load])

  const upload = async () => {
    if (!file) return
    setBusy('upload')
    setUploadNote(null)
    const fd = new FormData()
    fd.append('file', file)
    Object.entries(form).forEach(([k, v]) => fd.append(k, v))
    try {
      const res = await fetch('/api/circulars', { method: 'POST', body: fd, headers: { 'X-Role': getRole() } })
      if (!res.ok) throw new Error(await detail(res))
      const j = (await res.json()) as { title: string; page_count: number }
      setUploadNote({ ok: true, text: `Loaded "${j.title}" (${j.page_count} pages). Run step 1 to extract obligations.` })
      setFile(null)
      setForm({ title: '', regulator: '', issue_date: '' })
      load()
    } catch (e) {
      setUploadNote({ ok: false, text: String(e).replace(/^Error: /, '') })
    } finally { setBusy(null) }
  }

  const run = async (c: Circ, step: 'process' | 'analyze' | 'summary') => {
    setBusy(`${c.id}:${step}`)
    setNotes((n) => ({ ...n, [c.id]: { ok: true, text: 'Running. A large document can take a few minutes on the free LLM tier…' } }))
    let path = `/circulars/${c.id}/${step}`
    if (step === 'process') {
      const r = range[c.id]
      const q = new URLSearchParams()
      if (r?.from) q.set('first_page', r.from)
      if (r?.to) q.set('last_page', r.to)
      if (q.size) path += `?${q}`
    }
    try {
      const res = await fetch(`/api${path}`, { method: 'POST', headers: { 'X-Role': getRole() } })
      if (!res.ok) throw new Error(await detail(res))
      const j = await res.json()
      const text = step === 'process'
        ? `Extracted ${j.new_obligations} new obligations (${j.low_confidence} flagged for careful review).`
        : step === 'analyze'
          ? `Analysed ${j.mapping.analysed}: ${j.mapping.gap} gaps, ${j.mapping.partial} partial, ${j.mapping.covered} covered. Drafted ${j.actions.drafted} actions.`
          : `Summary written (${j.summary.length} points).`
      setNotes((n) => ({ ...n, [c.id]: { ok: true, text } }))
      load()
    } catch (e) {
      setNotes((n) => ({ ...n, [c.id]: { ok: false, text: String(e).replace(/^Error: /, '') } }))
    } finally { setBusy(null) }
  }

  const input = 'rounded border bg-white px-2 py-1 text-sm'
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-semibold">Circulars</h1>

      <section className="rounded border bg-white p-4">
        <h2 className="mb-2 text-sm font-semibold">Add a circular (text-based PDF)</h2>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-slate-600">PDF file
            <input type="file" accept="application/pdf" className={`${input} block`} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <label className="text-xs text-slate-600">Title
            <input className={`${input} block w-64`} value={form.title} placeholder="Defaults to the file name" onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="text-xs text-slate-600">Regulator
            <input className={`${input} block w-28`} value={form.regulator} placeholder="RBI, SEBI…" onChange={(e) => setForm({ ...form, regulator: e.target.value })} />
          </label>
          <label className="text-xs text-slate-600">Issue date
            <input type="date" className={`${input} block`} value={form.issue_date} onChange={(e) => setForm({ ...form, issue_date: e.target.value })} />
          </label>
          <button onClick={() => void upload()} disabled={!file || busy === 'upload'} className="rounded bg-indigo-600 px-3 py-1.5 text-sm text-white disabled:opacity-50">
            {busy === 'upload' ? 'Uploading…' : 'Upload'}
          </button>
        </div>
        {uploadNote && <p className={`mt-2 text-sm ${uploadNote.ok ? 'text-green-700' : 'text-red-700'}`} role="status">{uploadNote.text}</p>}
        <p className="mt-2 text-xs text-slate-500">Scanned PDFs are rejected: the text must be selectable so every obligation can be checked against its quote.</p>
      </section>

      {circs.map((c) => {
        const r = range[c.id] ?? { from: '', to: '' }
        const key = (s: string) => `${c.id}:${s}`
        const note = notes[c.id]
        return (
          <section key={c.id} className="rounded border bg-white p-4">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h2 className="text-base font-semibold">{c.title}</h2>
              <span className="text-sm text-slate-500">{c.regulator}{c.issue_date ? ` · ${c.issue_date}` : ''} · {c.page_count} pages</span>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              {c.obligation_count} obligations extracted · {c.analysed_count} analysed · <Link to="/review" className="text-indigo-700 hover:underline">{c.pending_count} pending review</Link>
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Step n={1} label="Extract obligations" hint="Reads the PDF and extracts obligations with clause, page and verbatim quote"
                done={c.obligation_count > 0} busy={busy === key('process')} disabled={busy !== null} onClick={() => void run(c, 'process')} />
              <span className="text-xs text-slate-500">pages</span>
              <input aria-label="First page" className={`${input} w-16`} placeholder="1" value={r.from} onChange={(e) => setRange({ ...range, [c.id]: { ...r, from: e.target.value.replace(/\D/g, '') } })} />
              <span className="text-xs text-slate-500">to</span>
              <input aria-label="Last page" className={`${input} w-16`} placeholder={String(c.page_count)} value={r.to} onChange={(e) => setRange({ ...range, [c.id]: { ...r, to: e.target.value.replace(/\D/g, '') } })} />
              <Step n={2} label="Analyse gaps and draft actions" hint="Maps to controls, labels Covered/Partial/Gap, rates severity, drafts tasks"
                done={c.obligation_count > 0 && c.analysed_count >= c.obligation_count} busy={busy === key('analyze')} disabled={busy !== null || c.obligation_count === 0} onClick={() => void run(c, 'analyze')} />
              <Step n={3} label="Summarise" hint="A short plain-language summary that cites clauses"
                done={!!c.summary?.length} busy={busy === key('summary')} disabled={busy !== null || c.obligation_count === 0} onClick={() => void run(c, 'summary')} />
            </div>
            {note && <p className={`mt-2 text-sm ${note.ok ? 'text-slate-600' : 'text-red-700'}`} role="status">{note.text}</p>}

            {c.summary && c.summary.length > 0 && (
              <div className="mt-3 rounded bg-slate-50 p-3">
                <div className="mb-1 flex items-center gap-2 text-sm font-medium">
                  What changes for us
                  <span className="rounded border border-amber-400 bg-amber-50 px-1.5 py-0.5 text-xs font-normal text-amber-800">AI-generated, pending review</span>
                </div>
                <ul className="list-disc space-y-1.5 pl-5 text-sm">
                  {c.summary.map((p, i) => (
                    <li key={i}>{p.text}{' '}{p.clauses.map((cl) => <span key={cl} className="mr-1 rounded bg-white px-1 py-0.5 text-xs text-slate-600 ring-1 ring-slate-200">{cl}</span>)}</li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )
      })}
      {!circs.length && <p className="text-sm text-slate-500">No circulars yet. Upload a PDF above.</p>}
    </div>
  )
}
