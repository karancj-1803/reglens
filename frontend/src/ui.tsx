/* Shared UI kit: one small set of components so every screen looks like the same product.
   Built on the rl-* tokens in styles/tokens.css: flat hairline borders, 6px panels, 4px tags. */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { animate, motion, useInView, useReducedMotion } from 'motion/react'
import { useTheme } from './theme'

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

/** Parse an ISO timestamp (naive UTC from SQLite or offset-aware from Postgres) into a local string. */
export function formatTimestamp(ts: string): string {
  const iso = ts.trim().replace(' ', 'T')
  const normalized = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso) ? iso : `${iso}Z`
  const d = new Date(normalized)
  return Number.isNaN(d.getTime()) ? ts : d.toLocaleString()
}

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
  chevdown: 'M6 9l6 6 6-6',
  expand: 'M4 9V4h5 M20 9V4h-5 M4 15v5h5 M20 15v5h-5',
  arrowup: 'M12 19V5 M6 11l6-6 6 6',
  plus: 'M12 5v14 M5 12h14',
  copy: 'M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1z M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
  chat: 'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-5 4v-4H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z M8 9.5h8 M8 12.5h5',
  scan: 'M4 8V5a1 1 0 0 1 1-1h3 M16 4h3a1 1 0 0 1 1 1v3 M20 16v3a1 1 0 0 1-1 1h-3 M8 20H5a1 1 0 0 1-1-1v-3 M7 12h10',
  arrowright: 'M5 12h14 M12 5l7 7-7 7',
  eye: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7z M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  eyeoff: 'M9.88 9.88a3 3 0 1 0 4.24 4.24 M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68 M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61 M2 2l20 20',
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
  neutral: 'bg-rl-neutral-wash text-rl-muted border-rl-hairline',
  brand: 'bg-rl-accent-wash text-rl-accent border-rl-accent/25',
  danger: 'bg-rl-gap-wash text-rl-gap border-rl-gap/25',
  warn: 'bg-rl-partial-wash text-rl-partial border-rl-partial/25',
  ok: 'bg-rl-covered-wash text-rl-covered border-rl-covered/25',
  info: 'bg-rl-neutral-wash text-rl-ink border-rl-divider',
}

