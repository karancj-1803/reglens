import { lazy, Suspense, useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { getRole, setRole, type Role } from './api'
import Review from './pages/Review'
import { Icon, Skeleton, Toaster, cx } from './ui'

// Review is the daily landing screen, so it ships in the entry bundle. The rest load on first visit;
// this keeps recharts (Dashboard only) out of the Review path.
const Circulars = lazy(() => import('./pages/Circulars'))
const Amendments = lazy(() => import('./pages/Amendments'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const AuditLog = lazy(() => import('./pages/AuditLog'))

const NAV = [
  { to: '/review', label: 'Review', icon: 'review' },
  { to: '/circulars', label: 'Circulars', icon: 'file' },
  { to: '/amendments', label: 'Amendments', icon: 'diff' },
  { to: '/dashboard', label: 'Dashboard', icon: 'chart' },
  { to: '/audit', label: 'Audit log', icon: 'ledger' },
]

const ROLES: { value: Role; label: string }[] = [
  { value: 'officer', label: 'Compliance Officer' },
  { value: 'control_owner', label: 'Control Owner' },
  { value: 'head_of_compliance', label: 'Head of Compliance' },
]

function PageFallback() {
  return (
    <div className="space-y-4" aria-busy="true">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-40 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
    </div>
  )
}

export default function App() {
  const [role, setRoleState] = useState<Role>(getRole())
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:text-sm focus:text-white">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-line bg-surface/95 backdrop-blur">
        {/* From lg the nav sits inline; below lg it wraps to its own row of labelled tabs, so no section is an unlabelled icon. */}
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-3 px-4 sm:gap-x-6 sm:px-6">
          <Link to="/review" className="flex h-14 shrink-0 items-center gap-2.5" aria-label="RegLens home">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-white shadow-sm">
              <Icon name="shield" className="h-[18px] w-[18px]" />
            </span>
            <span className="font-serif text-lg font-semibold tracking-tight">RegLens</span>
          </Link>

          <nav aria-label="Main"
            className="-mx-4 flex w-[calc(100%+2rem)] items-stretch overflow-x-auto border-t border-line max-lg:order-last sm:-mx-6 sm:w-[calc(100%+3rem)] lg:mx-0 lg:w-auto lg:min-w-0 lg:border-t-0">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to}
                className={({ isActive }) => cx(
                  'relative flex shrink-0 items-center justify-center font-medium transition-colors duration-150',
                  'h-12 min-w-[4.5rem] flex-1 flex-col gap-0.5 px-1 text-xs',
                  'lg:h-14 lg:flex-none lg:flex-row lg:gap-1.5 lg:px-3 lg:text-sm',
                  isActive ? 'text-brand after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand' : 'text-muted hover:text-ink')}>
                <Icon name={n.icon} className="h-4 w-4" />
                <span>{n.label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex h-14 shrink-0 items-center gap-3">
            <p className="hidden items-center gap-1.5 text-xs text-muted xl:flex">
              <Icon name="spark" className="h-3.5 w-3.5 text-accent" />AI proposes, the officer decides
            </p>
            <label htmlFor="role" className="sr-only">Viewing as</label>
            <select id="role" value={role}
              onChange={(e) => { setRole(e.target.value as Role); setRoleState(e.target.value as Role) }}
              className="h-8 max-w-44 rounded-lg border border-line-strong bg-surface px-2 text-xs font-medium text-ink shadow-sm transition-[border-color,box-shadow] duration-150 hover:border-faint focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25 sm:max-w-none sm:text-sm">
              {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6">
        <Suspense fallback={<PageFallback />}>
          <Routes key={role}>
            <Route path="/" element={<Navigate to="/review" replace />} />
            <Route path="/review" element={<Review />} />
            <Route path="/circulars" element={<Circulars />} />
            <Route path="/amendments" element={<Amendments />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/audit" element={<AuditLog />} />
            <Route path="*" element={<Navigate to="/review" replace />} />
          </Routes>
        </Suspense>
      </main>
      <Toaster />
    </div>
  )
}
