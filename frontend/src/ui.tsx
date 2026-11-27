/* Shared UI kit: one small set of components so every screen looks like the same product. */
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { animate, motion, useInView, useReducedMotion } from 'motion/react'
import { useTheme } from './theme'

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

/* ---------- Icons (inline SVG, 24px grid, stroke-based; no icon dependency) ---------- */
const PATHS: Record<string, string> = {
  shield: 'M12 3l7.5 3v5.5c0 4.6-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.9-7.5-9.5V6L12 3z M8.8 12.2l2.2 2.2 4.4-4.6',
  file: 'M14 3H7.5A1.5 1.5 0 0 0 6 4.5v15A1.5 1.5 0 0 0 7.5 21h9a1.5 1.5 0 0 0 1.5-1.5V7l-4-4z M14 3v4h4 M9 12.5h6 M9 16h6',
  review: 'M9 11.5l2.2 2.2L15.5 9 M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z',
  diff: 'M8 5H4m0 0l3-3M4 5l3 3 M16 19h4m0 0l-3-3m3 3l-3 3 M8 13v-1a4 4 0 0 1 4-4h5 M16 11v1a4 4 0 0 1-4 4H7',
  chart: 'M4 20V9 M10 20V4 M16 20v-8 M22 20H2',
  ledger: 'M12 7v5l3.2 1.8 M21 12a9 9 0 1 1-3-6.7 M21 4v4h-4',
  upload: 'M12 16V4m0 0L8 8m4-4l4 4 M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  download: 'M12 4v12m0 0l-4-4m4 4l4-4 M4 20h16',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6 6l12 12 M18 6L6 18',
  pencil: 'M4 20h4L19.5 8.5a2 2 0 0 0 0-2.8l-1.2-1.2a2 2 0 0 0-2.8 0L4 16v4z M14 6l4 4',
  alert: 'M12 4l9.5 16.5h-19L12 4z M12 10v4.5 M12 17.6v.1',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5 M12 7.8v.1',
  zap: 'M13 3L5 13.5h6L10 21l8-10.5h-6L13 3z',
  spark: 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z M18.5 16l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3 M6 11h12a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z',
  inbox: 'M4 13l2.5-7.5A1.5 1.5 0 0 1 7.9 4.5h8.2a1.5 1.5 0 0 1 1.4 1L20 13 M4 13v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5 M4 13h4.5a1.5 1.5 0 0 1 1.5 1.5 1.5 1.5 0 0 0 1.5 1.5h1a1.5 1.5 0 0 0 1.5-1.5 1.5 1.5 0 0 1 1.5-1.5H20',
  chevron: 'M9 6l6 6-6 6',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4',
  moon: 'M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z',
  menu: 'M4 7h16 M4 12h16 M4 17h16',
  scale: 'M12 4v16 M7 20h10 M5 7h14 M5 7l-3 7a3 3 0 0 0 6 0L5 7z M19 7l-3 7a3 3 0 0 0 6 0l-3-7z',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 7v5l3 2',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z M2.5 20a6.5 6.5 0 0 1 13 0 M16 4.5a3.5 3.5 0 0 1 0 6.5 M18 14.2a6.5 6.5 0 0 1 3.5 5.8',
  logout: 'M10 4H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4 M16 8l4 4-4 4 M20 12H9',
}

export function Icon({ name, className = 'h-4 w-4' }: { name: keyof typeof PATHS | string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"
      className={cx('shrink-0', className)} aria-hidden="true" focusable="false">
      <path d={PATHS[name] ?? PATHS.info} />
    </svg>
  )
}

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={cx('animate-spin', className)} aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

/* ---------- Tones, badges ---------- */
export type Tone = 'neutral' | 'brand' | 'danger' | 'warn' | 'ok' | 'info'
const TONE: Record<Tone, string> = {
  neutral: 'bg-neutral-soft text-muted ring-line-strong/60',
  brand: 'bg-brand-soft text-brand ring-brand/20',
  danger: 'bg-danger-soft text-danger ring-danger/25',
  warn: 'bg-warn-soft text-warn ring-warn/25',
  ok: 'bg-ok-soft text-ok ring-ok/25',
  info: 'bg-info-soft text-info ring-info/25',
}

