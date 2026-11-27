import { Link } from 'react-router-dom'
import { useSession } from '../api'
import { Badge, Icon, buttonCls, cx, useTitle } from '../ui'

const STEPS = [
  { icon: 'upload', title: 'Ingest', text: 'Upload an RBI or IRDAI circular as a PDF. Text is read page by page, so every later finding can point back to its page.' },
  { icon: 'file', title: 'Extract and verify', text: 'Obligations are pulled out with their deadline, owner and exact quote. Each quote is checked against the document, and a clause that is not there is flagged.' },
  { icon: 'link', title: 'Map and find gaps', text: 'Each obligation is matched to your policies and control register, then marked Covered, Partial or Gap with a severity and a reason.' },
  { icon: 'review', title: 'Review and act', text: 'An officer approves, edits or rejects every finding. Approved gaps become tasks with owners from your control register, ready to export.' },
]

const PRINCIPLES = [
  { icon: 'spark', title: 'AI proposes, the officer decides', text: 'Everything the model produces is labelled AI-generated and stays pending until a Compliance Officer reviews it.' },
  { icon: 'shield', title: 'Grounded in the source', text: 'A finding without a matching quote in the circular is called out as unreliable rather than shown as fact. Low-confidence findings are marked for careful review.' },
  { icon: 'ledger', title: 'A tamper-evident record', text: 'Ingestion, extraction and every decision are written to a hash-chained audit log, so an edit to history can be detected.' },
]

const ROLES = [
  { name: 'Compliance Officer', text: 'Uploads circulars, runs the analysis, and approves, edits or rejects findings.' },
  { name: 'Control Owner', text: 'Sees the findings and actions that touch their controls. Read-only.' },
  { name: 'Head of Compliance', text: 'Follows coverage, severity and deadlines on the dashboard and in the audit log. Read-only.' },
]

function Brand() {
  return (
    <Link to="/" className="flex items-center gap-2.5 py-1" aria-label="RegLens home">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-white shadow-sm"><Icon name="shield" className="h-[18px] w-[18px]" /></span>
      <span className="font-serif text-lg font-semibold tracking-tight">RegLens</span>
    </Link>
  )
}

/** An illustration of one finding, as the officer sees it. The text is a made-up example, not real data. */
function ExampleFinding() {
  return (
    <figure className="rounded-2xl border border-line bg-surface p-4 shadow-pop sm:p-5" aria-label="Illustrative example of a finding">
      <figcaption className="mb-3 flex flex-wrap items-center gap-2">
        <Badge tone="warn"><Icon name="spark" className="h-3 w-3" />AI-generated, pending review</Badge>
        <Badge tone="danger" dot>High</Badge>
        <Badge tone="danger">Gap</Badge>
        <span className="ml-auto text-xs text-faint">Illustrative example</span>
      </figcaption>
      <p className="font-medium">Report cyber incidents to CERT-In within six hours of detection.</p>
      <p className="mt-1 text-xs text-muted">Owner: CISO · Clause 4.2(b) · Page 7</p>
      <blockquote className="mt-3 rounded-lg border-l-4 border-accent bg-accent-soft px-3 py-2 text-sm text-ink/90">
        “…shall report cyber incidents to CERT-In within six hours of detection.”
      </blockquote>
      <div className="mt-3 grid gap-2.5 border-t border-line pt-3 text-xs">
        <div className="flex items-center justify-between gap-3"><span className="text-muted">Quote found in the document</span><span className="font-medium text-ok">Exact match</span></div>
        <div className="flex items-center justify-between gap-3"><span className="text-muted">Closest control</span><span className="font-medium">None covers six-hour reporting</span></div>
      </div>
      <div className="mt-4 flex gap-2" aria-hidden="true">
        <span className={cx(buttonCls('success', 'sm'), 'pointer-events-none')}><Icon name="check" className="h-4 w-4" />Approve</span>
        <span className={cx(buttonCls('secondary', 'sm'), 'pointer-events-none')}><Icon name="pencil" className="h-4 w-4" />Edit</span>
        <span className={cx(buttonCls('secondary', 'sm'), 'pointer-events-none')}><Icon name="x" className="h-4 w-4" />Reject</span>
      </div>
    </figure>
  )
}

