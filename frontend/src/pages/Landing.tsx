import { Link } from 'react-router-dom'
import { useSession } from '../api'
import { Badge, Icon, Logo, ThemeToggle, buttonCls, cx, useTitle } from '../ui'

const STEPS = [
  { title: 'Ingest', text: 'Upload an RBI or IRDAI circular as a PDF. Text is read page by page, so every later finding can point back to its page.' },
  { title: 'Extract and verify', text: 'Obligations are pulled out with their deadline, owner and exact quote. Each quote is checked against the document, and a clause that is not there is flagged.' },
  { title: 'Map and find gaps', text: 'Each obligation is matched to your policies and control register, then marked Covered, Partial or Gap with a severity and a reason.' },
  { title: 'Review and act', text: 'An officer approves, edits or rejects every finding. Approved gaps become tasks with owners from your control register, ready to export.' },
]

const PRINCIPLES = [
  { title: 'AI proposes, the officer decides', text: 'Everything the model produces is labelled AI-proposed and stays pending until a Compliance Officer reviews it.' },
  { title: 'Grounded in the source', text: 'A finding without a matching quote in the circular is called out as unreliable rather than shown as fact. Low-confidence findings are marked for careful review.' },
  { title: 'A tamper-evident record', text: 'Ingestion, extraction and every decision are written to a hash-chained audit log, so an edit to history can be detected.' },
]

const ROLES = [
  { name: 'Compliance Officer', text: 'Uploads circulars, runs the analysis, and approves, edits or rejects findings.' },
  { name: 'Control Owner', text: 'Sees the findings and actions that touch their controls. Read-only.' },
  { name: 'Head of Compliance', text: 'Follows coverage, severity and deadlines on the dashboard and in the audit log. Read-only.' },
]

/** One finding as the officer sees it: metadata on the left, the cited page and highlighted quote on the right. The text is a made-up example, not real data. */
function ExampleFinding() {
  return (
    <figure className="overflow-hidden rounded-rl-panel border border-rl-hairline bg-rl-surface" aria-label="Illustrative example of a finding">
      <div className="grid sm:grid-cols-2">
        <div className="p-4 sm:border-r sm:border-rl-hairline sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="danger" dot>High</Badge>
            <Badge tone="danger">Gap</Badge>
            <Badge tone="warn">AI-proposed · Pending review</Badge>
          </div>
          <p className="mt-3 text-base font-semibold leading-snug">Report cyber incidents to CERT-In within six hours of detection.</p>
          <dl className="data mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
            <dt className="text-rl-muted">Clause</dt><dd>4.2(b)</dd>
            <dt className="text-rl-muted">Page</dt><dd>7</dd>
            <dt className="text-rl-muted">Confidence</dt><dd>0.98</dd>
            <dt className="text-rl-muted">Owner</dt><dd>CISO</dd>
          </dl>
          <p className="mt-4 text-xs text-rl-muted">Closest control: none covers six-hour reporting.</p>
        </div>
        <div className="border-t border-rl-hairline bg-rl-canvas p-4 sm:border-t-0 sm:p-5">
          <p className="data text-xs text-rl-muted">Circular, page 7</p>
          <blockquote className="mt-3 text-sm leading-relaxed">
            “…shall report cyber incidents to CERT-In{' '}
            <mark className="border-b border-rl-partial bg-rl-partial-wash px-0.5 text-rl-ink">within six hours of detection</mark>.”
          </blockquote>
          <p className="mt-4 text-xs text-rl-covered">Quote found in the document: exact match.</p>
        </div>
      </div>
      <figcaption className="flex items-center gap-2 border-t border-rl-hairline px-4 py-3" aria-hidden="true">
        <span className={cx(buttonCls('primary', 'sm'), 'pointer-events-none')}><Icon name="check" className="h-4 w-4" />Approve</span>
        <span className={cx(buttonCls('secondary', 'sm'), 'pointer-events-none')}><Icon name="pencil" className="h-4 w-4" />Edit</span>
        <span className={cx(buttonCls('danger-outline', 'sm'), 'pointer-events-none')}><Icon name="x" className="h-4 w-4" />Reject</span>
        <span className="ml-auto text-xs text-rl-muted">Illustrative example</span>
      </figcaption>
    </figure>
  )
}

