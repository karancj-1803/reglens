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
const Actions = lazy(() => import('./pages/Actions'))
const Register = lazy(() => import('./pages/Register'))
const Circulars = lazy(() => import('./pages/Circulars'))
const Amendments = lazy(() => import('./pages/Amendments'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const AuditLog = lazy(() => import('./pages/AuditLog'))
const PolicyChat = lazy(() => import('./pages/PolicyChat'))
const DpdpScanner = lazy(() => import('./pages/DpdpScanner'))

const NAV = [
  { to: '/review', label: 'Review', icon: 'review' },
  { to: '/actions', label: 'Actions', icon: 'check' },
  { to: '/circulars', label: 'Circulars', icon: 'file' },
  { to: '/register', label: 'Register', icon: 'scale' },
  { to: '/amendments', label: 'Amendments', icon: 'diff' },
  { to: '/dashboard', label: 'Dashboard', icon: 'chart' },
  { to: '/policy-chat', label: 'Policy chatbot', icon: 'chat' },
  { to: '/dpdp', label: 'DPDP scanner', icon: 'scan' },
  { to: '/audit', label: 'Audit log', icon: 'ledger' },
]

function PageFallback() {
  return (
    <div className="space-y-4" aria-busy="true">
      <span className="sr-only">Loading</span>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-40" />
      <Skeleton className="h-64" />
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
    <nav aria-label="Main" className="grid gap-0.5">
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} onClick={onNavigate}
          className={({ isActive }) => cx(
            'relative flex h-9 items-center gap-2.5 rounded-rl-panel px-3 text-sm font-medium transition-colors duration-150',
            isActive ? 'bg-rl-neutral-wash text-rl-ink' : 'text-rl-muted hover:bg-rl-neutral-wash hover:text-rl-ink')}>
          {({ isActive }) => (
            <>
              {isActive && <span aria-hidden="true" className="absolute -left-3 top-2 h-5 w-0.5 bg-rl-accent" />}
              <Icon name={n.icon} className="h-4 w-4" />
              <span>{n.label}</span>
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
    <div className="flex h-full flex-col px-3 py-4">
      <Link to="/" onClick={onNavigate} className="mb-6 block px-2" aria-label="RegLens home"><Logo /></Link>
      <NavList onNavigate={onNavigate} />
      <div className="mt-auto space-y-3">
        {user && (
          <div className="flex items-center gap-2.5 px-1 py-1">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-rl-panel border border-rl-hairline bg-rl-neutral-wash text-sm font-semibold uppercase text-rl-ink" aria-hidden="true">
              {(user.name || user.email).charAt(0)}
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-semibold text-rl-ink">{user.name || user.email}</p>
              <p className="text-xs text-rl-muted">{ROLE_LABEL[user.role]}</p>
            </div>
            <button type="button" onClick={signOut} aria-label="Sign out" title="Sign out"
              className="grid h-8 w-8 shrink-0 place-items-center rounded-rl-panel text-rl-muted transition-colors hover:bg-rl-neutral-wash hover:text-rl-ink">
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
    <div className="min-h-dvh bg-rl-canvas text-rl-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-rl-panel focus:bg-rl-accent focus:px-3 focus:py-2 focus:text-sm focus:text-rl-on-accent">
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-rl-hairline bg-rl-surface lg:block">
        <SidebarBody />
      </aside>

      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.button type="button" aria-label="Close menu" onClick={() => setOpen(false)}
              className="absolute inset-0 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
            <motion.aside role="dialog" aria-modal="true" aria-label="Navigation"
              className="absolute inset-y-0 left-0 w-72 max-w-[85vw] border-r border-rl-hairline bg-rl-surface shadow-rl-overlay"
              initial={{ x: '-100%' }} animate={{ x: 0 }} exit={{ x: '-100%' }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
              <SidebarBody onNavigate={() => setOpen(false)} />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 border-b border-rl-hairline bg-rl-canvas">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6">
            <button type="button" onClick={() => setOpen(true)} aria-label="Open menu"
              className="grid h-9 w-9 place-items-center rounded-rl-panel border border-rl-divider text-rl-muted hover:bg-rl-neutral-wash lg:hidden">
              <Icon name="menu" className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden text-rl-muted sm:inline">Compliance Copilot</span>
              <Icon name="chevron" className="hidden h-3.5 w-3.5 text-rl-muted sm:block" />
              <span className="truncate font-semibold">{current?.label ?? 'Workspace'}</span>
            </div>
            <div className="ml-auto flex items-center gap-2">
              <ThemeToggle />
            </div>
          </div>
        </header>

        <main id="main" className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6">
          <Suspense fallback={<PageFallback />}>
            {/* Keyed by route so each screen fades in; keyed by user so another account never sees stale state. */}
            <motion.div key={location.pathname + (user?.id ?? '')} initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              transition={{ duration: 0.15 }}>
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
      <Suspense fallback={<div className="min-h-dvh bg-rl-canvas" aria-busy="true" />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route element={<RequireAuth><AppShell /></RequireAuth>}>
            <Route path="/review" element={<Review />} />
            <Route path="/actions" element={<Actions />} />
            <Route path="/circulars" element={<Circulars />} />
            <Route path="/register" element={<Register />} />
            <Route path="/amendments" element={<Amendments />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/policy-chat" element={<PolicyChat />} />
            <Route path="/dpdp" element={<DpdpScanner />} />
            <Route path="/audit" element={<AuditLog />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
      <Toaster />
    </>
  )
}