/** Compact metadata tag: 4px corners, hairline border, tabular figures. */
export function Badge({ tone = 'neutral', dot, children, className }: { tone?: Tone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-rl-tag border px-1.5 py-px text-xs font-medium leading-5 tabular-nums', TONE[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-rl-dot bg-current" aria-hidden="true" />}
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
/** Shown on every AI-written item until an officer approves or edits it. */
export const AiBadge = () => <Badge tone="warn"><Icon name="spark" className="h-3 w-3" />AI-proposed · Pending review</Badge>

/* ---------- Buttons ---------- */
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'danger-outline'
const VARIANT: Record<Variant, string> = {
  primary: 'bg-rl-accent text-rl-on-accent hover:bg-rl-accent-hover',
  secondary: 'border border-rl-divider bg-rl-surface text-rl-ink hover:bg-rl-neutral-wash',
  ghost: 'text-rl-muted hover:bg-rl-neutral-wash hover:text-rl-ink',
  danger: 'bg-rl-gap text-rl-surface hover:opacity-90',
  'danger-outline': 'border border-rl-gap/40 bg-rl-surface text-rl-gap hover:bg-rl-gap-wash',
  success: 'bg-rl-covered text-rl-surface hover:opacity-90',
}

type Size = 'sm' | 'md' | 'lg'
const SIZE: Record<Size, string> = { sm: 'h-8 px-2.5 text-xs', md: 'h-9 px-3.5 text-sm', lg: 'h-11 px-5 text-sm' }

/* Button styling as a class string, so a link that acts as a button (a download, say) looks identical. */
export const buttonCls = (variant: Variant = 'secondary', size: Size = 'md') => cx(
  'inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-rl-panel font-semibold',
  'transition-colors duration-150 disabled:opacity-50', SIZE[size], VARIANT[variant])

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
  // Sits on a filled button: darkens the fill beneath instead of lightening it, so the label keeps its contrast.
  <kbd className="data rounded-rl-tag border border-white/25 bg-black/20 px-1 text-[10px] font-semibold leading-4">{children}</kbd>
)
export const KbdLight = ({ children }: { children: ReactNode }) => (
  <kbd className="data rounded-rl-tag border border-rl-divider bg-rl-canvas px-1 text-[10px] font-semibold leading-4 text-rl-muted">{children}</kbd>
)

/* ---------- Form controls ---------- */
export const controlCls = 'h-9 min-w-0 max-w-full rounded-rl-panel border border-rl-divider bg-rl-surface px-2.5 text-sm text-rl-ink transition-colors duration-150 placeholder:text-rl-muted hover:border-rl-muted focus:border-rl-accent focus:outline-none focus:ring-1 focus:ring-rl-accent'

export function Field({ label, htmlFor, children, hint }: { label: string; htmlFor: string; children: ReactNode; hint?: string }) {
  return (
    <div className="grid min-w-0 gap-1">
      <label htmlFor={htmlFor} className="text-xs font-medium text-rl-muted">{label}</label>
      {children}
      {hint && <p className="text-xs text-rl-muted">{hint}</p>}
    </div>
  )
}

/* ---------- Select: a themed dropdown. A native <select> popup is drawn by the OS and cannot follow the theme. ---------- */
export type SelectOption = { value: string; label: string }

/** Focus stays on the trigger (combobox pattern): arrows move the highlight, Enter or Space picks, Esc closes, letters jump. */
export function Select({ value, onChange, options, id, ariaLabel, className, disabled, size = 'md', align = 'left', bare }: {
  value: string; onChange: (value: string) => void; options: SelectOption[]; id?: string; ariaLabel?: string
  className?: string; disabled?: boolean; size?: 'sm' | 'md'; align?: 'left' | 'right'; bare?: boolean
}) {
  const listId = useId()
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState<{ left?: number; right?: number; minW: number; top?: number; bottom?: number; maxH: number } | null>(null)
  const sel = options.findIndex((o) => o.value === value)
  const small = size === 'sm'

  const place = () => {
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    const below = window.innerHeight - r.bottom - 8
    const above = r.top - 8
    const up = below < 200 && above > below
    // Wide enough for the trigger, then sized to the longest option; anchored to the edge the trigger is aligned to.
    setPos({
      minW: Math.max(r.width, 176), maxH: Math.min(288, up ? above : below),
      ...(align === 'right' ? { right: Math.max(8, window.innerWidth - r.right) } : { left: Math.max(8, r.left) }),
      ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 })
    })
  }

  const show = () => { if (disabled) return; setActive(Math.max(sel, 0)); place(); setOpen(true) }
  const close = () => setOpen(false)
  const pick = (i: number) => { const o = options[i]; if (o) onChange(o.value); close() }

  useLayoutEffect(() => { if (open) list.current?.children[active]?.scrollIntoView({ block: 'nearest' }) }, [open, active])

  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (!btn.current?.contains(t) && !list.current?.contains(t)) close()
    }
    const scroll = (e: Event) => { if (!list.current?.contains(e.target as Node)) close() }
    window.addEventListener('pointerdown', down)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', scroll, true)
    return () => {
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', scroll, true)
    }
  }, [open])

  const onKey = (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const last = options.length - 1
    if (e.key === 'Tab') { close(); return }
    if (e.key === 'Escape') { if (open) { e.preventDefault(); e.stopPropagation(); close() } return }
    if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(e.key)) {
      e.preventDefault()
      if (!open) { show(); return }
      if (e.key === 'ArrowDown') setActive((a) => Math.min(last, a + 1))
      else if (e.key === 'ArrowUp') setActive((a) => Math.max(0, a - 1))
      else if (e.key === 'Home') setActive(0)
      else if (e.key === 'End') setActive(last)
      else pick(active)
      return
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now()
      typed.current = { text: (now - typed.current.at < 600 ? typed.current.text : '') + e.key.toLowerCase(), at: now }
      const from = open ? active : Math.max(sel, 0)
      const order = [...options.keys()].map((i) => (i + from + (typed.current.text.length > 1 ? 0 : 1)) % options.length)
      const hit = order.find((i) => options[i].label.toLowerCase().startsWith(typed.current.text))
      if (hit !== undefined) { if (open) setActive(hit); else onChange(options[hit].value) }
    }
  }

  return (
    <>
      <button ref={btn} id={id} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-label={ariaLabel} aria-activedescendant={open ? `${listId}-${active}` : undefined} disabled={disabled}
        data-no-shortcuts onClick={() => (open ? close() : show())} onKeyDown={onKey}
        className={cx('flex cursor-pointer items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-50',
          bare
            ? 'h-7 rounded-rl-tag px-1.5 text-xs text-rl-muted transition-colors hover:text-rl-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rl-accent'
            : cx(controlCls, small && 'h-8 text-xs', open && 'border-rl-accent ring-1 ring-rl-accent'),
          className)}>
        <span className="min-w-0 flex-1 truncate">{options[sel]?.label ?? ''}</span>
        <Icon name="chevdown" className={cx('h-4 w-4 text-rl-muted transition-transform duration-150', open && 'rotate-180')} />
      </button>
      {open && pos && createPortal(
        <ul ref={list} id={listId} role="listbox" aria-label={ariaLabel}
          style={{ position: 'fixed', left: pos.left, right: pos.right, minWidth: pos.minW, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }}
          className="fade-in z-[80] w-max max-w-[min(26rem,calc(100vw-1rem))] overflow-y-auto rounded-rl-panel border border-rl-divider bg-rl-surface p-1 shadow-rl-overlay">
          {options.map((o, i) => (
            <li key={o.value} id={`${listId}-${i}`} role="option" aria-selected={i === sel}
              onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setActive(i)} onClick={() => pick(i)}
              className={cx('flex cursor-pointer items-center justify-between gap-3 rounded-rl-tag px-2 text-rl-ink', small ? 'h-8 text-xs' : 'h-9 text-sm',
                i === active && 'bg-rl-neutral-wash', i === sel && 'font-medium')}>
              <span className="min-w-0 truncate">{o.label}</span>
              {i === sel && <Icon name="check" className="h-4 w-4 text-rl-accent" />}
            </li>
          ))}
        </ul>, document.body)}
    </>
  )
}

