import { useId, useRef, useState, type DragEvent } from 'react'
import { authFetch, errorText } from './api'
import { Button, Callout, Field, Icon, Panel, Spinner, controlCls, cx } from './ui'

type StepKey = 'upload' | 'extract' | 'analyse' | 'summary'
type StepState = 'pending' | 'running' | 'done' | 'error' | 'skipped'

const STEPS: { key: StepKey; label: string; detail: string }[] = [
  { key: 'upload', label: 'Read the PDF', detail: 'Extracting the text page by page' },
  { key: 'extract', label: 'Extract obligations', detail: 'Finding each requirement with its exact quote and page' },
  { key: 'analyse', label: 'Compare with your policies and controls', detail: 'Marking each as Covered, Partial or Gap, and drafting actions' },
  { key: 'summary', label: 'Write the summary', detail: 'A short brief of what the circular requires' },
]

const initial = (): Record<StepKey, StepState> => ({ upload: 'pending', extract: 'pending', analyse: 'pending', summary: 'pending' })

type Result = { obligations: number; careful: number; gaps: number; partial: number; covered: number }

async function post<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await authFetch(path, { method: 'POST', ...init })
  if (!res.ok) throw new Error(await errorText(res))
  return res.json() as Promise<T>
}

/** Upload a circular and run the whole pipeline: read, extract, analyse, summarise. Calls onDone when the results are ready. */
export default function UploadFlow({ onDone, heading = 'Upload a circular to get started' }: { onDone: () => void; heading?: string }) {
  const uid = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const circularId = useRef<number | null>(null) // kept so a retry resumes instead of uploading again
  const [file, setFile] = useState<File | null>(null)
  const [title, setTitle] = useState('')
  const [regulator, setRegulator] = useState('')
  const [dragging, setDragging] = useState(false)
  const [steps, setSteps] = useState(initial)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [fileError, setFileError] = useState('')

  const started = steps.upload !== 'pending'
  const set = (k: StepKey, s: StepState) => setSteps((p) => ({ ...p, [k]: s }))

  const choose = (f: File | null | undefined) => {
    setFileError('')
    if (!f) return
    if (!f.name.toLowerCase().endsWith('.pdf')) { setFileError('Choose a PDF file.'); return }
    if (f.size > 50 * 1024 * 1024) { setFileError('That file is over 50 MB. Choose a smaller PDF.'); return }
    setFile(f)
  }

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDragging(false); choose(e.dataTransfer.files[0]) }

  const run = async () => {
    if (!file && circularId.current === null) return
    setRunning(true)
    setError('')
    let step: StepKey = 'upload'
    try {
      if (circularId.current === null) {
        set('upload', 'running')
        const fd = new FormData()
        fd.append('file', file!)
        fd.append('title', title)
        fd.append('regulator', regulator)
        const up = await post<{ id: number }>('/circulars', { body: fd })
        circularId.current = up.id
      }
      set('upload', 'done')
      const id = circularId.current

      let r = result
      if (steps.extract !== 'done') {
        step = 'extract'
        set('extract', 'running')
        const ex = await post<{ new_obligations: number; low_confidence: number }>(`/circulars/${id}/process`)
        r = { obligations: ex.new_obligations, careful: ex.low_confidence, gaps: 0, partial: 0, covered: 0 }
        setResult(r)
        set('extract', 'done')
        if (ex.new_obligations === 0) {
          // Nothing to analyse: say so rather than leave the user on an empty screen.
          set('analyse', 'skipped'); set('summary', 'skipped')
          setError('No obligations were found in this document. Check that it is a regulatory circular with text, or try another file.')
          setRunning(false)
          return
        }
      }
      if (steps.analyse !== 'done') {
        step = 'analyse'
        set('analyse', 'running')
        const an = await post<{ mapping: { gap: number; partial: number; covered: number } }>(`/circulars/${id}/analyze`)
        r = { ...(r as Result), gaps: an.mapping.gap, partial: an.mapping.partial, covered: an.mapping.covered }
        setResult(r)
        set('analyse', 'done')
      }
      if (steps.summary !== 'done') {
        step = 'summary'
        set('summary', 'running')
        try { await post(`/circulars/${id}/summary`); set('summary', 'done') } catch { set('summary', 'skipped') } // the summary is a nice-to-have
      }
      setRunning(false)
    } catch (e) {
      set(step, 'error')
      setError(e instanceof Error ? e.message : String(e))
      setRunning(false)
    }
  }

  const finished = steps.upload === 'done' && steps.extract === 'done' && steps.analyse === 'done' && steps.summary !== 'running' && steps.summary !== 'pending'
  const failed = Object.values(steps).includes('error')

  return (
    <div className="mx-auto max-w-2xl py-6 sm:py-10">
      <header className="mb-6 text-center">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-rl-panel bg-rl-accent-wash text-rl-accent"><Icon name="upload" className="h-6 w-6" /></span>
        <h1 className="mt-4 text-[28px] font-semibold leading-tight tracking-tight">{heading}</h1>
        <p className="mx-auto mt-2 max-w-lg text-sm text-rl-muted">
          Add an RBI, IRDAI or SEBI circular as a PDF. RegLens reads it, extracts every obligation, compares each with your policies and controls,
          and shows you the findings to review.
        </p>
      </header>

      <Panel className="p-4 sm:p-5">
        {!started && (
          <div className="grid gap-4">
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true) }} onDragLeave={() => setDragging(false)} onDrop={onDrop}
              className={cx('rounded-rl-panel border-2 border-dashed px-4 py-8 text-center transition-colors',
                dragging ? 'border-rl-accent bg-rl-accent-wash' : file ? 'border-rl-covered/50 bg-rl-covered-wash' : 'border-rl-divider bg-rl-canvas')}>
              <input ref={inputRef} id={`${uid}-file`} type="file" accept="application/pdf,.pdf" className="sr-only"
                onChange={(e) => choose(e.target.files?.[0])} />
              {file ? (
                <>
                  <Icon name="file" className="mx-auto h-6 w-6 text-rl-covered" />
                  <p className="mt-2 break-all font-medium">{file.name}</p>
                  <p className="text-xs text-rl-muted">{(file.size / 1024 / 1024).toFixed(1)} MB</p>
                </>
              ) : (
                <>
                  <Icon name="upload" className="mx-auto h-6 w-6 text-rl-muted" />
                  <p className="mt-2 font-medium">Drag a PDF here</p>
                  <p className="text-xs text-rl-muted">Text-based PDFs only. Scanned images cannot be read.</p>
                </>
              )}
              <label htmlFor={`${uid}-file`} className="mt-3 inline-flex h-9 cursor-pointer items-center rounded-rl-panel bg-rl-surface px-3.5 text-sm font-medium ring-1 ring-inset ring-rl-divider hover:bg-rl-canvas focus-within:outline-2">
                {file ? 'Choose a different file' : 'Choose a PDF'}
              </label>
            </div>
            {fileError && <Callout tone="danger">{fileError}</Callout>}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Title (optional)" htmlFor={`${uid}-title`}>
                <input id={`${uid}-title`} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300}
                  placeholder="Defaults to the file name" className={controlCls} />
              </Field>
              <Field label="Regulator (optional)" htmlFor={`${uid}-reg`}>
                <input id={`${uid}-reg`} value={regulator} onChange={(e) => setRegulator(e.target.value)} maxLength={50}
                  placeholder="RBI, IRDAI, SEBI" className={controlCls} />
              </Field>
            </div>

            <Button variant="primary" className="h-10 w-full" disabled={!file} onClick={run} icon="spark">Upload and analyse</Button>
            <p className="text-center text-xs text-rl-muted">The circular text is sent to the configured AI provider. Everything it produces stays pending until an officer approves it.</p>
          </div>
        )}

        {started && (
          <div>
            <ol className="grid gap-1" aria-live="polite">
              {STEPS.map((s) => {
                const st = steps[s.key]
                return (
                  <li key={s.key} className="flex items-start gap-3 rounded-rl-panel px-2 py-2.5">
                    <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center">
                      {st === 'running' ? <Spinner className="h-5 w-5 text-rl-accent" />
                        : st === 'done' ? <Icon name="check" className="h-5 w-5 text-rl-covered" />
                          : st === 'error' ? <Icon name="alert" className="h-5 w-5 text-rl-gap" />
                            : <span className={cx('h-2.5 w-2.5 rounded-full', st === 'skipped' ? 'bg-rl-divider' : 'bg-rl-divider/60')} />}
                    </span>
                    <span className="min-w-0">
                      <span className={cx('block font-medium', st === 'pending' && 'text-rl-muted')}>
                        {s.label}{st === 'skipped' && <span className="ml-2 text-xs font-normal text-rl-muted">skipped</span>}
                      </span>
                      <span className="block text-xs text-rl-muted">{s.detail}</span>
                    </span>
                  </li>
                )
              })}
            </ol>

            {running && <p className="mt-3 text-xs text-rl-muted">This can take a few minutes for a long circular. You can leave this page open.</p>}

            {error && (
              <div className="mt-4 grid gap-3">
                <Callout tone={failed ? 'danger' : 'warn'} title={failed ? 'This step failed' : 'Nothing to review'}>{error}</Callout>
                <div className="flex flex-wrap gap-2">
                  {failed && <Button variant="primary" onClick={run} loading={running}>Retry from this step</Button>}
                  <Button onClick={() => { circularId.current = null; setSteps(initial()); setResult(null); setError(''); setFile(null) }}>Upload a different file</Button>
                </div>
              </div>
            )}

            {finished && result && !error && (
              <div className="mt-4 grid gap-4">
                <Callout tone="ok" title="Your findings are ready">
                  Found {result.obligations} obligation{result.obligations === 1 ? '' : 's'}
                  {result.careful > 0 && <>, {result.careful} flagged for careful review</>}. Against your controls:
                  {' '}{result.gaps} gap{result.gaps === 1 ? '' : 's'}, {result.partial} partial, {result.covered} covered.
                </Callout>
                <Button variant="primary" className="h-10" onClick={onDone} icon="review">Review the findings</Button>
              </div>
            )}
          </div>
        )}
      </Panel>
    </div>
  )
}
