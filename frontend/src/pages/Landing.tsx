import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSession } from '../api'
import { useTheme } from '../theme'
import { Badge, Icon, Logo, ThemeToggle, cx, useTitle } from '../ui'

/* =========================================================================
   SCENARIOS FOR THE INTERACTIVE HERO SHOWCASE
   ========================================================================= */
interface Scenario {
  id: string
  tabLabel: string
  circularRef: string
  framework: string
  clause: string
  page: number
  severity: 'High' | 'Medium' | 'Low'
  coverage: 'Gap' | 'Partial' | 'Covered'
  confidence: number
  obligationTitle: string
  obligationText: string
  closestControl: string
  owner: string
  deadline: string
  internalPolicy: string
  oldPolicySnippet: string
  newPolicySnippet: string
  sourcePageLabel: string
  sourceQuotePre: string
  sourceQuoteHighlight: string
  sourceQuotePost: string
  hash: string
  agentSummary: string
}

const SCENARIOS: Scenario[] = [
  {
    id: 'rbi-cyber',
    tabLabel: 'RBI Cyber Governance 2024',
    circularRef: 'RBI/2024-25/18 · DoS.CO.CSITE.SEC.No.12',
    framework: 'RBI Master Direction',
    clause: '4.2(b)',
    page: 7,
    severity: 'High',
    coverage: 'Gap',
    confidence: 0.98,
    obligationTitle: 'Mandatory 6-Hour Cyber Incident Reporting to CERT-In & RBI CSITE',
    obligationText:
      'All Regulated Entities shall report cyber security incidents to CERT-In and RBI CSITE within 6 hours of detection.',
    closestControl: 'CTRL-CYBER-04 · Incident Response & Escalation Framework',
    owner: 'CISO (Rajesh Verma)',
    deadline: 'Nov 30, 2024',
    internalPolicy: 'POL-SEC-09 v2.1 (Incident Response SLA)',
    oldPolicySnippet:
      'Escalate confirmed cyber security incidents to CERT-In within 24 hours of internal verification.',
    newPolicySnippet:
      'Report all cyber security incidents to CERT-In and RBI CSITE within 6 hours of detection.',
    sourcePageLabel: 'RESERVE BANK OF INDIA · MASTER DIRECTION · PAGE 7 OF 24',
    sourceQuotePre:
      'The designated incident response officer of the Regulated Entity shall ensure that all cybersecurity incidents of severity level-1 and level-2 are reported to CERT-In and the Reserve Bank’s CSITE ',
    sourceQuoteHighlight: 'within six (6) hours of detection',
    sourceQuotePost:
      ', followed by a comprehensive Root Cause Analysis (RCA) within 21 calendar days.',
    hash: 'sha256:8f92c10a47b3e9e1...48a2',
    agentSummary:
      'Extracted 14 obligations from 24 pages. Detected 1 critical SLA gap: circular mandates 6-hour notification vs. current internal 24-hour policy. Redline drafted.',
  },
  {
    id: 'dpdp-consent',
    tabLabel: 'DPDP Act 2023 · Notice & Consent',
    circularRef: 'MEITY/DPDP-2023 · Chapter II Sec 6(1)',
    framework: 'DPDP Act 2023',
    clause: '6(1)(a)',
    page: 3,
    severity: 'Medium',
    coverage: 'Partial',
    confidence: 0.96,
    obligationTitle: 'Granular Notice with Purpose Specification & Withdrawal Mechanism',
    obligationText:
      'Data Fiduciary shall provide notice in clear, plain language with specific purposes and right to withdraw consent before processing.',
    closestControl: 'CTRL-PRIV-02 · Customer Consent Architecture & DPO Logging',
    owner: 'Data Protection Officer (Ananya Sen)',
    deadline: 'Dec 15, 2024',
    internalPolicy: 'POL-PRIV-01 v1.8 (Customer Privacy Notice)',
    oldPolicySnippet:
      'Customer consent is bundled and inferred through continued usage of the online banking portal.',
    newPolicySnippet:
      'Provide itemized, unbundled purpose consent with accessible English and vernacular notices plus 1-click withdrawal.',
    sourcePageLabel: 'THE DIGITAL PERSONAL DATA PROTECTION ACT · GAZETTE PAGE 3',
    sourceQuotePre:
      'Every request for consent shall be preceded or accompanied by a notice informing the Data Principal of the personal data to be processed and the purpose for which it will be processed, ',
    sourceQuoteHighlight: 'in clear and plain language, with the manner of withdrawal of consent',
    sourceQuotePost:
      ' and the grievance redressal mechanism available to the Data Principal.',
    hash: 'sha256:3d7a8e5b12f940ac...19e0',
    agentSummary:
      'Identified consent bundling violation under Section 6. Drafted privacy policy amendment to replace implicit consent with granular affirmative consent.',
  },
  {
    id: 'irdai-cloud',
    tabLabel: 'IRDAI Cloud & BPO Outsourcing',
    circularRef: 'IRDAI/IT/GDL/2024/09 · Outsourcing Risks',
    framework: 'IRDAI Regulation',
    clause: '8.4(c)',
    page: 14,
    severity: 'High',
    coverage: 'Gap',
    confidence: 0.97,
    obligationTitle: 'Unconditional Right to Audit Core Cloud Service Providers',
    obligationText:
      'Insurer shall ensure continuous right to audit and regulatory inspection clause in all third-party core SaaS contracts.',
    closestControl: 'CTRL-VEND-08 · Third-Party Risk Assessment & SLAs',
    owner: 'Head of Legal & Procurement (Vikramaditya Roy)',
    deadline: 'Jan 10, 2025',
    internalPolicy: 'POL-VEND-04 v3.0 (Cloud Vendor Governance)',
    oldPolicySnippet:
      'Third-party cloud audits conducted annually upon mutual agreement with the cloud service vendor.',
    newPolicySnippet:
      'Contracts must preserve unconditional on-demand audit rights for the Insurer and IRDAI supervisory teams without prior restrictive covenants.',
    sourcePageLabel: 'INSURANCE REGULATORY AND DEVELOPMENT AUTHORITY · PAGE 14',
    sourceQuotePre:
      'The outsourcing agreement shall contain explicit covenants preserving the ',
    sourceQuoteHighlight: 'unconditional rights of the Authority and the Insurer to inspect books, records and cloud infrastructure',
    sourceQuotePost:
      ' of the service provider at any given point during business hours.',
    hash: 'sha256:b149f7e8a9310ca2...77f1',
    agentSummary:
      'Critical vendor contract vulnerability: current master service agreements lack unconditional regulatory inspection clauses. Redline drafted for Legal.',
  },
]

/* =========================================================================
   FEATURE HIGHLIGHTS (LINEAR-STYLE VISUAL STORYTELLING)
   ========================================================================= */
const PILLARS = [
  {
    tag: '01 · INGESTION & GROUNDING',
    title: 'From 80-page circulars to verified citations in seconds',
    desc: 'Ingest complex RBI master directions, IRDAI circulars, and DPDP mandates as raw PDFs. RegLens reads page-by-page, extracting binding obligations with exact clauses, page numbers, and confidence scores. Zero hallucinations.',
    badge: '100% Source Traced',
    metrics: [
      { label: 'Ingestion Speed', value: '< 4.5s' },
      { label: 'Citation Accuracy', value: '100%' },
      { label: 'Unverified Clauses', value: 'Flagged' },
    ],
  },
  {
    tag: '02 · GAP ANALYSIS & REDLINES',
    title: 'Know your policy gaps before supervisory auditors arrive',
    desc: 'Every extracted mandate is mapped against your internal control register and policy handbook. RegLens computes exact coverage (Covered, Partial, Gap), assigns severity, and generates production-ready policy redlines.',
    badge: 'Git-Style Policy Diffing',
    metrics: [
      { label: 'Control Mapping', value: 'Automated' },
      { label: 'Redline Generation', value: 'Instant' },
      { label: 'SLA Tracking', value: 'Real-time' },
    ],
  },
  {
    tag: '03 · CRYPTOGRAPHIC LEDGER',
    title: 'Tamper-evident audit trails. AI proposes, officers decide.',
    desc: 'Every document ingestion, AI extraction, compliance officer review, and policy redline edit is sealed in a SHA-256 hash-chained audit log. Deliver mathematically verifiable proof to board audit committees and RBI inspection teams.',
    badge: 'SHA-256 Chained',
    metrics: [
      { label: 'Ledger Immutability', value: 'Cryptographic' },
      { label: 'Human-in-the-Loop', value: 'Mandatory' },
      { label: 'Audit Export', value: '1-Click JSON/PDF' },
    ],
  },
]