/* ---------- Surfaces ---------- */
export function Panel({ className, children, as: Tag = 'section', ...rest }: {
  className?: string; children: ReactNode; as?: 'section' | 'div' | 'article'; ref?: React.Ref<HTMLElement>
} & React.HTMLAttributes<HTMLElement>) {
  // section/article are plain HTMLElements; typing the tag as one of them lets an HTMLElement ref through for all three.
  const El = Tag as 'section'
  return <El className={cx('rounded-rl-panel border border-rl-hairline bg-rl-surface', className)} {...rest}>{children}</El>
}

export function PanelHeader({ title, aside, className }: { title: ReactNode; aside?: ReactNode; className?: string }) {
  return (
    <div className={cx('flex items-center justify-between gap-3 border-b border-rl-hairline px-4 py-3', className)}>
      <h2 className="text-sm font-semibold text-rl-ink">{title}</h2>
      {aside && <div className="flex items-center gap-2 text-xs text-rl-muted">{aside}</div>}
    </div>
  )
}

export function SectionLabel({ children, id }: { children: ReactNode; id?: string }) {
  return <h3 id={id} className="mb-2 text-xs font-medium text-rl-muted">{children}</h3>
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold leading-tight tracking-tight text-rl-ink">{title}</h1>
        {description && <p className="mt-1 max-w-2xl text-sm text-rl-muted">{description}</p>}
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
    const c = animate(0, target, { duration: 0.6, ease: [0.22, 1, 0.36, 1], onUpdate: (v) => setShown(Math.round(v)) })
    return () => c.stop()
  }, [inView, target, reduce])
  return <span ref={ref}>{target === null ? value : shown}</span>
}

export function Stat({ label, value, tone, to, hint }: { label: string; value: ReactNode; tone?: 'danger' | 'brand' | 'warn' | 'ok'; to?: string; hint?: string }) {
  // Colour only where it carries meaning: a gap or a risk. The accent stays reserved for actions, so "brand" reads as ink.
  const color = tone === 'danger' ? 'text-rl-gap' : tone === 'warn' ? 'text-rl-partial' : tone === 'ok' ? 'text-rl-covered' : 'text-rl-ink'
  const body = (
    <>
      <div className="text-xs font-medium text-rl-muted">{label}</div>
      <div className={cx('data mt-2 text-3xl font-semibold leading-none', color)}><CountUp value={value} /></div>
      {hint && <div className="mt-2 text-xs text-rl-muted">{hint}</div>}
    </>
  )
  const cls = 'block rounded-rl-panel border border-rl-hairline bg-rl-surface p-4'
  return to
    ? <Link to={to} className={cx(cls, 'transition-colors duration-150 hover:border-rl-divider')}>{body}</Link>
    : <div className={cls}>{body}</div>
}

