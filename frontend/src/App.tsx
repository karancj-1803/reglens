import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { ROLE_LABEL, signOut, useSession } from './api'
import Landing from './pages/Landing'
import { Icon, Logo, Skeleton, ThemeToggle, Toaster, cx } from './ui'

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
      <Skeleton className="h-40 rounded-2xl" />
      <Skeleton className="h-64 rounded-2xl" />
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

function NavList({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="grid gap-1">
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} onClick={onNavigate}
          className={({ isActive }) => cx(
            'group relative flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors duration-150',
            isActive ? 'text-white' : 'text-on-navy/70 hover:bg-white/5 hover:text-white')}>
          {({ isActive }) => (
            <>
              {isActive && (
                <motion.span layoutId="nav-active" aria-hidden="true"
                  className="absolute inset-0 rounded-xl bg-white/10 ring-1 ring-white/10"
                  transition={{ type: 'spring', stiffness: 420, damping: 36 }} />
              )}
              {isActive && <span aria-hidden="true" className="absolute -left-3 top-2.5 h-6 w-1 rounded-r-full bg-brand" />}
              <Icon name={n.icon} className={cx('relative h-[18px] w-[18px] transition-colors', isActive ? 'text-brand' : 'group-hover:text-brand')} />
              <span className="relative">{n.label}</span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const user = useSession()?.user
  return (
    <div className="flex h-full flex-col px-3 py-5">
      <Link to="/" onClick={onNavigate} className="mb-8 block px-2" aria-label="RegLens home"><Logo onDark /></Link>
      <NavList onNavigate={onNavigate} />
      <div className="mt-auto space-y-3">
        <p className="flex items-start gap-2 rounded-xl bg-white/5 px-3 py-3 text-xs leading-relaxed text-on-navy/75 ring-1 ring-white/10">
          <Icon name="spark" className="mt-0.5 h-3.5 w-3.5 text-accent" />
          <span>AI proposes.<br /><b className="font-semibold text-white">The officer decides.</b></span>
        </p>
        {user && (
          <div className="flex items-center gap-2.5 rounded-xl px-2 py-1.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand/20 text-sm font-bold uppercase text-brand ring-1 ring-brand/30" aria-hidden="true">
              {(user.name || user.email).charAt(0)}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-semibold text-white">{user.name || user.email}</p>
              <p className="text-xs text-on-navy/65">{ROLE_LABEL[user.role]}</p>
            </div>
            <button type="button" onClick={signOut} aria-label="Sign out" title="Sign out"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-on-navy/70 transition-colors hover:bg-white/10 hover:text-white">
              <Icon name="logout" className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function AppShell() {
  const session = useSession()
  const user = session?.user
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const current = NAV.find((n) => location.pathname.startsWith(n.to))

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:text-sm focus:text-on-brand">
        Skip to content
      </a>

      <aside className="navy-field fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-white/5 lg:block">
        <SidebarBody />
      </aside>

      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.button type="button" aria-label="Close menu" onClick={() => setOpen(false)}
              className="absolute inset-0 bg-black/55 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            <motion.aside role="dialog" aria-modal="true" aria-label="Navigation"
              className="navy-field absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-pop"
              initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={{ type: 'spring', stiffness: 380, damping: 40 }}>
              <SidebarBody onNavigate={() => setOpen(false)} />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-line bg-paper/80 backdrop-blur-xl">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
            <button type="button" onClick={() => setOpen(true)} aria-label="Open menu"
              className="grid h-9 w-9 place-items-center rounded-lg text-muted ring-1 ring-inset ring-line-strong hover:bg-neutral-soft lg:hidden">
              <Icon name="menu" className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-faint sm:inline">Compliance Copilot</span>
              <Icon name="chevron" className="hidden h-3.5 w-3.5 text-faint sm:block" />
              <span className="truncate font-semibold">{current?.label ?? 'Workspace'}</span>
            </div>
            <div className="ml-auto flex items-center gap-2">
              {user && <span className="hidden rounded-full bg-brand-soft px-2.5 py-1 text-xs font-semibold text-brand ring-1 ring-inset ring-brand/20 sm:inline">{ROLE_LABEL[user.role]}</span>}
              <ThemeToggle />
            </div>
          </div>
        </header>

        <main id="main" className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6">
          <Suspense fallback={<PageFallback />}>
            {/* Keyed by route so each screen eases in; keyed by user so another account never sees stale state. */}
            <motion.div key={location.pathname + (user?.id ?? '')} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}>
              <Outlet key={user?.id} />
            </motion.div>
          </Suspense>
        </main>
      </div>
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