const FRAMEWORKS = [
  {
    name: 'Reserve Bank of India (RBI)',
    scope: 'Cyber Resilience, IT Governance, Digital Lending Directions, Basel III norms',
    status: 'Live & Monitored',
  },
  {
    name: 'DPDP Act 2023 & Rules',
    scope: 'Data Fiduciary duties, Consent Notice architectures, Right to Erasure, Breach notifications',
    status: 'Live & Monitored',
  },
  {
    name: 'IRDAI Regulations',
    scope: 'Information Security frameworks, Third-party Outsourcing, Cloud Governance',
    status: 'Live & Monitored',
  },
  {
    name: 'SEBI Master Directions',
    scope: 'Cybersecurity for Qualified RTAs, Stock Brokers, Depository Participants',
    status: 'Live & Monitored',
  },
]

const NAV_ITEMS = [
  { id: 'showcase', label: 'Workspace' },
  { id: 'intake', label: 'Citation Engine' },
  { id: 'redlines', label: 'Policy Diff' },
  { id: 'ledger', label: 'Audit Ledger' },
  { id: 'frameworks', label: 'Frameworks' },
] as const

/** Where the demo cursor can go. Each key matches a data-demo attribute inside the showcase window. */
type DemoTarget = 'tab-rbi-cyber' | 'tab-dpdp-consent' | 'tab-irdai-cloud' | 'quote' | 'redline' | 'edit' | 'toggle' | 'approve'

const DEMO_STEPS = [
  'Pick a circular from the tabs',
  'Every finding cites the exact page and quote',
  'The gap against your policy, with a drafted redline',
  'Edit the redline if the wording needs work',
  'Approve: a task is assigned and the audit row is chained',
]