export default function Landing() {
  useTitle('Regulatory change, reviewed and evidenced')
  const signedIn = !!useSession()

  return (
    <div className="min-h-dvh bg-rl-canvas text-rl-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-rl-panel focus:bg-rl-accent focus:px-3 focus:py-2 focus:text-sm focus:text-rl-on-accent">Skip to content</a>

      <header className="border-b border-rl-hairline bg-rl-surface">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" aria-label="RegLens home"><Logo /></Link>
          <nav aria-label="Account" className="flex items-center gap-2">
            <ThemeToggle />
            {signedIn
              ? <Link to="/review" className={buttonCls('primary', 'md')}>Open workspace</Link>
              : <><span className="hidden sm:block"><Link to="/login" className={buttonCls('ghost', 'md')}>Sign in</Link></span><Link to="/signup" className={buttonCls('primary', 'md')}>Create account</Link></>}
          </nav>
        </div>
      </header>

      <main id="main">
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-[0.8fr_1.2fr] lg:py-20">
          <div>
            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight sm:text-5xl">Regulatory circulars, reviewed with the evidence attached.</h1>
            <p className="mt-5 max-w-lg text-base leading-relaxed text-rl-muted">
              RegLens reads each circular, extracts every obligation with its exact quote and page, compares it with your policies and controls,
              and drafts the actions for your compliance officer to approve.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link to={signedIn ? '/review' : '/signup'} className={buttonCls('primary', 'lg')}>{signedIn ? 'Open workspace' : 'Create account'}</Link>
              {!signedIn && <Link to="/login" className={buttonCls('secondary', 'lg')}>Sign in</Link>}
              <a href="#how" className={buttonCls('ghost', 'lg')}>See how it works</a>
            </div>
          </div>
          <ExampleFinding />
        </section>

        <section id="how" aria-labelledby="how-h" className="border-t border-rl-hairline bg-rl-surface">
          <div className="mx-auto max-w-6xl scroll-mt-4 px-4 py-14 sm:px-6">
            <h2 id="how-h" className="max-w-2xl text-2xl font-semibold tracking-tight">From a new circular to an approved action plan</h2>
            <ol className="mt-8 grid border-t border-rl-hairline sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map((s, i) => (
                <li key={s.title} className="border-b border-rl-hairline py-5 sm:pr-6 lg:border-b-0 lg:border-r lg:px-6 lg:first:pl-0 lg:last:border-r-0">
                  <span className="data text-xs text-rl-muted">{String(i + 1).padStart(2, '0')}</span>
                  <h3 className="mt-2 text-base font-semibold">{s.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-rl-muted">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="trust-h" className="border-t border-rl-hairline">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <h2 id="trust-h" className="max-w-2xl text-2xl font-semibold tracking-tight">Built so a reviewer can trust it, or catch it</h2>
            <div className="mt-8 grid gap-x-10 gap-y-8 md:grid-cols-3">
              {PRINCIPLES.map((p) => (
                <div key={p.title} className="border-t border-rl-divider pt-4">
                  <h3 className="text-base font-semibold">{p.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-rl-muted">{p.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section aria-labelledby="roles-h" className="border-t border-rl-hairline bg-rl-surface">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
            <h2 id="roles-h" className="text-2xl font-semibold tracking-tight">One workspace, three roles</h2>
            <dl className="mt-8 border-t border-rl-hairline">
              {ROLES.map((r) => (
                <div key={r.name} className="grid gap-1 border-b border-rl-hairline py-4 md:grid-cols-[14rem_1fr] md:gap-6">
                  <dt className="text-sm font-semibold">{r.name}</dt>
                  <dd className="text-sm text-rl-muted">{r.text}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-10 flex flex-wrap items-center gap-3">
              <Link to={signedIn ? '/review' : '/signup'} className={buttonCls('primary', 'lg')}>{signedIn ? 'Open workspace' : 'Create account'}</Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-rl-hairline">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-xs text-rl-muted sm:px-6">
          <Logo />
          <p className="max-w-xl">Circular text and policy snippets are sent to the configured AI provider. AI output is a draft until an officer approves it.</p>
        </div>
      </footer>
    </div>
  )
}