/* ---------- Brand + theme ---------- */
export function Logo({
  className,
  variant = 'mark',
  size = 'md',
  showWordmark = true,
}: {
  className?: string
  variant?: 'mark' | 'full' | 'icon-only'
  size?: 'sm' | 'md' | 'lg'
  showWordmark?: boolean
}) {
  const [theme] = useTheme()
  const dark = theme === 'dark'

  const sizeCls = {
    sm: 'h-6 w-6',
    md: 'h-8 w-8',
    lg: 'h-10 w-10',
  }[size]

  const textCls = {
    sm: 'text-sm font-semibold tracking-tight',
    md: 'text-[17px] font-semibold tracking-tight',
    lg: 'text-xl font-bold tracking-tight',
  }[size]

  if (variant === 'full') {
    return (
      <span className={cx('inline-flex items-center', className)}>
        <img
          src={dark ? '/dark_logo_clean.png' : '/light_logo_clean.png'}
          alt="RegLens Logo"
          className={cx(
            'object-contain select-none',
            size === 'sm' ? 'h-7 w-auto' : size === 'lg' ? 'h-14 w-auto' : 'h-10 w-auto',
          )}
        />
      </span>
    )
  }

  if (variant === 'icon-only') {
    return (
      <img
        src={dark ? '/dark_icon.png' : '/light_icon.png'}
        alt="RegLens Mark"
        className={cx('rounded-md object-contain shrink-0 select-none', sizeCls, className)}
      />
    )
  }

  return (
    <span className={cx('inline-flex items-center gap-2.5', className)}>
      <img
        src={dark ? '/dark_icon.png' : '/light_icon.png'}
        alt="RegLens Mark"
        className={cx('rounded-md object-contain shrink-0 select-none', sizeCls)}
      />
      {showWordmark && (
        <span className={cx('leading-none text-rl-ink', textCls)}>
          RegLens
        </span>
      )}
    </span>
  )
}

export function ThemeToggle({ className }: { className?: string }) {
  const [theme, setTheme] = useTheme()
  const dark = theme === 'dark'
  return (
    <button type="button" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-pressed={dark}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'} title={dark ? 'Light mode' : 'Dark mode'}
      className={cx('grid h-9 w-9 place-items-center rounded-full border-none border-rl-divider text-rl-muted transition-colors duration-150 hover:bg-rl-neutral-wash hover:text-rl-ink', className)}>
      <Icon name={dark ? 'sun' : 'moon'} className="h-[18px] w-[18px]" />
    </button>
  )
}