export function Badge({ tone = 'neutral', dot, children, className }: { tone?: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold leading-4 ring-1 ring-inset', TONE[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  )
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const SEVERITY_TONE: Record<string, Tone> = { high: 'danger', medium: 'warn', low: 'neutral' }
const COVERAGE_TONE: Record<string, Tone> = { gap: 'danger', partial: 'warn', covered: 'ok' }
const STATUS_TONE: Record<string, Tone> = { pending: 'neutral', approved: 'ok', edited: 'info', rejected: 'neutral' }

export const SeverityBadge = ({ level, suffix = '' }: { level: string; suffix?: string }) => <Badge tone={SEVERITY_TONE[level] ?? 'neutral'} dot>{cap(level)}{suffix}</Badge>
export const CoverageBadge = ({ level }: { level: string }) => <Badge tone={COVERAGE_TONE[level] ?? 'neutral'}>{cap(level)}</Badge>
export const StatusBadge = ({ status }: { status: string }) => (
  <Badge tone={STATUS_TONE[status] ?? 'neutral'} className={status === 'rejected' ? 'line-through decoration-1' : ''}>{cap(status)}</Badge>
)
export const AiBadge = () => <Badge tone="warn"><Icon name="spark" className="h-3 w-3" />AI-generated, pending review</Badge>

/* ---------- Buttons ---------- */
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'danger-outline'
const VARIANT: Record<Variant, string> = {
  primary: 'bg-brand text-on-brand shadow-sm shadow-brand/25 hover:bg-brand-hover hover:shadow-md hover:shadow-brand/30',
  secondary: 'bg-surface text-ink ring-1 ring-inset ring-line-strong hover:bg-raised hover:ring-faint',
  ghost: 'text-muted hover:bg-neutral-soft hover:text-ink',
  danger: 'bg-danger-fill text-white shadow-sm hover:bg-danger-hover',
  'danger-outline': 'bg-surface text-danger ring-1 ring-inset ring-danger/40 hover:bg-danger-soft',
  success: 'bg-ok-fill text-white shadow-sm hover:bg-ok-hover',
}

type Size = 'sm' | 'md' | 'lg'
const SIZE: Record<Size, string> = { sm: 'h-8 px-2.5 text-xs', md: 'h-9 px-3.5 text-sm', lg: 'h-11 px-5 text-sm' }

/* Button styling as a class string, so a link that acts as a button (a download, say) looks identical. */
export const buttonCls = (variant: Variant = 'secondary', size: Size = 'md') => cx(
  'inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-semibold',
  'transition-[background-color,box-shadow,transform,opacity] duration-150 hover:-translate-y-px active:translate-y-0 active:scale-[0.98]',
  'disabled:opacity-50 disabled:shadow-none disabled:hover:translate-y-0 disabled:active:scale-100', SIZE[size], VARIANT[variant])

export function Button({ variant = 'secondary', size = 'md', icon, loading, className, children, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant; size?: Size; icon?: string; loading?: boolean
}) {
  return (
    <button type="button" disabled={disabled || loading} aria-busy={loading || undefined}
      className={cx(buttonCls(variant, size), className)} {...rest}>
      {loading ? <Spinner className="h-3.5 w-3.5" /> : icon ? <Icon name={icon} className="h-4 w-4" /> : null}
      {children}
    </button>
  )
}

export const Kbd = ({ children }: { children: ReactNode }) => (
  // Darkens rather than lightens the button colour beneath, so white keeps >= 4.5:1 on brand and success buttons.
  <kbd className="rounded border border-white/25 bg-black/20 px-1 font-mono text-[10px] font-semibold leading-4">{children}</kbd>
)
export const KbdLight = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded border border-line-strong bg-paper px-1 font-mono text-[10px] font-semibold leading-4 text-muted">{children}</kbd>
)

/* ---------- Form controls ---------- */
export const controlCls = 'h-9 min-w-0 max-w-full rounded-lg border border-line-strong bg-surface px-2.5 text-sm text-ink shadow-sm transition-[border-color,box-shadow] duration-150 placeholder:text-faint hover:border-faint focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25'

export function Field({ label, htmlFor, children, hint }: { label: string; htmlFor: string; children: ReactNode; hint?: string }) {
  return (
    <div className="grid min-w-0 gap-1">
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted">{label}</label>
      {children}
      {hint && <p className="text-xs text-faint">{hint}</p>}
    </div>
  )
}

/* ---------- Surfaces ---------- */
export function Panel({ className, children, as: Tag = 'section', ...rest }: {
  className?: string; children: ReactNode; as?: 'section' | 'div' | 'article'; ref?: React.Ref<HTMLElement>
} & React.HTMLAttributes<HTMLElement>) {
  // section/article are plain HTMLElements; typing the tag as one of them lets an HTMLElement ref through for all three.
  const El = Tag as 'section'
  return <El className={cx('fade-in rounded-2xl border border-line bg-surface shadow-card', className)} {...rest}>{children}</El>
}

export function PanelHeader({ title, aside, className }: { title: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex items-center justify-between gap-3 border-b border-line px-4 py-3', className)}>
      <h2 className="text-sm font-semibold text-ink">{title}</h2>
      {aside && <div className="flex items-center gap-2 text-xs text-muted">{aside}</div>}
    </div>
  )
}

export function SectionLabel({ children, id }: { children: ReactNode; id?: string }) {
  return <h3 id={id} className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">{children}</h3>
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="fade-in mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="font-serif text-[30px] font-semibold leading-tight tracking-tight text-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

/** Counts a number up from zero when it scrolls into view. Non-numeric values render as-is. */
export function CountUp({ value }: { value: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null)
  const inView = useInView(ref, { once: true })
  const reduce = useReducedMotion()
  const target = typeof value === 'number' ? value : null
  const [shown, setShown] = useState(target ?? 0)
  useEffect(() => {
    if (target === null || reduce) { if (target !== null) setShown(target); return }
    if (!inView) { setShown(0); return }
    const c = animate(0, target, { duration: 0.9, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => setShown(Math.round(v)) })
    return () => c.stop()
  }, [inView, target, reduce])
  return <span ref={ref}>{target === null ? value : shown}</span>
}

/** Fades and lifts its children in when they enter the viewport; `delay` staggers siblings. */
export function Reveal({ children, delay = 0, className, as = 'div' }: { children: ReactNode; delay?: number; className?: string; as?: 'div' | 'li' | 'section' }) {
  const M = motion[as]
  return (
    <M className={className} initial={{ opacity: 0, y: 14 }} whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -8% 0px' }} transition={{ duration: 0.5, delay, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </M>
  )
}

export function Stat({ label, value, tone, to, hint }: { label: string; value: ReactNode; tone?: 'danger' | 'brand' | 'warn' | 'ok'; to?: string; hint?: string }) {
  const color = tone === 'danger' ? 'text-danger' : tone === 'brand' ? 'text-brand' : tone === 'warn' ? 'text-warn' : tone === 'ok' ? 'text-ok' : 'text-ink'
  const bar = tone === 'danger' ? 'bg-danger' : tone === 'brand' ? 'bg-brand' : tone === 'warn' ? 'bg-accent' : tone === 'ok' ? 'bg-ok' : 'bg-line-strong'
  const body = (
    <>
      <span className={cx('absolute inset-x-4 top-0 h-0.5 rounded-b-full', bar)} aria-hidden="true" />
      <div className="text-xs font-semibold text-muted">{label}</div>
      <div className={cx('mt-2 font-serif text-[34px] font-semibold leading-none tabular-nums tracking-tight', color)}><CountUp value={value} /></div>
      {hint && <div className="mt-2 text-xs text-faint">{hint}</div>}
    </>
  )
  const cls = 'relative block overflow-hidden rounded-2xl border border-line bg-surface p-4 shadow-card'
  return to
    ? <Link to={to} className={cx(cls, 'transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lift')}>{body}</Link>
    : <div className={cls}>{body}</div>
}

/* ---------- Brand + theme ---------- */
export function Logo({ onDark, className }: { onDark?: boolean; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <span className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-brand to-navy-2 text-white shadow-md shadow-brand/30 ring-1 ring-white/10">
        <Icon name="shield" className="h-5 w-5" />
      </span>
      <span className={cx('font-serif text-[19px] font-semibold leading-none tracking-tight', onDark ? 'text-on-navy' : 'text-ink')}>RegLens</span>
    </span>
  )
}

export function ThemeToggle({ onDark, className }: { onDark?: boolean; className?: string }) {
  const [theme, setTheme] = useTheme()
  const dark = theme === 'dark'
  return (
    <button type="button" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-pressed={dark}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}
      className={cx('relative grid h-9 w-9 place-items-center overflow-hidden rounded-lg ring-1 ring-inset transition-colors duration-150',
        onDark ? 'text-on-navy ring-white/15 hover:bg-white/10' : 'text-muted ring-line-strong hover:bg-neutral-soft hover:text-ink', className)}>
      <motion.span key={theme} initial={{ rotate: -70, opacity: 0, scale: 0.6 }} animate={{ rotate: 0, opacity: 1, scale: 1 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} className="grid place-items-center">
        <Icon name={dark ? 'sun' : 'moon'} className="h-[18px] w-[18px]" />
      </motion.span>
    </button>
  )
}

/** Split layout for sign-in and sign-up: form on the left, navy brand panel on the right. */
export function AuthShell({ children, points }: { children: ReactNode; points: { icon: string; text: string }[] }) {
  return (
    <div className="grid min-h-dvh bg-paper text-ink lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <main id="main" className="flex flex-col px-6 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Link to="/" className="py-1" aria-label="RegLens home"><Logo /></Link>
          <ThemeToggle />
        </div>
        <div className="fade-in mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">{children}</div>
        <p className="text-xs text-faint">AI output in RegLens is labelled until an officer approves it.</p>
      </main>
      <aside aria-hidden="true" className="navy-field relative hidden overflow-hidden text-white lg:block">
        <div className="ruled absolute inset-0" />
        <div className="relative flex h-full flex-col justify-center gap-10 p-14 xl:p-20">
          <motion.p initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
            className="font-serif text-4xl font-semibold leading-tight xl:text-5xl">AI proposes.<br /><em className="text-accent">Human decides.</em></motion.p>
          <ul className="grid max-w-md gap-4 text-sm text-on-navy/85">
            {points.map((p, i) => (
              <motion.li key={p.text} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.5, delay: 0.3 + i * 0.1, ease: [0.22, 1, 0.36, 1] }} className="flex items-start gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/8 text-accent ring-1 ring-white/10"><Icon name={p.icon} className="h-[18px] w-[18px]" /></span>
                <span className="pt-1.5">{p.text}</span>
              </motion.li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  )
}

/* ---------- Feedback: callouts, empty states, skeletons, toasts ---------- */
const CALLOUT: Record<string, { cls: string; icon: string }> = {
  info: { cls: 'border-info/25 bg-info-soft text-info', icon: 'info' },
  warn: { cls: 'border-warn/30 bg-warn-soft text-warn', icon: 'alert' },
  danger: { cls: 'border-danger/30 bg-danger-soft text-danger', icon: 'alert' },
  ok: { cls: 'border-ok/30 bg-ok-soft text-ok', icon: 'check' },
  neutral: { cls: 'border-line-strong bg-neutral-soft text-muted', icon: 'lock' },
}

export function Callout({ tone = 'info', title, children, action, role }: { tone?: keyof typeof CALLOUT; title?: string; children?: ReactNode; action?: ReactNode; role?: 'alert' | 'status' }) {
  const c = CALLOUT[tone]
  return (
    <div role={role ?? (tone === 'danger' ? 'alert' : undefined)} className={cx('flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm', c.cls)}>
      <Icon name={c.icon} className="mt-0.5 h-4 w-4" />
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={cx(title && 'mt-0.5', 'text-ink/85')}>{children}</div>}
      </div>
      {action}
    </div>
  )
}

export function EmptyState({ icon = 'inbox', title, children, action }: { icon?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <span className="mb-3 grid h-12 w-12 place-items-center rounded-2xl bg-brand-soft text-brand ring-1 ring-brand/15"><Icon name={icon} className="h-5 w-5" /></span>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-sm text-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export const Skeleton = ({ className }: { className?: string }) => <div className={cx('skeleton rounded-md', className)} aria-hidden="true" />

type ToastItem = { id: number; text: string; tone: 'ok' | 'danger' | 'info' }
let toasts: ToastItem[] = []
const subscribers = new Set<() => void>()
const emit = () => subscribers.forEach((f) => f())

export function toast(text: string, tone: ToastItem['tone'] = 'ok') {
  const item: ToastItem = { id: Date.now() + Math.random(), text, tone }
  toasts = [...toasts, item].slice(-3)
  emit()
  window.setTimeout(() => { toasts = toasts.filter((t) => t.id !== item.id); emit() }, tone === 'danger' ? 8000 : 4500)
}

export function Toaster() {
  const [list, setList] = useState<ToastItem[]>(toasts)
  useEffect(() => {
    const f = () => setList(toasts)
    subscribers.add(f)
    return () => { subscribers.delete(f) }
  }, [])
  const item = (t: ToastItem) => (
    <div key={t.id} className="toast-in pointer-events-auto flex max-w-lg items-start gap-2.5 rounded-xl bg-toast px-4 py-3 text-sm text-white shadow-pop ring-1 ring-white/10">
      <Icon name={t.tone === 'danger' ? 'alert' : t.tone === 'ok' ? 'check' : 'info'}
        className={cx('mt-0.5 h-4 w-4', t.tone === 'danger' ? 'text-on-ink-danger' : t.tone === 'ok' ? 'text-on-ink-ok' : 'text-on-ink-info')} />
      <span>{t.text}</span>
    </div>
  )
  // Two live regions, both always mounted so screen readers register them before anything is added:
  // failures interrupt (alert), confirmations wait their turn (status).
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4">
      <div role="alert" className="contents">{list.filter((t) => t.tone === 'danger').map(item)}</div>
      <div role="status" aria-live="polite" className="contents">{list.filter((t) => t.tone !== 'danger').map(item)}</div>
    </div>
  )
}

/* ---------- Domain widgets ---------- */
export const confidenceTone = (c: number): { tone: Tone; label: string; bar: string } =>
  c < 0.6 ? { tone: 'danger', label: 'Needs careful review', bar: 'bg-sev-high' }
    : c < 0.8 ? { tone: 'warn', label: 'Moderate', bar: 'bg-accent' }
      : { tone: 'ok', label: 'High', bar: 'bg-ok-fill' }

export function ConfidenceMeter({ value, label, weight, compact }: { value: number; label?: string; weight?: string; compact?: boolean }) {
  const t = confidenceTone(value)
  return (
    <div className="flex items-center gap-2.5" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={value} aria-label={label ?? 'Confidence'}>
      {label && <span className={cx('shrink-0 text-xs text-muted', compact ? 'w-32' : 'w-40')}>{label}{weight && <span className="text-faint"> · {weight}</span>}</span>}
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-soft">
        <motion.div className={cx('h-full rounded-full', t.bar)} initial={{ width: 0 }}
          animate={{ width: `${Math.max(3, Math.round(value * 100))}%` }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }} />
      </div>
      <span className="w-9 text-right text-xs font-medium tabular-nums text-ink">{value.toFixed(2)}</span>
    </div>
  )
}

export function useTitle(title: string) {
  useEffect(() => { document.title = `${title} · RegLens` }, [title])
}