export default function Landing() {
  useTitle('The Regulatory Compliance System for Teams and Agents')
  const signedIn = !!useSession()
  const [theme] = useTheme()
  const isDark = theme === 'dark'

  const [activeScenarioId, setActiveScenarioId] = useState<string>('rbi-cyber')
  const [approvedScenarios, setApprovedScenarios] = useState<Record<string, boolean>>({})
  const [showEditView, setShowEditView] = useState<boolean>(false)
  const [activeSection, setActiveSection] = useState<string>('')

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setActiveSection(entry.target.id)
          }
        })
      },
      { rootMargin: '-20% 0px -60% 0px', threshold: 0.1 },
    )

    NAV_ITEMS.forEach(({ id }) => {
      const el = document.getElementById(id)
      if (el) observer.observe(el)
    })

    return () => observer.disconnect()
  }, [])

  const scenario = SCENARIOS.find((s) => s.id === activeScenarioId) ?? SCENARIOS[0]
  const isApproved = !!approvedScenarios[scenario.id]

  /* Guided demo: a scripted cursor walks the workflow (pick, cite, redline, edit, approve) and loops.
     The window itself stays static and inert; only the cursor and the state it triggers change. */
  const showcaseRef = useRef<HTMLDivElement>(null)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [inView, setInView] = useState(false)
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)
  const [clickTick, setClickTick] = useState(0)
  const [step, setStep] = useState(0)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReducedMotion(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  useEffect(() => {
    const el = showcaseRef.current
    if (!el) return
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.35 })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const playing = inView && !reducedMotion

  useEffect(() => {
    if (!playing) {
      setCursor(null)
      return
    }
    const timers = new Set<number>()
    // After cleanup the pending timers are cleared, so a stale script simply stops mid-await.
    const wait = (ms: number) =>
      new Promise<void>((resolve) => {
        const t = window.setTimeout(() => {
          timers.delete(t)
          resolve()
        }, ms)
        timers.add(t)
      })
    const pointOf = (key: DemoTarget) => {
      const root = showcaseRef.current
      const el = root?.querySelector<HTMLElement>(`[data-demo="${key}"]`)
      if (!root || !el) return null
      const r = root.getBoundingClientRect()
      const e = el.getClientRects()[0] ?? el.getBoundingClientRect()
      return { x: e.left - r.left + e.width / 2, y: e.top - r.top + e.height / 2 }
    }
    const go = async (key: DemoTarget, ms = 1000) => {
      await wait(60) // let the last state change render before measuring
      const p = pointOf(key)
      if (p) setCursor(p)
      await wait(ms)
    }
    const click = async () => {
      setClickTick((n) => n + 1)
      await wait(280)
    }

    void (async () => {
      const root = showcaseRef.current
      if (!root) return
      const box = root.getBoundingClientRect()
      setApprovedScenarios({})
      setShowEditView(false)
      setCursor({ x: box.width * 0.6, y: box.height * 0.45 })
      await wait(500)
      for (;;) {
        for (let i = 0; i < SCENARIOS.length; i++) {
          const s = SCENARIOS[i]
          setStep(0)
          await go(`tab-${s.id}` as DemoTarget)
          await click()
          setActiveScenarioId(s.id)
          setShowEditView(false)
          setApprovedScenarios({})
          await wait(600)
          setStep(1)
          await go('quote')
          await wait(1500)
          setStep(2)
          await go('redline')
          await wait(1500)
          if (i === 0) {
            setStep(3)
            await go('edit')
            await click()
            setShowEditView(true)
            await wait(1600)
            await go('toggle')
            await click()
            setShowEditView(false)
            await wait(600)
          }
          setStep(4)
          await go('approve')
          await click()
          setApprovedScenarios({ [s.id]: true })
          await wait(2600)
        }
      }
    })()

    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [playing])

  return (
    <div
      className={cx(
        'relative min-h-dvh font-sans antialiased transition-colors duration-200',
        isDark
          ? 'bg-[#08090a] text-neutral-100 selection:bg-blue-500/30 selection:text-white'
          : 'bg-[#fafafa] text-neutral-900 selection:bg-blue-500/20 selection:text-neutral-950',
      )}
    >
      {/* Background ambient lighting */}
      <div
        className={cx(
          'pointer-events-none absolute inset-x-0 top-0 h-[640px] transition-opacity duration-300',
          isDark
            ? 'bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(51,133,255,0.18),transparent_70%)]'
            : 'bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(51,133,255,0.08),transparent_70%)]',
        )}
        aria-hidden="true"
      />
      <div
        className={cx(
          'pointer-events-none absolute inset-0 bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] transition-opacity duration-300',
          isDark
            ? 'bg-[linear-gradient(to_right,#ffffff04_1px,transparent_1px),linear-gradient(to_bottom,#ffffff04_1px,transparent_1px)]'
            : 'bg-[linear-gradient(to_right,#00000005_1px,transparent_1px),linear-gradient(to_bottom,#00000005_1px,transparent_1px)]',
        )}
        aria-hidden="true"
      />

      <button
        type="button"
        onClick={() => scrollToSection('main')}
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-blue-600 focus:px-3 focus:py-2 focus:text-sm focus:text-white cursor-pointer"
      >
        Skip to content
      </button>

      {/* =========================================================================
          NAVIGATION HEADER
          ========================================================================= */}
      <header
        className={cx(
          'sticky top-0 z-50 border-b backdrop-blur-md transition-colors duration-200',
          isDark
            ? 'border-white/[0.08] bg-[#08090a]/80'
            : 'border-neutral-200/80 bg-white/80',
        )}
      >
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-8">
            <Link to="/" className="transition-opacity hover:opacity-90" aria-label="RegLens home">
              <Logo size="md" />
            </Link>

            <nav aria-label="Product navigation" className="hidden items-center gap-1 text-[13px] font-medium md:flex">
              {NAV_ITEMS.map(({ id, label }) => {
                const isActive = activeSection === id
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => scrollToSection(id)}
                    className={cx(
                      'relative rounded-full px-3 py-1 transition-all duration-150 cursor-pointer',
                      isActive
                        ? (isDark ? 'text-white font-semibold' : 'text-neutral-900 font-semibold')
                        : (isDark ? 'text-neutral-400 hover:text-neutral-200' : 'text-neutral-600 hover:text-neutral-950'),
                    )}
                  >
                    {label}
                    {isActive && (
                      <span className="absolute inset-x-2.5 -bottom-1 h-0.5 rounded-full bg-blue-500 shadow-[0_0_8px_#3b82f6]" />
                    )}
                  </button>
                )
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <ThemeToggle className={isDark ? 'text-neutral-400 hover:text-white' : 'text-neutral-600 hover:text-neutral-900'} />
            {signedIn ? (
              <Link
                to="/review"
                className={cx(
                  'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all shadow-sm',
                  isDark
                    ? 'bg-white text-black hover:bg-neutral-200 shadow-[0_0_15px_rgba(255,255,255,0.15)]'
                    : 'bg-neutral-900 text-white hover:bg-neutral-800',
                )}
              >
                Open workspace
                <Icon name="arrowright" className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className={cx(
                    'hidden h-8 items-center rounded-full px-3 text-xs font-medium transition-colors sm:inline-flex',
                    isDark ? 'text-neutral-300 hover:text-white' : 'text-neutral-600 hover:text-neutral-900',
                  )}
                >
                  Sign in
                </Link>
                <Link
                  to="/signup"
                  className={cx(
                    'inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all shadow-sm',
                    isDark
                      ? 'bg-white text-black hover:bg-neutral-200 shadow-[0_0_15px_rgba(255,255,255,0.15)]'
                      : 'bg-neutral-900 text-white hover:bg-neutral-800',
                  )}
                >
                  Launch Copilot
                  <Icon name="arrowright" className="h-3.5 w-3.5" />
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main">
        {/* =========================================================================
            HERO SECTION
            ========================================================================= */}
        <section className="relative mx-auto max-w-7xl px-4 pt-16 pb-12 sm:px-6 sm:pt-24 lg:px-8">
          <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
            {/* Announcement Badge */}
            <div
              className={cx(
                'inline-flex items-center gap-2 rounded-full border px-3.5 py-1 text-xs font-medium backdrop-blur-sm transition-all',
                isDark
                  ? 'border-white/10 bg-white/[0.04] text-neutral-300 hover:border-white/20 hover:bg-white/[0.07]'
                  : 'border-neutral-200 bg-white text-neutral-700 shadow-sm hover:border-neutral-300 hover:bg-neutral-50',
              )}
            >
              <span className="flex h-1.5 w-1.5 rounded-full bg-blue-500 shadow-[0_0_8px_#38bdf8]" />
              <span className={isDark ? 'text-neutral-400' : 'text-neutral-500'}>v1.2</span>
              <span className={cx('h-3 w-px', isDark ? 'bg-white/10' : 'bg-neutral-200')} />
              <span>Real-time RBI &amp; DPDP 2023 Analysis Engine</span>
              <Icon name="arrowright" className={cx('h-3 w-3', isDark ? 'text-neutral-400' : 'text-neutral-400')} />
            </div>

            {/* Main Headline */}
            <h1
              className={cx(
                'mt-8 text-4xl font-semibold tracking-[-0.035em] sm:text-6xl sm:leading-[1.08] lg:text-7xl',
                isDark ? 'text-white' : 'text-neutral-950',
              )}
            >
              The regulatory compliance system for teams and agents
            </h1>

            {/* Subtitle */}
            <p
              className={cx(
                'mt-6 max-w-2xl text-base leading-relaxed sm:text-lg sm:leading-normal',
                isDark ? 'text-neutral-400' : 'text-neutral-600',
              )}
            >
              Purpose-built for financial institutions and regulated entities. Ground every obligation in the verbatim
              source circular, auto-redline internal policies, and prove compliance with a tamper-evident audit ledger.
            </p>

            {/* Action Row */}
            <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
              <Link
                to={signedIn ? '/review' : '/signup'}
                className={cx(
                  'inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-semibold transition-all',
                  isDark
                    ? 'bg-white text-black hover:bg-neutral-200 shadow-[0_0_24px_rgba(255,255,255,0.2)]'
                    : 'bg-neutral-900 text-white hover:bg-neutral-800 shadow-[0_4px_16px_rgba(0,0,0,0.12)]',
                )}
              >
                <span>{signedIn ? 'Open workspace' : 'Launch workspace'}</span>
                <Icon name="arrowright" className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={() => scrollToSection('showcase')}
                className={cx(
                  'inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-medium transition-colors cursor-pointer',
                  isDark
                    ? 'border-white/10 bg-white/[0.04] text-neutral-200 hover:border-white/25 hover:bg-white/[0.08]'
                    : 'border-neutral-300 bg-white text-neutral-800 shadow-sm hover:border-neutral-400 hover:bg-neutral-50',
                )}
              >
                <Icon name="zap" className="h-4 w-4 text-blue-500" />
                <span>Explore live circular</span>
              </button>
            </div>

            {/* Trust Badges */}
            <div className={cx('mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs', isDark ? 'text-neutral-400' : 'text-neutral-600')}>
              <span className="flex items-center gap-1.5">
                <Icon name="check" className="h-3.5 w-3.5 text-emerald-500" />
                Zero Hallucination Tolerance
              </span>
              <span className="flex items-center gap-1.5">
                <Icon name="check" className="h-3.5 w-3.5 text-emerald-500" />
                Sentence-Level PDF Grounding
              </span>
              <span className="flex items-center gap-1.5">
                <Icon name="check" className="h-3.5 w-3.5 text-emerald-500" />
                SHA-256 Chained Audit Trail
              </span>
            </div>
          </div>

          {/* =========================================================================
              THE FLAGSHIP INTERACTIVE PRODUCT SHOWCASE
              ========================================================================= */}
          <div id="showcase" className="relative mt-16 scroll-mt-20">
            <p className="sr-only">
              Product walkthrough: an officer picks a circular, checks the cited source quote, reviews the gap and drafted
              policy redline, optionally edits it, then approves it, which assigns a task and chains an audit row.
            </p>
            <div
              ref={showcaseRef}
              inert
              className={cx(
                'relative mx-auto max-w-6xl select-none overflow-hidden rounded-2xl border transition-colors duration-200',
                isDark
                  ? 'border-white/[0.12] bg-[#0c0d12] shadow-[0_30px_90px_-20px_rgba(0,0,0,0.9)] ring-1 ring-white/5'
                  : 'border-neutral-200 bg-white shadow-[0_20px_60px_-15px_rgba(0,0,0,0.08)] ring-1 ring-black/[0.03]',
              )}
            >
              {/* App Chrome Top Bar */}
              <div
                className={cx(
                  'flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-5 transition-colors',
                  isDark ? 'border-white/[0.08] bg-[#101116]' : 'border-neutral-200 bg-[#f4f4f6]',
                )}
              >
                <div className="flex items-center gap-3">
                  {/* Window Controls */}
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    <span className={cx('h-2.5 w-2.5 rounded-full', isDark ? 'bg-neutral-600/70' : 'bg-neutral-300')} />
                    <span className={cx('h-2.5 w-2.5 rounded-full', isDark ? 'bg-neutral-600/70' : 'bg-neutral-300')} />
                    <span className={cx('h-2.5 w-2.5 rounded-full', isDark ? 'bg-neutral-600/70' : 'bg-neutral-300')} />
                  </div>
                  <span className={cx('h-4 w-px', isDark ? 'bg-white/10' : 'bg-neutral-300')} aria-hidden="true" />
                  {/* Scenario Tabs */}
                  <div className="flex items-center gap-1">
                    {SCENARIOS.map((s) => {
                      const active = s.id === activeScenarioId
                      return (
                        <button
                          key={s.id}
                          type="button"
                          data-demo={`tab-${s.id}`}
                          tabIndex={-1}
                          className={cx(
                            'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                            active
                              ? (isDark
                                ? 'bg-white/10 text-white shadow-sm'
                                : 'bg-white text-neutral-900 shadow-sm border border-neutral-200/80')
                              : (isDark
                                ? 'text-neutral-400 hover:bg-white/[0.04] hover:text-neutral-200'
                                : 'text-neutral-600 hover:bg-neutral-200/50 hover:text-neutral-900'),
                          )}
                        >
                          {s.tabLabel}
                        </button>
                      )
                    })}
                  </div>
                </div>

                {/* Right verification pill */}
                <div className={cx('flex items-center gap-2 text-[11px]', isDark ? 'text-neutral-400' : 'text-neutral-600')}>
                  <span
                    className={cx(
                      'inline-flex items-center gap-1 rounded-full border px-2 py-0.5',
                      isDark
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        : 'border-emerald-600/30 bg-emerald-50 text-emerald-700',
                    )}
                  >
                    <span className={cx('h-1.5 w-1.5 rounded-full', isDark ? 'bg-emerald-400' : 'bg-emerald-600')} />
                    Verified Citation Match
                  </span>
                  <span className="hidden font-mono sm:inline">
                    Conf: {(scenario.confidence * 100).toFixed(0)}%
                  </span>
                </div>
              </div>

              {/* Walkthrough caption: says what the cursor is doing right now. Fixed height so nothing shifts. */}
              <div
                aria-hidden="true"
                className={cx(
                  'flex h-9 items-center gap-3 border-b px-4 text-xs sm:px-5',
                  isDark ? 'border-white/[0.08] bg-[#101116] text-neutral-300' : 'border-neutral-200 bg-[#f4f4f6] text-neutral-700',
                )}
              >
                <span className="flex items-center gap-1">
                  {DEMO_STEPS.map((_, i) => (
                    <span
                      key={i}
                      className={cx(
                        'h-1 w-4 rounded-full transition-colors duration-300',
                        i === step ? 'bg-blue-500' : isDark ? 'bg-white/15' : 'bg-neutral-300',
                      )}
                    />
                  ))}
                </span>
                <span className="font-mono tabular-nums text-neutral-500">
                  {step + 1}/{DEMO_STEPS.length}
                </span>
                <span className="truncate font-medium">{DEMO_STEPS[step]}</span>
              </div>

              {/* Split-Pane Product Workspace */}
              <div className="grid lg:grid-cols-[1.1fr_0.9fr]">
                {/* ---------------------------------------------------------------
                    LEFT PANE: STRUCTURED EXTRACTION & POLICY REDLINE
                    --------------------------------------------------------------- */}
                <div
                  className={cx(
                    'border-b p-5 sm:p-7 lg:border-b-0 lg:border-r transition-colors',
                    isDark ? 'border-white/[0.08]' : 'border-neutral-200',
                  )}
                >
                  {/* Top metadata tags */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={scenario.severity === 'High' ? 'danger' : 'warn'} dot>
                      {scenario.severity} Severity
                    </Badge>
                    <Badge tone={scenario.coverage === 'Gap' ? 'danger' : 'warn'}>
                      {scenario.coverage}
                    </Badge>
                    {isApproved ? (
                      <span
                        className={cx(
                          'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-medium',
                          isDark
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                            : 'border-emerald-600/30 bg-emerald-50 text-emerald-700',
                        )}
                      >
                        <Icon name="check" className="h-3 w-3" />
                        Approved by Officer
                      </span>
                    ) : (
                      <span
                        className={cx(
                          'inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-medium',
                          isDark
                            ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                            : 'border-amber-600/30 bg-amber-50 text-amber-800',
                        )}
                      >
                        <Icon name="spark" className="h-3 w-3" />
                        AI-Proposed · Pending Review
                      </span>
                    )}
                    <span className={cx('ml-auto font-mono text-xs', isDark ? 'text-neutral-400' : 'text-neutral-500')}>
                      Clause {scenario.clause} · Page {scenario.page}
                    </span>
                  </div>

                  {/* Obligation Title & Text */}
                  <h3
                    className={cx('mt-4 text-lg font-semibold sm:text-xl', isDark ? 'text-white' : 'text-neutral-950')}
                  >
                    {scenario.obligationTitle}
                  </h3>
                  <p
                    className={cx('mt-2 text-sm leading-relaxed', isDark ? 'text-neutral-300' : 'text-neutral-600')}
                  >
                    {scenario.obligationText}
                  </p>

                  {/* Metadata spec grid */}
                  <div
                    className={cx(
                      'mt-5 rounded-lg border p-3.5 text-xs transition-colors',
                      isDark ? 'border-white/[0.08] bg-[#121319]' : 'border-neutral-200 bg-[#f8f9fb]',
                    )}
                  >
                    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
                      <span className={isDark ? 'text-neutral-400' : 'text-neutral-500'}>Circular Ref</span>
                      <span className={cx('font-mono', isDark ? 'text-neutral-200' : 'text-neutral-800')}>{scenario.circularRef}</span>
                      <span className={isDark ? 'text-neutral-400' : 'text-neutral-500'}>Assigned Owner</span>
                      <span className={cx('font-medium', isDark ? 'text-neutral-200' : 'text-neutral-800')}>{scenario.owner}</span>
                      <span className={isDark ? 'text-neutral-400' : 'text-neutral-500'}>Action Deadline</span>
                      <span className={cx('font-mono font-medium', isDark ? 'text-amber-300' : 'text-amber-700')}>{scenario.deadline}</span>
                      <span className={isDark ? 'text-neutral-400' : 'text-neutral-500'}>Matched Control</span>
                      <span className={isDark ? 'text-neutral-200' : 'text-neutral-800'}>{scenario.closestControl}</span>
                    </div>
                  </div>

                  {/* Policy Redline Diff Viewer */}
                  <div className="mt-5">
                    <div className="flex items-center justify-between">
                      <span className={cx('text-xs font-medium', isDark ? 'text-neutral-400' : 'text-neutral-500')}>
                        Internal Policy Redline Diff: <span className={isDark ? 'text-neutral-200' : 'text-neutral-800'}>{scenario.internalPolicy}</span>
                      </span>
                      <button
                        type="button"
                        data-demo="toggle"
                        tabIndex={-1}
                        className="text-xs text-blue-500"
                      >
                        {showEditView ? 'View Git Diff' : 'Toggle Edit Mode'}
                      </button>
                    </div>

                    <div
                      data-demo="redline"
                      className={cx(
                        'mt-2 overflow-hidden rounded-lg border font-mono text-xs leading-relaxed transition-colors',
                        isDark ? 'border-white/[0.08] bg-[#090a0d]' : 'border-neutral-200 bg-[#f8f9fa]',
                      )}
                    >
                      {showEditView ? (
                        <div className="p-3">
                          <label htmlFor="redline-edit" className={cx('text-[11px]', isDark ? 'text-neutral-400' : 'text-neutral-500')}>
                            Editable draft redline for compliance sign-off:
                          </label>
                          <textarea
                            id="redline-edit"
                            aria-label="Editable draft redline for compliance sign-off"
                            defaultValue={scenario.newPolicySnippet}
                            className={cx(
                              'mt-1 w-full rounded border p-2 text-xs focus:outline-none',
                              isDark
                                ? 'border-white/10 bg-black/50 text-white focus:border-blue-500'
                                : 'border-neutral-300 bg-white text-neutral-900 focus:border-blue-600',
                            )}
                            rows={3}
                          />
                        </div>
                      ) : (
                        <div className="p-3">
                          <div
                            className={cx(
                              'flex items-start gap-2 px-2 py-1.5 rounded',
                              isDark ? 'text-rose-400/90 bg-rose-950/20' : 'text-rose-700 bg-rose-50 border border-rose-200/60',
                            )}
                          >
                            <span className="select-none font-bold text-rose-500">-</span>
                            <span>{scenario.oldPolicySnippet}</span>
                          </div>
                          <div
                            className={cx(
                              'mt-1 flex items-start gap-2 px-2 py-1.5 rounded',
                              isDark ? 'text-emerald-400/90 bg-emerald-950/20' : 'text-emerald-700 bg-emerald-50 border border-emerald-200/60',
                            )}
                          >
                            <span className="select-none font-bold text-emerald-500">+</span>
                            <span>{scenario.newPolicySnippet}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Officer Action Bar */}
                  <div className={cx('mt-6 flex flex-wrap items-center gap-2.5 border-t pt-4', isDark ? 'border-white/[0.08]' : 'border-neutral-200')}>
                    {isApproved ? (
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-8 items-center gap-1.5 rounded-md bg-emerald-600 px-3 text-xs font-semibold text-white shadow-sm">
                          <Icon name="check" className="h-3.5 w-3.5" />
                          Approved · Task #ACT-108 Created
                        </span>
                        <button
                          type="button"
                          tabIndex={-1}
                          className={cx(
                            'h-8 rounded-md border px-2.5 text-xs transition-colors',
                            isDark ? 'border-white/10 text-neutral-400 hover:text-white' : 'border-neutral-300 text-neutral-600 hover:text-neutral-900',
                          )}
                        >
                          Undo
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          data-demo="approve"
                          tabIndex={-1}
                          className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-blue-500 shadow-sm cursor-pointer"
                        >
                          <Icon name="check" className="h-3.5 w-3.5" />
                          Approve &amp; Assign Task
                        </button>
                        <button
                          type="button"
                          data-demo="edit"
                          tabIndex={-1}
                          className={cx(
                            'inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors',
                            isDark
                              ? 'border-white/10 bg-white/[0.04] text-neutral-200 hover:bg-white/[0.08]'
                              : 'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50 shadow-sm',
                          )}
                        >
                          <Icon name="pencil" className="h-3.5 w-3.5" />
                          Edit Finding
                        </button>
                        <button
                          type="button"
                          className={cx(
                            'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer',
                            isDark
                              ? 'border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                              : 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100',
                          )}
                        >
                          <Icon name="x" className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </>
                    )}
                    <span className={cx('ml-auto font-mono text-[11px]', isDark ? 'text-neutral-400' : 'text-neutral-500')}>
                      Officer Gate: Required
                    </span>
                  </div>
                </div>

                {/* ---------------------------------------------------------------
                    RIGHT PANE: GROUNDED REGULATORY SOURCE CITATION
                    --------------------------------------------------------------- */}
                <div
                  className={cx(
                    'flex flex-col justify-between p-5 sm:p-7 transition-colors',
                    isDark ? 'bg-[#0a0b0e]' : 'bg-[#f8f9fb]',
                  )}
                >
                  <div>
                    {/* Simulated PDF document header */}
                    <div className={cx('flex items-center justify-between border-b pb-3 text-xs', isDark ? 'border-white/[0.08]' : 'border-neutral-200')}>
                      <div className="flex items-center gap-2">
                        <Icon name="file" className={cx('h-4 w-4', isDark ? 'text-neutral-400' : 'text-neutral-500')} />
                        <span className={cx('font-mono', isDark ? 'text-neutral-400' : 'text-neutral-600')}>{scenario.sourcePageLabel}</span>
                      </div>
                      <span className={cx('rounded px-1.5 py-0.5 font-mono text-[11px]', isDark ? 'bg-white/[0.06] text-neutral-300' : 'bg-neutral-200/70 text-neutral-700')}>
                        PDF OCR Grounded
                      </span>
                    </div>

                    {/* Verbatim Document Page Mockup */}
                    <div
                      className={cx(
                        'relative mt-5 rounded-lg border p-5 shadow-inner transition-colors',
                        isDark ? 'border-white/[0.08] bg-[#0f1015]' : 'border-neutral-200 bg-white shadow-sm',
                      )}
                    >
                      <div className={cx('font-serif text-xs leading-relaxed', isDark ? 'text-neutral-400' : 'text-neutral-600')}>
                        <span className={cx('select-none', isDark ? 'text-neutral-500' : 'text-neutral-400')}>Paragraph 4.2 · Governance Directives:</span>
                        <blockquote className={cx('mt-2 text-sm leading-relaxed', isDark ? 'text-neutral-200' : 'text-neutral-900')}>
                          {scenario.sourceQuotePre}
                          <mark
                            data-demo="quote"
                            className={cx(
                              'rounded border-b-2 px-1 py-0.5 font-medium',
                              isDark
                                ? 'border-amber-400 bg-amber-400/20 text-amber-200'
                                : 'border-amber-500 bg-amber-100 text-amber-950',
                            )}
                          >
                            {scenario.sourceQuoteHighlight}
                          </mark>
                          {scenario.sourceQuotePost}
                        </blockquote>
                      </div>

                      {/* Grounding Seal */}
                      <div
                        className={cx('mt-6 flex items-center justify-between border-t pt-3 text-[11px]', isDark ? 'border-white/[0.08]' : 'border-neutral-200')}
                      >
                        <span className={cx('flex items-center gap-1.5', isDark ? 'text-emerald-400' : 'text-emerald-700 font-medium')}>
                          <Icon name="check" className="h-3.5 w-3.5" />
                          100% exact substring match in circular
                        </span>
                        <span className={cx('font-mono tabular-nums', isDark ? 'text-neutral-400' : 'text-neutral-500')}>Score {scenario.confidence.toFixed(2)}</span>
                      </div>
                    </div>

                    {/* Cryptographic hash seal */}
                    <div
                      className={cx(
                        'mt-4 flex items-center justify-between rounded-md border px-3 py-2 text-[11px] transition-colors',
                        isDark ? 'border-white/[0.06] bg-[#0c0d11] text-neutral-400' : 'border-neutral-200 bg-[#f0f1f3] text-neutral-600',
                      )}
                    >
                      <span className="flex items-center gap-1.5">
                        <Icon name="lock" className="h-3 w-3" />
                        Audit Hash:
                      </span>
                      <span className={cx('font-mono', isDark ? 'text-neutral-300' : 'text-neutral-800')}>{scenario.hash}</span>
                    </div>
                  </div>

                  {/* -------------------------------------------------------------
                      FLOATING COPILOT AGENT CARD
                      ------------------------------------------------------------- */}
                  <div
                    className={cx(
                      'mt-6 rounded-xl border p-4 shadow-xl backdrop-blur-md transition-colors',
                      isDark
                        ? 'border-white/[0.12] bg-[#13141b]/95 text-neutral-300'
                        : 'border-neutral-200/90 bg-white/95 text-neutral-700 shadow-lg',
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="grid h-5 w-5 place-items-center rounded bg-blue-600 text-white">
                          <Icon name="spark" className="h-3 w-3" />
                        </span>
                        <span className={cx('text-xs font-semibold', isDark ? 'text-white' : 'text-neutral-900')}>
                          RegLens Copilot · Claude 3.5 Sonnet
                        </span>
                      </div>
                      <span className={cx('flex items-center gap-1 font-mono text-[10px]', isDark ? 'text-emerald-400' : 'text-emerald-700 font-medium')}>
                        <span className={cx('h-1.5 w-1.5 animate-pulse rounded-full', isDark ? 'bg-emerald-400' : 'bg-emerald-600')} />
                        4.2s runtime
                      </span>
                    </div>

                    <p className={cx('mt-2.5 text-xs leading-relaxed', isDark ? 'text-neutral-300' : 'text-neutral-600')}>
                      {isApproved
                        ? 'Finding approved by Compliance Officer. Generated task assigned to Control Owner in control register, and recorded to tamper-evident audit ledger.'
                        : scenario.agentSummary}
                    </p>

                    <div className="mt-3 flex items-center gap-2">
                      <span className={cx('rounded px-2 py-0.5 text-[10px] font-medium', isDark ? 'bg-white/[0.06] text-neutral-300' : 'bg-neutral-100 text-neutral-700 border border-neutral-200')}>
                        Task created: #ACT-108
                      </span>
                      <span className={cx('rounded px-2 py-0.5 text-[10px] font-medium', isDark ? 'bg-white/[0.06] text-neutral-300' : 'bg-neutral-100 text-neutral-700 border border-neutral-200')}>
                        Audit row chained
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Scripted cursor */}
              {cursor && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 top-0 z-20"
                  style={{
                    transform: `translate(${cursor.x}px, ${cursor.y}px)`,
                    transition: 'transform 900ms cubic-bezier(0.65, 0, 0.35, 1)',
                  }}
                >
                  <span key={clickTick} className={clickTick > 0 ? 'demo-ring' : 'hidden'} />
                  <svg width="22" height="22" viewBox="0 0 24 24" className="drop-shadow-sm">
                    <path
                      d="M5 3l14 8-6.2 1.6L9.6 19 5 3z"
                      fill={isDark ? '#fafafa' : '#09090b'}
                      stroke={isDark ? '#09090b' : '#ffffff'}
                      strokeWidth="1.5"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* =========================================================================
            FEATURE 1: INTAKE & CITATION ENGINE
            ========================================================================= */}
        <section
          id="intake"
          className={cx(
            'scroll-mt-16 border-t py-20 sm:py-28 transition-colors duration-200',
            isDark ? 'border-white/[0.08] bg-[#090a0d]' : 'border-neutral-200 bg-[#f8f9fa]',
          )}
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid items-center gap-12 lg:grid-cols-2">
              <div>
                <span className="text-xs font-semibold tracking-wider text-blue-500 uppercase">
                  {PILLARS[0].tag}
                </span>
                <h2 className={cx('mt-3 text-3xl font-semibold tracking-tight sm:text-4xl', isDark ? 'text-white' : 'text-neutral-950')}>
                  {PILLARS[0].title}
                </h2>
                <p className={cx('mt-4 text-base leading-relaxed', isDark ? 'text-neutral-400' : 'text-neutral-600')}>
                  {PILLARS[0].desc}
                </p>

                <div className={cx('mt-8 grid grid-cols-3 gap-4 border-t pt-6', isDark ? 'border-white/[0.08]' : 'border-neutral-200')}>
                  {PILLARS[0].metrics.map((m) => (
                    <div key={m.label}>
                      <span className={cx('text-xs', isDark ? 'text-neutral-400' : 'text-neutral-500')}>{m.label}</span>
                      <p className={cx('mt-1 font-mono text-lg font-semibold', isDark ? 'text-white' : 'text-neutral-900')}>{m.value}</p>
                    </div>
                  ))}
                </div>

                <div className="mt-8">
                  <Link
                    to="/circulars"
                    className="inline-flex items-center gap-2 text-sm font-medium text-blue-500 hover:text-blue-600"
                  >
                    Explore ingested circular repository
                    <Icon name="arrowright" className="h-4 w-4" />
                  </Link>
                </div>
              </div>

              {/* Visual simulated intake stream card */}
              <div
                className={cx(
                  'rounded-xl border p-5 shadow-xl transition-colors',
                  isDark ? 'border-white/10 bg-[#0d0e13]' : 'border-neutral-200 bg-white shadow-md',
                )}
              >
                <div className={cx('flex items-center justify-between border-b pb-3 text-xs', isDark ? 'border-white/[0.08]' : 'border-neutral-200')}>
                  <span className={cx('flex items-center gap-2 font-medium', isDark ? 'text-white' : 'text-neutral-900')}>
                    <Icon name="upload" className="h-4 w-4 text-blue-500" />
                    Live Circular Ingestion Pipeline
                  </span>
                  <span className="font-mono text-emerald-500">3/3 Documents Processed</span>
                </div>

                <div className="mt-4 space-y-3">
                  <div
                    className={cx(
                      'rounded-lg border p-3 text-xs transition-colors',
                      isDark ? 'border-white/[0.06] bg-[#12131a]' : 'border-neutral-200 bg-[#f8f9fb]',
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className={cx('font-medium', isDark ? 'text-white' : 'text-neutral-900')}>RBI Master Direction on IT Governance</span>
                      <span className={cx('font-mono', isDark ? 'text-neutral-400' : 'text-neutral-500')}>24 pages · 14 obligations</span>
                    </div>
                    <div className={cx('mt-2 h-1.5 w-full overflow-hidden rounded-full', isDark ? 'bg-white/10' : 'bg-neutral-200')}>
                      <div className="h-full w-full bg-blue-500" />
                    </div>
                    <div className={cx('mt-2 flex items-center justify-between text-[11px]', isDark ? 'text-neutral-400' : 'text-neutral-500')}>
                      <span>OCR Extraction &amp; Quote Verifier</span>
                      <span className="text-emerald-500 font-medium">100% Grounded</span>
                    </div>
                  </div>

                  <div
                    className={cx(
                      'rounded-lg border p-3 text-xs transition-colors',
                      isDark ? 'border-white/[0.06] bg-[#12131a]' : 'border-neutral-200 bg-[#f8f9fb]',
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className={cx('font-medium', isDark ? 'text-white' : 'text-neutral-900')}>DPDP Act 2023 · Chapter II Consent</span>
                      <span className={cx('font-mono', isDark ? 'text-neutral-400' : 'text-neutral-500')}>8 pages · 9 obligations</span>
                    </div>
                    <div className={cx('mt-2 h-1.5 w-full overflow-hidden rounded-full', isDark ? 'bg-white/10' : 'bg-neutral-200')}>
                      <div className="h-full w-full bg-blue-500" />
                    </div>
                    <div className={cx('mt-2 flex items-center justify-between text-[11px]', isDark ? 'text-neutral-400' : 'text-neutral-500')}>
                      <span>Purpose Specification Parser</span>
                      <span className="text-emerald-500 font-medium">100% Grounded</span>
                    </div>
                  </div>

                  <div
                    className={cx(
                      'rounded-lg border p-3 text-xs transition-colors',
                      isDark ? 'border-white/[0.06] bg-[#12131a]' : 'border-neutral-200 bg-[#f8f9fb]',
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className={cx('font-medium', isDark ? 'text-white' : 'text-neutral-900')}>IRDAI Cloud Outsourcing Guidelines</span>
                      <span className={cx('font-mono', isDark ? 'text-neutral-400' : 'text-neutral-500')}>16 pages · 11 obligations</span>
                    </div>
                    <div className={cx('mt-2 h-1.5 w-full overflow-hidden rounded-full', isDark ? 'bg-white/10' : 'bg-neutral-200')}>
                      <div className="h-full w-full bg-blue-500" />
                    </div>
                    <div className={cx('mt-2 flex items-center justify-between text-[11px]', isDark ? 'text-neutral-400' : 'text-neutral-500')}>
                      <span>Third-Party SLA Clause Matcher</span>
                      <span className="text-emerald-500 font-medium">100% Grounded</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =========================================================================
            FEATURE 2: GAP ANALYSIS & REDLINES
            ========================================================================= */}
        <section
          id="redlines"
          className={cx(
            'scroll-mt-16 border-t py-20 sm:py-28 transition-colors duration-200',
            isDark ? 'border-white/[0.08] bg-[#0c0d12]' : 'border-neutral-200 bg-white',
          )}
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="grid items-center gap-12 lg:grid-cols-2">
              <div className="order-2 lg:order-1">
                {/* Visual diffing preview */}
                <div
                  className={cx(
                    'rounded-xl border p-5 font-mono text-xs shadow-xl transition-colors',
                    isDark ? 'border-white/10 bg-[#090a0d]' : 'border-neutral-200 bg-[#f8f9fb] shadow-sm',
                  )}
                >
                  <div className={cx('flex items-center justify-between border-b pb-3', isDark ? 'border-white/[0.08]' : 'border-neutral-200')}>
                    <span className={cx('flex items-center gap-2', isDark ? 'text-neutral-200' : 'text-neutral-800 font-medium')}>
                      <Icon name="diff" className="h-4 w-4 text-blue-500" />
                      Policy Redline · POL-SEC-09 (Incident Handling)
                    </span>
                    <span className={cx('rounded px-2 py-0.5 text-xs font-sans', isDark ? 'bg-rose-500/10 text-rose-300' : 'bg-rose-100 text-rose-800 font-medium')}>
                      High Severity Gap
                    </span>
                  </div>

                  <div className="mt-4 space-y-2 leading-relaxed">
                    <p className={isDark ? 'text-neutral-400' : 'text-neutral-500'}>// Clause 4.2(b) vs. internal control register</p>
                    <div
                      className={cx(
                        'rounded p-3 border',
                        isDark ? 'bg-rose-950/20 text-rose-300 border-rose-500/20' : 'bg-rose-50 text-rose-800 border-rose-200/80',
                      )}
                    >
                      <span className="font-bold">- OLD: </span>
                      Incident response team shall escalate high-severity incidents to CERT-In within 24 hours of internal confirmation.
                    </div>
                    <div
                      className={cx(
                        'rounded p-3 border',
                        isDark ? 'bg-emerald-950/20 text-emerald-300 border-emerald-500/20' : 'bg-emerald-50 text-emerald-800 border-emerald-200/80',
                      )}
                    >
                      <span className="font-bold">+ NEW: </span>
                      Incident response team shall notify CERT-In and RBI CSITE within 6 hours of detection, with comprehensive RCA delivered within 21 days.
                    </div>
                  </div>

                  <div className={cx('mt-4 flex items-center justify-between border-t pt-3 text-[11px]', isDark ? 'border-white/[0.08] text-neutral-400' : 'border-neutral-200 text-neutral-600')}>
                    <span>Assigned Owner: CISO</span>
                    <span className={isDark ? 'text-emerald-400' : 'text-emerald-700 font-medium'}>Target Control: CTRL-CYBER-04</span>
                  </div>
                </div>
              </div>

              <div className="order-1 lg:order-2">
                <span className="text-xs font-semibold tracking-wider text-blue-500 uppercase">
                  {PILLARS[1].tag}
                </span>
                <h2 className={cx('mt-3 text-3xl font-semibold tracking-tight sm:text-4xl', isDark ? 'text-white' : 'text-neutral-950')}>
                  {PILLARS[1].title}
                </h2>
                <p className={cx('mt-4 text-base leading-relaxed', isDark ? 'text-neutral-400' : 'text-neutral-600')}>
                  {PILLARS[1].desc}
                </p>

                <div className={cx('mt-8 grid grid-cols-3 gap-4 border-t pt-6', isDark ? 'border-white/[0.08]' : 'border-neutral-200')}>
                  {PILLARS[1].metrics.map((m) => (
                    <div key={m.label}>
                      <span className={cx('text-xs', isDark ? 'text-neutral-400' : 'text-neutral-500')}>{m.label}</span>
                      <p className={cx('mt-1 font-mono text-lg font-semibold', isDark ? 'text-white' : 'text-neutral-900')}>{m.value}</p>
                    </div>
                  ))}
                </div>

                <div className="mt-8">
                  <Link
                    to="/register"
                    className="inline-flex items-center gap-2 text-sm font-medium text-blue-500 hover:text-blue-600"
                  >
                    View internal control register
                    <Icon name="arrowright" className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* =========================================================================
            FEATURE 3: CRYPTOGRAPHIC AUDIT LEDGER
            ========================================================================= */}
        <section
          id="ledger"
          className={cx(
            'scroll-mt-16 border-t py-20 sm:py-28 transition-colors duration-200',
            isDark ? 'border-white/[0.08] bg-[#090a0d]' : 'border-neutral-200 bg-[#f8f9fa]',
          )}
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-3xl text-center">
              <span className="text-xs font-semibold tracking-wider text-blue-500 uppercase">
                {PILLARS[2].tag}
              </span>
              <h2 className={cx('mt-3 text-3xl font-semibold tracking-tight sm:text-4xl', isDark ? 'text-white' : 'text-neutral-950')}>
                {PILLARS[2].title}
              </h2>
              <p className={cx('mt-4 text-base leading-relaxed', isDark ? 'text-neutral-400' : 'text-neutral-600')}>
                {PILLARS[2].desc}
              </p>
            </div>

            {/* Hash Chain Visual Architecture */}
            <div className="mt-14 grid gap-4 md:grid-cols-4">
              {[
                {
                  step: '01',
                  action: 'Circular Ingested',
                  actor: 'System OCR',
                  detail: 'PDF parsed into verbatim chunks with page coordinates.',
                  hash: 'sha256:4f81...09b1',
                },
                {
                  step: '02',
                  action: 'Obligations Extracted',
                  actor: 'Claude 3.5 Sonnet',
                  detail: '14 binding obligations extracted with quote match checks.',
                  hash: 'sha256:7c92...44f2',
                },
                {
                  step: '03',
                  action: 'Officer Decision',
                  actor: 'Compliance Officer',
                  detail: 'Approved redline and assigned SLA task to CISO.',
                  hash: 'sha256:1a84...e389',
                },
                {
                  step: '04',
                  action: 'Control Task Created',
                  actor: 'Audit Verified',
                  detail: 'Tamper-evident record sealed for regulatory review.',
                  hash: 'sha256:9d20...88a4',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className={cx(
                    'rounded-xl border p-5 transition-all',
                    isDark
                      ? 'border-white/[0.08] bg-[#0e0f15] hover:border-white/20'
                      : 'border-neutral-200 bg-white hover:border-neutral-300 shadow-sm',
                  )}
                >
                  <div className={cx('flex items-center justify-between text-xs', isDark ? 'text-neutral-400' : 'text-neutral-500')}>
                    <span className="font-mono">{item.step}</span>
                    <span className={cx('rounded px-1.5 py-0.5 text-[10px]', isDark ? 'bg-white/[0.06] text-neutral-300' : 'bg-neutral-100 text-neutral-700 border border-neutral-200')}>
                      {item.actor}
                    </span>
                  </div>
                  <h4 className={cx('mt-3 text-sm font-semibold', isDark ? 'text-white' : 'text-neutral-900')}>{item.action}</h4>
                  <p className={cx('mt-2 text-xs leading-relaxed', isDark ? 'text-neutral-400' : 'text-neutral-600')}>{item.detail}</p>
                  <div className={cx('mt-4 border-t pt-3 font-mono text-[10px]', isDark ? 'border-white/[0.06] text-blue-400' : 'border-neutral-200 text-blue-600 font-medium')}>
                    {item.hash}
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-10 text-center">
              <Link
                to="/audit"
                className="inline-flex items-center gap-2 text-sm font-medium text-blue-500 hover:text-blue-600"
              >
                Inspect live tamper-evident audit ledger
                <Icon name="arrowright" className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </section>

        {/* =========================================================================
            FRAMEWORKS & COVERAGE MATRIX
            ========================================================================= */}
        <section
          id="frameworks"
          className={cx(
            'scroll-mt-16 border-t py-20 sm:py-28 transition-colors duration-200',
            isDark ? 'border-white/[0.08] bg-[#0c0d12]' : 'border-neutral-200 bg-white',
          )}
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-3xl text-center">
              <span className="text-xs font-semibold tracking-wider text-blue-500 uppercase">
                REGULATORY REACH
              </span>
              <h2 className={cx('mt-3 text-3xl font-semibold tracking-tight sm:text-4xl', isDark ? 'text-white' : 'text-neutral-950')}>
                Multi-regulator intelligence under a single pane of glass
              </h2>
              <p className={cx('mt-4 text-base', isDark ? 'text-neutral-400' : 'text-neutral-600')}>
                Engineered for Indian regulated entities, BFSI institutions, and data fiduciaries.
              </p>
            </div>

            <div className="mt-12 grid gap-4 sm:grid-cols-2">
              {FRAMEWORKS.map((f) => (
                <div
                  key={f.name}
                  className={cx(
                    'rounded-xl border p-6 transition-all',
                    isDark
                      ? 'border-white/[0.08] bg-[#0e0f15] hover:border-white/20'
                      : 'border-neutral-200 bg-[#f8f9fb] hover:border-neutral-300',
                  )}
                >
                  <div className="flex items-center justify-between">
                    <h4 className={cx('text-base font-semibold', isDark ? 'text-white' : 'text-neutral-900')}>{f.name}</h4>
                    <span className={cx('inline-flex items-center gap-1 text-xs font-mono', isDark ? 'text-emerald-400' : 'text-emerald-700 font-medium')}>
                      <span className={cx('h-1.5 w-1.5 rounded-full', isDark ? 'bg-emerald-400' : 'bg-emerald-600')} />
                      {f.status}
                    </span>
                  </div>
                  <p className={cx('mt-3 text-sm leading-relaxed', isDark ? 'text-neutral-400' : 'text-neutral-600')}>{f.scope}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* =========================================================================
            CALL TO ACTION SECTION
            ========================================================================= */}
        <section
          className={cx(
            'relative overflow-hidden border-t py-24 sm:py-32 transition-colors duration-200',
            isDark ? 'border-white/[0.08] bg-[#08090a]' : 'border-neutral-200 bg-[#fafafa]',
          )}
        >
          {/* Subtle bottom glow */}
          <div
            className={cx(
              'pointer-events-none absolute inset-x-0 bottom-0 h-96 transition-opacity duration-300',
              isDark
                ? 'bg-[radial-gradient(ellipse_80%_60%_at_50%_100%,rgba(51,133,255,0.12),transparent_70%)]'
                : 'bg-[radial-gradient(ellipse_80%_60%_at_50%_100%,rgba(51,133,255,0.06),transparent_70%)]',
            )}
            aria-hidden="true"
          />

          <div className="relative mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
            <h2 className={cx('text-4xl font-semibold tracking-tight sm:text-5xl lg:text-6xl', isDark ? 'text-white' : 'text-neutral-950')}>
              Built for regulatory scrutiny. Available today.
            </h2>
            <p className={cx('mx-auto mt-6 max-w-xl text-base leading-relaxed sm:text-lg', isDark ? 'text-neutral-400' : 'text-neutral-600')}>
              Deploy RegLens across your compliance, legal, and risk teams. Ground every obligation,
              automate policy redlines, and eliminate audit exposure.
            </p>

            <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
              <Link
                to={signedIn ? '/review' : '/signup'}
                className={cx(
                  'inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-semibold transition-all',
                  isDark
                    ? 'bg-white text-black hover:bg-neutral-200 shadow-[0_0_30px_rgba(255,255,255,0.25)]'
                    : 'bg-neutral-900 text-white hover:bg-neutral-800 shadow-[0_6px_20px_rgba(0,0,0,0.15)]',
                )}
              >
                <span>{signedIn ? 'Open workspace' : 'Launch workspace'}</span>
                <Icon name="arrowright" className="h-4 w-4" />
              </Link>
              <Link
                to="/policy-chat"
                className={cx(
                  'inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-medium transition-colors',
                  isDark
                    ? 'border-white/10 bg-white/[0.04] text-neutral-200 hover:border-white/25 hover:bg-white/[0.08]'
                    : 'border-neutral-300 bg-white text-neutral-800 shadow-sm hover:border-neutral-400 hover:bg-neutral-50',
                )}
              >
                <Icon name="chat" className="h-4 w-4 text-blue-500" />
                <span>Try Policy Chatbot</span>
              </Link>
            </div>
          </div>
        </section>
      </main>

      {/* =========================================================================
          DIRECTORY FOOTER
          ========================================================================= */}
      <footer
        className={cx(
          'border-t text-xs transition-colors duration-200',
          isDark
            ? 'border-white/[0.08] bg-[#060708] text-neutral-400'
            : 'border-neutral-200 bg-[#f4f5f7] text-neutral-600',
        )}
      >
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 gap-8 md:grid-cols-5">
            {/* Column 1: Product */}
            <div>
              <h4 className={cx('font-semibold', isDark ? 'text-neutral-200' : 'text-neutral-900')}>Product</h4>
              <ul className="mt-4 space-y-2.5">
                <li><Link to="/review" className={cx('transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Review Queue</Link></li>
                <li><Link to="/actions" className={cx('transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Action Items</Link></li>
                <li><Link to="/amendments" className={cx('transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Policy Amendments</Link></li>
                <li><Link to="/circulars" className={cx('transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Circular Repository</Link></li>
                <li><Link to="/dashboard" className={cx('transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Risk Dashboard</Link></li>
              </ul>
            </div>

            {/* Column 2: Capabilities */}
            <div>
              <h4 className={cx('font-semibold', isDark ? 'text-neutral-200' : 'text-neutral-900')}>Capabilities</h4>
              <ul className="mt-4 space-y-2.5">
                <li><Link to="/policy-chat" className={cx('transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Policy Chatbot</Link></li>
                <li><Link to="/dpdp" className={cx('transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>DPDP 2023 Scanner</Link></li>
                <li><button type="button" onClick={() => scrollToSection('intake')} className={cx('cursor-pointer text-left transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Citation Engine</button></li>
                <li><button type="button" onClick={() => scrollToSection('redlines')} className={cx('cursor-pointer text-left transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Policy Redlines</button></li>
                <li><button type="button" onClick={() => scrollToSection('ledger')} className={cx('cursor-pointer text-left transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Audit Ledger</button></li>
              </ul>
            </div>

            {/* Column 3: Frameworks */}
            <div>
              <h4 className={cx('font-semibold', isDark ? 'text-neutral-200' : 'text-neutral-900')}>Frameworks</h4>
              <ul className="mt-4 space-y-2.5">
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>RBI Master Directions</span></li>
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>DPDP Act 2023</span></li>
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>IRDAI Outsourcing</span></li>
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>SEBI Cyber Framework</span></li>
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>CERT-In Directives</span></li>
              </ul>
            </div>

            {/* Column 4: Governance */}
            <div>
              <h4 className={cx('font-semibold', isDark ? 'text-neutral-200' : 'text-neutral-900')}>Governance</h4>
              <ul className="mt-4 space-y-2.5">
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Citation Verification</span></li>
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>SHA-256 Immutability</span></li>
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Human-in-the-Loop Gate</span></li>
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Three-Role Security</span></li>
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Audit Pack Export</span></li>
              </ul>
            </div>

            {/* Column 5: Legal & System */}
            <div>
              <h4 className={cx('font-semibold', isDark ? 'text-neutral-200' : 'text-neutral-900')}>System &amp; Legal</h4>
              <ul className="mt-4 space-y-2.5">
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Privacy Policy</span></li>
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Terms of Service</span></li>
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>AI Disclosure</span></li>
                <li><span className={cx('cursor-default transition-colors', isDark ? 'hover:text-white' : 'hover:text-neutral-950')}>Local Offline Mode</span></li>
                <li>
                  <span className={cx('inline-flex items-center gap-1.5 font-medium', isDark ? 'text-emerald-400' : 'text-emerald-700')}>
                    <span className={cx('h-1.5 w-1.5 rounded-full', isDark ? 'bg-emerald-400' : 'bg-emerald-600')} />
                    All Systems Live
                  </span>
                </li>
              </ul>
            </div>
          </div>

          <div className={cx('mt-14 flex flex-wrap items-center justify-between gap-4 border-t pt-8 text-[11px]', isDark ? 'border-white/[0.08] text-neutral-400' : 'border-neutral-200 text-neutral-500')}>
            <div className="flex items-center gap-3">
              <Logo className={isDark ? 'text-white' : 'text-neutral-900'} />
              <span>· Regulatory change, reviewed and evidenced.</span>
            </div>
            <p className={cx('max-w-md', isDark ? 'text-neutral-400' : 'text-neutral-500')}>
              Circular text is parsed with sentence-level citations. All AI outputs remain proposals until formal Compliance Officer sign-off.
            </p>
          </div>
        </div>
      </footer>
    </div>
  )
}
