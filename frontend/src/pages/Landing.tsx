import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import { useSession } from '../api'
import { Badge, Icon, Logo, Reveal, ThemeToggle, buttonCls, cx, useTitle } from '../ui'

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
  { icon: 'review', name: 'Compliance Officer', text: 'Uploads circulars, runs the analysis, and approves, edits or rejects findings.' },
  { icon: 'users', name: 'Control Owner', text: 'Sees the findings and actions that touch their controls. Read-only.' },
  { icon: 'chart', name: 'Head of Compliance', text: 'Follows coverage, severity and deadlines on the dashboard and in the audit log. Read-only.' },
]

const FEATURES = [
  { icon: 'file', label: 'Extract obligations', sub: 'with clause-level citations' },
  { icon: 'link', label: 'Map to policies', sub: 'and controls' },
  { icon: 'alert', label: 'Flag gaps', sub: 'with severity' },
  { icon: 'check', label: 'Require human approval', sub: 'before anything counts' },
]

const EASE = [0.22, 1, 0.36, 1] as const

/** An illustration of one finding, as the officer sees it. The text is a made-up example, not real data. */
function ExampleFinding() {
  return (
    <figure className="relative rounded-2xl border border-white/10 bg-surface p-4 text-ink shadow-pop sm:p-5" aria-label="Illustrative example of a finding">
      <figcaption className="mb-3 flex flex-wrap items-center gap-2">
        <Badge tone="danger" dot>High priority</Badge>
        <Badge tone="danger">Gap</Badge>
        <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-ok-soft px-2.5 py-1 text-xs font-bold text-ok ring-1 ring-inset ring-ok/25">
          <span className="font-serif text-sm">98%</span> confidence
        </span>
      </figcaption>
      <p className="font-serif text-lg font-semibold leading-snug">Report cyber incidents to CERT-In within six hours of detection.</p>
      <p className="mt-1 text-xs text-muted">Owner: CISO · Clause 4.2(b) · Page 7</p>
      <blockquote className="relative mt-3 rounded-lg border-l-4 border-accent bg-accent-soft px-3 py-2.5 text-sm text-ink">
        “…shall report cyber incidents to CERT-In{' '}
        <mark className="relative rounded-sm bg-accent/35 px-0.5 text-ink">
          <motion.span aria-hidden="true" className="absolute inset-0 origin-left rounded-sm bg-accent/50"
            initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.9, delay: 1, ease: EASE }} />
          <span className="relative">within six hours of detection</span>
        </mark>.”
      </blockquote>
      <dl className="mt-3 grid gap-2 border-t border-line pt-3 text-xs">
        <div className="flex items-center justify-between gap-3"><dt className="text-muted">Quote found in the document</dt><dd className="font-semibold text-ok">Exact match</dd></div>
        <div className="flex items-center justify-between gap-3"><dt className="text-muted">Closest control</dt><dd className="font-semibold">None covers six-hour reporting</dd></div>
      </dl>
      <div className="mt-4 flex items-center gap-2" aria-hidden="true">
        <span className={cx(buttonCls('success', 'sm'), 'pointer-events-none')}><Icon name="check" className="h-4 w-4" />Approve</span>
        <span className={cx(buttonCls('secondary', 'sm'), 'pointer-events-none')}><Icon name="pencil" className="h-4 w-4" />Edit</span>
        <span className={cx(buttonCls('danger-outline', 'sm'), 'pointer-events-none')}><Icon name="x" className="h-4 w-4" />Reject</span>
        <span className="ml-auto text-[11px] text-faint">Illustrative example</span>
      </div>
      <motion.span aria-hidden="true" className="absolute -bottom-4 right-8 hidden rounded-xl bg-accent px-3 py-2 text-xs font-bold text-navy shadow-pop lg:block"
        initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.6, delay: 1.4, ease: EASE }}>
        Clause 4.2(b) · Page 7
      </motion.span>
    </figure>
  )
}