export default function Landing() {
  useTitle('Regulatory change, reviewed and evidenced')
  const signedIn = !!useSession()
  const cta = signedIn
    ? <Link to="/review" className={cx(buttonCls('primary', 'lg'))}>Open workspace<Icon name="chevron" className="h-4 w-4" /></Link>
    : <Link to="/login" className={cx(buttonCls('primary', 'lg'))}>Sign in<Icon name="chevron" className="h-4 w-4" /></Link>

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:text-sm focus:text-white">Skip to content</a>
      <header className="border-b border-line bg-surface/95">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Brand />
          <nav aria-label="Account" className="flex items-center gap-2">
            {signedIn
              ? <Link to="/review" className={buttonCls('primary', 'sm')}>Open workspace</Link>
              : <><Link to="/login" className={buttonCls('ghost', 'sm')}>Sign in</Link><Link to="/signup" className={buttonCls('primary', 'sm')}>Create account</Link></>}
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:py-20">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-brand">Regulatory change and compliance copilot</p>
            <h1 className="mt-3 font-serif text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">
              From a new circular to an approved action plan, with the evidence attached.
            </h1>
            <p className="mt-5 max-w-xl text-base text-muted">
              RegLens reads regulator circulars, extracts each obligation with its exact quote and page, compares it with your policies and controls,
              and drafts the actions. Your compliance officer reviews every finding before anything counts.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              {cta}
              {!signedIn && <Link to="/signup" className={buttonCls('secondary', 'lg')}>Create account</Link>}
              <a href="#how" className={buttonCls('ghost', 'lg')}>See how it works</a>
            </div>
          </div>
          <ExampleFinding />
        </section>

        <section id="how" aria-labelledby="how-h" className="border-y border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <h2 id="how-h" className="font-serif text-3xl font-semibold tracking-tight">How it works</h2>
            <ol className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s, i) => (
                <li key={s.title} className="rounded-xl border border-line bg-paper p-4">
                  <div className="flex items-center gap-2.5">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-soft text-brand"><Icon name={s.icon} className="h-[18px] w-[18px]" /></span>
                    <span className="text-xs font-semibold text-faint">Step {i + 1}</span>
                  </div>
                  <h3 className="mt-3 text-base font-semibold">{s.title}</h3>
                  <p className="mt-1 text-sm text-muted">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="trust-h" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
          <h2 id="trust-h" className="font-serif text-3xl font-semibold tracking-tight">Built so a reviewer can trust it, or catch it</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {PRINCIPLES.map((p) => (
              <div key={p.title} className="rounded-xl border border-line bg-surface p-5 shadow-card">
                <Icon name={p.icon} className="h-5 w-5 text-brand" />
                <h3 className="mt-3 text-base font-semibold">{p.title}</h3>
                <p className="mt-1 text-sm text-muted">{p.text}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="roles-h" className="border-t border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <h2 id="roles-h" className="font-serif text-3xl font-semibold tracking-tight">One workspace, three roles</h2>
            <dl className="mt-8 grid gap-4 md:grid-cols-3">
              {ROLES.map((r) => (
                <div key={r.name} className="rounded-xl border border-line bg-paper p-5">
                  <dt className="text-base font-semibold">{r.name}</dt>
                  <dd className="mt-1 text-sm text-muted">{r.text}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-brand px-6 py-6 text-white">
              <p className="font-serif text-xl">Ready to review the latest circulars?</p>
              <Link to={signedIn ? '/review' : '/login'} className={cx(buttonCls('secondary', 'lg'), 'border-transparent')}>
                {signedIn ? 'Open workspace' : 'Sign in'}
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-6 text-xs text-faint sm:px-6">
          <Brand />
          <p>Circular text and policy snippets are sent to the configured AI provider. AI output is a draft until an officer approves it.</p>
        </div>
      </footer>
    </div>
  )
}
