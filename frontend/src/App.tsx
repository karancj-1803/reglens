import { lazy, Suspense, type ReactNode } from 'react'
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { ROLE_LABEL, signOut, useSession } from './api'
import Landing from './pages/Landing'
import { Badge, Icon, Skeleton, Toaster, cx } from './ui'

// The landing page is the entry bundle. Everything behind sign-in loads on first visit, which also
// keeps recharts (Dashboard only) out of every other path.
const Login = lazy(() => import('./pages/Login'))
const Signup = lazy(() => import('./pages/Signup'))
const Review = lazy(() => import('./pages/Review'))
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

/** Everything under the guard needs a session. The API enforces this too; this only picks the screen. */
function RequireAuth({ children }: { children: ReactNode }) {
  const session = useSession()
  const location = useLocation()
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return children
}

function AppShell() {
  const session = useSession()
  const user = session?.user
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:text-sm focus:text-white">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-line bg-surface/95 backdrop-blur">
        {/* From lg the nav sits inline; below lg it wraps to its own row of labelled tabs, so no section is an unlabelled icon. */}
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-3 px-4 sm:gap-x-6 sm:px-6">
          <Link to="/" className="flex h-14 shrink-0 items-center gap-2.5" aria-label="RegLens home">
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
            {user && (
              <div className="flex items-center gap-2.5">
                <div className="hidden min-w-0 text-right leading-tight sm:block">
                  <p className="max-w-40 truncate text-sm font-medium">{user.name || user.email}</p>
                  <p className="text-xs text-muted">{ROLE_LABEL[user.role]}</p>
                </div>
                <Badge tone="brand" className="sm:hidden">{ROLE_LABEL[user.role]}</Badge>
                <button type="button" onClick={signOut}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted ring-1 ring-inset ring-line-strong transition-colors hover:bg-paper hover:text-ink sm:text-sm">
                  <Icon name="logout" className="h-4 w-4" />Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6">
        <Suspense fallback={<PageFallback />}>
          {/* Keyed by user so a different account never sees the previous account's loaded state. */}
          <Outlet key={user?.id} />
        </Suspense>
      </main>
    </div>
  )
}

export default function App() {
  return (
    <>
      <Suspense fallback={<div className="min-h-dvh bg-paper" aria-busy="true" />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route element={<RequireAuth><AppShell /></RequireAuth>}>
            <Route path="/review" element={<Review />} />
            <Route path="/circulars" element={<Circulars />} />
            <Route path="/amendments" element={<Amendments />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/audit" element={<AuditLog />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <Toaster />
    </>
  )
}