export default function Landing() {
  useTitle('Regulatory change, reviewed and evidenced')
  const signedIn = !!useSession()

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:text-sm focus:text-on-brand">Skip to content</a>

      <div className="navy-field relative overflow-hidden text-on-navy">
        <div className="ruled pointer-events-none absolute inset-0" aria-hidden="true" />
        <header className="relative">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
            <Link to="/" aria-label="RegLens home"><Logo onDark /></Link>
            <nav aria-label="Account" className="flex items-center gap-2">
              <ThemeToggle onDark />
              {signedIn
                ? <Link to="/review" className={buttonCls('primary', 'md')}>Open workspace</Link>
                : <><Link to="/login" className={cx(buttonCls('ghost', 'md'), 'text-on-navy hover:bg-white/10 hover:text-white')}>Sign in</Link><Link to="/signup" className={buttonCls('primary', 'md')}>Create account</Link></>}
            </nav>
          </div>
        </header>

        <main id="main" className="relative">
          <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-10 sm:px-6 lg:grid-cols-[1.02fr_0.98fr] lg:pb-28 lg:pt-16">
            <div>
              <motion.p initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE }}
                className="inline-flex items-center gap-2 rounded-full bg-white/8 px-3 py-1 text-xs font-bold uppercase tracking-[0.14em] text-brand ring-1 ring-white/10">
                <Icon name="shield" className="h-3.5 w-3.5" />Evidence first · Human sign-off
              </motion.p>
              <motion.h1 initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.08, ease: EASE }}
                className="mt-5 font-serif text-[44px] font-semibold leading-[1.04] tracking-tight text-white sm:text-6xl">
                AI proposes.<br /><em className="text-accent">Human decides.</em>
              </motion.h1>
              <motion.p initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.2, ease: EASE }}
                className="mt-6 max-w-xl text-[17px] leading-relaxed text-on-navy/80">
                Turn regulatory circulars into cited, reviewed action plans, with complete traceability. RegLens reads each circular, extracts every obligation with its exact quote and page,
                compares it with your policies and controls, and drafts the actions for your compliance officer to approve.
              </motion.p>
              <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.3, ease: EASE }}
                className="mt-8 flex flex-wrap items-center gap-3">
                <Link to={signedIn ? '/review' : '/signup'} className={buttonCls('primary', 'lg')}>
                  {signedIn ? 'Open workspace' : 'Get started'}<Icon name="chevron" className="h-4 w-4" />
                </Link>
                {!signedIn && <Link to="/login" className={cx(buttonCls('secondary', 'lg'), 'bg-white/10 text-white ring-white/20 hover:bg-white/15')}>Sign in</Link>}
                <a href="#how" className={cx(buttonCls('ghost', 'lg'), 'text-on-navy hover:bg-white/10 hover:text-white')}>See how it works</a>
              </motion.div>
              <ul className="mt-10 grid max-w-xl grid-cols-2 gap-x-6 gap-y-4">
                {FEATURES.map((f, i) => (
                  <motion.li key={f.label} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.5, delay: 0.45 + i * 0.07, ease: EASE }} className="flex items-start gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/8 text-accent ring-1 ring-white/10"><Icon name={f.icon} className="h-[18px] w-[18px]" /></span>
                    <span className="text-sm leading-snug"><b className="block font-semibold text-white">{f.label}</b><span className="text-on-navy/65">{f.sub}</span></span>
                  </motion.li>
                ))}
              </ul>
            </div>
            <motion.div initial={{ opacity: 0, y: 28, rotate: 1.5 }} animate={{ opacity: 1, y: 0, rotate: 0 }}
              transition={{ duration: 0.9, delay: 0.25, ease: EASE }} className="float-slow">
              <ExampleFinding />
            </motion.div>
          </section>
        </main>
      </div>

      <section id="how" aria-labelledby="how-h" className="mx-auto max-w-6xl scroll-mt-4 px-4 py-20 sm:px-6">
        <Reveal>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand">How it works</p>
          <h2 id="how-h" className="mt-2 max-w-2xl font-serif text-4xl font-semibold leading-tight tracking-tight">From a new circular to an approved action plan, with the evidence attached.</h2>
        </Reveal>
        <ol className="relative mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s, i) => (
            <Reveal as="li" key={s.title} delay={i * 0.08}
              className="group relative rounded-2xl border border-line bg-surface p-5 shadow-card transition-[transform,box-shadow] duration-200 hover:-translate-y-1 hover:shadow-lift">
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-brand-soft text-brand ring-1 ring-brand/15 transition-colors group-hover:bg-brand group-hover:text-on-brand"><Icon name={s.icon} className="h-5 w-5" /></span>
                <span className="font-serif text-3xl font-semibold text-line-strong">0{i + 1}</span>
              </div>
              <h3 className="mt-4 text-base font-bold">{s.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">{s.text}</p>
            </Reveal>
          ))}
        </ol>
      </section>

      <section aria-labelledby="trust-h" className="border-y border-line bg-surface">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <Reveal>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-brand">Traceable by design</p>
            <h2 id="trust-h" className="mt-2 max-w-2xl font-serif text-4xl font-semibold leading-tight tracking-tight">Built so a reviewer can trust it, or catch it.</h2>
          </Reveal>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {PRINCIPLES.map((p, i) => (
              <Reveal key={p.title} delay={i * 0.08} className="rounded-2xl border border-line bg-paper p-6">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-navy text-accent shadow-md"><Icon name={p.icon} className="h-5 w-5" /></span>
                <h3 className="mt-4 text-base font-bold">{p.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{p.text}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="roles-h" className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
        <Reveal>
          <h2 id="roles-h" className="font-serif text-4xl font-semibold tracking-tight">One workspace, three roles</h2>
        </Reveal>
        <dl className="mt-10 grid gap-5 md:grid-cols-3">
          {ROLES.map((r, i) => (
            <Reveal key={r.name} delay={i * 0.08} className="rounded-2xl border border-line bg-surface p-6 shadow-card">
              <Icon name={r.icon} className="h-5 w-5 text-brand" />
              <dt className="mt-3 text-base font-bold">{r.name}</dt>
              <dd className="mt-1.5 text-sm leading-relaxed text-muted">{r.text}</dd>
            </Reveal>
          ))}
        </dl>
        <Reveal className="navy-field relative mt-14 flex flex-wrap items-center justify-between gap-5 overflow-hidden rounded-3xl px-8 py-9 text-white">
          <p className="max-w-md font-serif text-3xl font-semibold leading-tight">Compliance. <em className="text-accent">Confidently.</em></p>
          <Link to={signedIn ? '/review' : '/signup'} className={buttonCls('primary', 'lg')}>
            {signedIn ? 'Open workspace' : 'Create your account'}<Icon name="chevron" className="h-4 w-4" />
          </Link>
        </Reveal>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-7 text-xs text-faint sm:px-6">
          <Logo />
          <p className="max-w-xl">Circular text and policy snippets are sent to the configured AI provider. AI output is a draft until an officer approves it.</p>
        </div>
      </footer>
    </div>
  )
}