/** Split layout for sign-in and sign-up: the form on the left, what the product guarantees on the right, one hairline between. */
export function AuthShell({ children, points }: { children: ReactNode; points: { icon: string; text: string }[] }) {
  return (
    <div className="grid min-h-dvh bg-rl-canvas text-rl-ink lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <main id="main" className="flex flex-col bg-rl-surface px-6 py-6 sm:px-10">
        <div className="flex items-center justify-between">
          <Link to="/" className="py-1" aria-label="RegLens home"><Logo /></Link>
          <ThemeToggle />
        </div>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">{children}</div>
        <p className="text-xs text-rl-muted">AI output in RegLens is labelled until an officer approves it.</p>
      </main>
      <aside aria-hidden="true" className="hidden border-l border-rl-hairline bg-rl-canvas lg:block">
        <div className="flex h-full flex-col justify-center gap-8 p-14 xl:p-20">
          <Logo variant="full" size="lg" className="self-start -ml-2" />
          <p className="max-w-md text-3xl font-semibold leading-tight tracking-tight">AI proposes. An officer decides.</p>
          <ul className="grid max-w-md gap-4 text-sm text-rl-muted">
            {points.map((p) => (
              <li key={p.text} className="flex items-start gap-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-rl-panel border border-rl-hairline bg-rl-surface text-rl-ink"><Icon name={p.icon} className="h-4 w-4" /></span>
                <span className="pt-1">{p.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  )
}

/* ---------- Feedback: callouts, empty states, skeletons, toasts ---------- */
const CALLOUT: Record<string, { cls: string; icon: string }> = {
  info: { cls: 'border-rl-divider bg-rl-neutral-wash text-rl-ink', icon: 'info' },
  warn: { cls: 'border-rl-partial/30 bg-rl-partial-wash text-rl-partial', icon: 'alert' },
  danger: { cls: 'border-rl-gap/30 bg-rl-gap-wash text-rl-gap', icon: 'alert' },
  ok: { cls: 'border-rl-covered/30 bg-rl-covered-wash text-rl-covered', icon: 'check' },
  neutral: { cls: 'border-rl-divider bg-rl-neutral-wash text-rl-muted', icon: 'lock' },
}

export function Callout({ tone = 'info', title, children, action, role }: { tone?: keyof typeof CALLOUT; title?: string; children?: ReactNode; action?: ReactNode; role?: 'alert' | 'status' }) {
  const c = CALLOUT[tone]
  return (
    <div role={role ?? (tone === 'danger' ? 'alert' : undefined)} className={cx('flex items-start gap-2.5 rounded-rl-panel border px-3.5 py-3 text-sm', c.cls)}>
      <Icon name={c.icon} className="mt-0.5 h-4 w-4" />
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={cx(title && 'mt-0.5', 'text-rl-ink/85')}>{children}</div>}
      </div>
      {action}
    </div>
  )
}

export function EmptyState({ icon = 'inbox', title, children, action }: { icon?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <span className="mb-3 grid h-10 w-10 place-items-center rounded-rl-panel border border-rl-hairline bg-rl-neutral-wash text-rl-muted"><Icon name={icon} className="h-5 w-5" /></span>
      <h3 className="text-sm font-semibold text-rl-ink">{title}</h3>
      {children && <p className="mt-1 max-w-sm text-sm text-rl-muted">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export const Skeleton = ({ className }: { className?: string }) => <div className={cx('animate-pulse rounded-rl-panel bg-rl-neutral-wash', className)} aria-hidden="true" />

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
    <div key={t.id} className="pointer-events-auto flex max-w-lg items-start gap-2.5 rounded-rl-panel border border-rl-divider bg-rl-surface px-4 py-3 text-sm text-rl-ink shadow-rl-overlay">
      <Icon name={t.tone === 'danger' ? 'alert' : t.tone === 'ok' ? 'check' : 'info'}
        className={cx('mt-0.5 h-4 w-4', t.tone === 'danger' ? 'text-rl-gap' : t.tone === 'ok' ? 'text-rl-covered' : 'text-rl-muted')} />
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
/** Confidence below 0.6 is always flagged; the same threshold the review queue uses. */
export const confidenceTone = (c: number): { tone: Tone; label: string; bar: string } =>
  c < 0.6 ? { tone: 'danger', label: 'Needs careful review', bar: 'bg-rl-sev-high' }
    : c < 0.8 ? { tone: 'warn', label: 'Moderate', bar: 'bg-rl-partial' }
      : { tone: 'ok', label: 'High', bar: 'bg-rl-covered' }

export function ConfidenceMeter({ value, label, weight, compact }: { value: number; label?: string; weight?: string; compact?: boolean }) {
  const t = confidenceTone(value)
  return (
    <div className="flex items-center gap-2.5" role="meter" aria-valuemin={0} aria-valuemax={1} aria-valuenow={value} aria-label={label ?? 'Confidence'}>
      {label && <span className={cx('shrink-0 text-xs text-rl-muted', compact ? 'w-32' : 'w-40')}>{label}{weight && <span className="data"> · {weight}</span>}</span>}
      <div className="h-1.5 flex-1 overflow-hidden rounded-rl-tag bg-rl-neutral-wash">
        <motion.div className={cx('h-full rounded-rl-tag', t.bar)} initial={{ width: 0 }}
          animate={{ width: `${Math.max(3, Math.round(value * 100))}%` }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }} />
      </div>
      <span className="data w-9 text-right text-xs font-medium text-rl-ink">{value.toFixed(2)}</span>
    </div>
  )
}

export function useTitle(title: string) {
  useEffect(() => { document.title = `${title} · RegLens` }, [title])
}
