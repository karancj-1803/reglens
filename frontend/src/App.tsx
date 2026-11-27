import { useState } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router-dom'
import { getRole, setRole, type Role } from './api'
import Dashboard from './pages/Dashboard'
import Circulars from './pages/Circulars'
import Review from './pages/Review'
import AuditLog from './pages/AuditLog'
import Amendments from './pages/Amendments'

const links = [['/review', 'Review'], ['/circulars', 'Circulars'], ['/amendments', 'Amendments'], ['/dashboard', 'Dashboard'], ['/audit', 'Audit log']]

export default function App() {
  const [role, setRoleState] = useState<Role>(getRole())
  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="flex items-center gap-6 border-b bg-white px-6 py-3">
        <span className="text-lg font-semibold">RegLens</span>
        <nav className="flex gap-4 text-sm">
          {links.map(([to, label]) => (
            <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'font-semibold text-indigo-700' : 'text-slate-600')}>
              {label}
            </NavLink>
          ))}
        </nav>
        <select className="ml-auto rounded border px-2 py-1 text-sm" value={role}
          onChange={(e) => { setRole(e.target.value as Role); setRoleState(e.target.value as Role) }}>
          <option value="officer">Compliance Officer</option>
          <option value="control_owner">Control Owner</option>
          <option value="head_of_compliance">Head of Compliance</option>
        </select>
      </header>
      <main className="p-6">
        <Routes>
          <Route path="/" element={<Navigate to="/review" replace />} />
          <Route path="/review" element={<Review />} />
          <Route path="/circulars" element={<Circulars />} />
          <Route path="/amendments" element={<Amendments />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/audit" element={<AuditLog />} />
        </Routes>
      </main>
    </div>
  )
}
