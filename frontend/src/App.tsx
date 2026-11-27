import { useState } from 'react'
import { Link, NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { getRole, setRole, type Role } from './api'
import Amendments from './pages/Amendments'
import AuditLog from './pages/AuditLog'
import Circulars from './pages/Circulars'
import Dashboard from './pages/Dashboard'
import Review from './pages/Review'
import { Icon, Toaster, cx } from './ui'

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

export default function App() {
  const [role, setRoleState] = useState<Role>(getRole())
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-brand focus:px-3 focus:py-2 focus:text-sm focus:text-white">
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 px-4 sm:gap-6 sm:px-6">
          <Link to="/review" className="flex shrink-0 items-center gap-2.5" aria-label="RegLens home">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-white shadow-sm">
              <Icon name="shield" className="h-[18px] w-[18px]" />
            </span>
            <span className="hidden font-serif text-lg font-semibold tracking-tight sm:inline">RegLens</span>
          </Link>

          <nav aria-label="Main" className="flex min-w-0 items-center overflow-x-auto">
            {NAV.map((n) => (
              <NavLink key={n.to} to={n.to}
                className={({ isActive }) => cx(
                  'relative flex h-14 shrink-0 items-center gap-1.5 px-2 text-sm font-medium transition-colors duration-150 sm:px-3',
                  isActive ? 'text-brand after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-brand' : 'text-muted hover:text-ink')}>
                <Icon name={n.icon} className="h-4 w-4" />
                <span className="sr-only lg:not-sr-only">{n.label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex shrink-0 items-center gap-3">
            <p className="hidden items-center gap-1.5 text-xs text-muted xl:flex">
              <Icon name="spark" className="h-3.5 w-3.5 text-accent" />AI proposes, the officer decides
            </p>
            <label htmlFor="role" className="sr-only">Viewing as</label>
            <select id="role" value={role}
              onChange={(e) => { setRole(e.target.value as Role); setRoleState(e.target.value as Role) }}
              className="h-8 w-28 rounded-lg border border-line-strong bg-surface px-2 text-xs font-medium sm:w-auto text-ink shadow-sm transition-[border-color,box-shadow] duration-150 hover:border-faint focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25 sm:text-sm">
              {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6">
        <Routes key={role}>
          <Route path="/" element={<Navigate to="/review" replace />} />
          <Route path="/review" element={<Review />} />
          <Route path="/circulars" element={<Circulars />} />
          <Route path="/amendments" element={<Amendments />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/audit" element={<AuditLog />} />
          <Route path="*" element={<Navigate to="/review" replace />} />
        </Routes>
      </main>
      <Toaster />
    </div>
  )
}
