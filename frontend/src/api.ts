// All backend calls go through here. The Vite proxy maps /api -> http://localhost:8000.
import { useEffect, useState, useSyncExternalStore } from 'react'

export type Role = 'officer' | 'control_owner' | 'head_of_compliance'
export type User = { id: number; email: string; name: string; role: Role }
type Session = { token: string; user: User }

export const ROLE_LABEL: Record<Role, string> = {
  officer: 'Compliance Officer',
  control_owner: 'Control Owner',
  head_of_compliance: 'Head of Compliance',
}

/* ---------- Session: a signed token from POST /auth/login, kept in localStorage ---------- */
const KEY = 'reglens.session'

function load(): Session | null {
  try {
    const raw = localStorage.getItem(KEY)
    const s = raw ? (JSON.parse(raw) as Session) : null
    return s?.token && s.user?.role ? s : null
  } catch { return null }
}

let session: Session | null = load()
const listeners = new Set<() => void>()

function setSession(s: Session | null) {
  session = s
  try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY) } catch { /* private mode: stay signed in for this tab only */ }
  listeners.forEach((l) => l())
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
export const useSession = () => useSyncExternalStore(subscribe, () => session)
export const getUser = () => session?.user ?? null
export const getRole = (): Role => session?.user.role ?? 'officer'
export const signOut = () => setSession(null)

// Another tab signing in or out should be reflected here too.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === KEY) { session = load(); listeners.forEach((l) => l()) } })
}

export async function signIn(email: string, password: string): Promise<User> {
  const res = await fetch('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }),
  })
  if (!res.ok) throw new Error(await errorText(res))
  const s = (await res.json()) as Session
  setSession(s)
  return s.user
}

export async function signUp(name: string, email: string, password: string, role?: Role): Promise<User> {
  const res = await fetch('/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, email, password, role }),
  })
  if (!res.ok) throw new Error(await errorText(res))
  const s = (await res.json()) as Session
  setSession(s)
  return s.user
}

export type DemoAccounts = { accounts: { email: string; name: string; role: Role }[]; password: string }
export const demoAccounts = (): Promise<DemoAccounts> =>
  fetch('/api/auth/demo-accounts').then((r) => (r.ok ? r.json() : { accounts: [], password: '' })).catch(() => ({ accounts: [], password: '' }))

/** FastAPI error bodies are {"detail": "..."}; show that rather than the raw JSON. */
export async function errorText(res: Response): Promise<string> {
  const text = await res.text()
  try {
    const d = (JSON.parse(text) as { detail?: unknown }).detail
    if (typeof d === 'string') return d
  } catch { /* not JSON */ }
  return text || `${res.status} ${res.statusText}`
}

/* ---------- Requests ---------- */

/** fetch with the bearer token. A 401 means the token expired or was revoked: drop it so the route guard shows sign-in. */
export async function authFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (session) headers.set('Authorization', `Bearer ${session.token}`)
  const res = await fetch(`/api${path}`, { ...init, headers })
  if (res.status === 401 && session) setSession(null)
  return res
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await authFetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  return res.json() as Promise<T>
}

/** Download an authenticated file. A plain <a href> cannot send the token, so fetch it and save the blob. */
export async function downloadFile(path: string, filename: string) {
  const res = await authFetch(path)
  if (!res.ok) throw new Error(await errorText(res))
  const url = URL.createObjectURL(await res.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** Open an authenticated file in a new tab. The tab is opened first, in the click, so popup blockers allow it. */
export async function openFile(path: string) {
  const tab = window.open('', '_blank')
  try {
    const res = await authFetch(path)
    if (!res.ok) throw new Error(await errorText(res))
    const url = URL.createObjectURL(await res.blob())
    if (tab) tab.location.href = url
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (e) {
    tab?.close()
    throw e
  }
}

/** An authenticated image for an <img>, which cannot send headers itself. */
export function useAuthedImage(path: string | null): { url: string | null; status: 'loading' | 'ok' | 'error' } {
  const [state, setState] = useState<{ path: string | null; url: string | null; status: 'loading' | 'ok' | 'error' }>({ path: null, url: null, status: 'loading' })
  useEffect(() => {
    if (!path) return
    let url: string | null = null
    let cancelled = false
    authFetch(path)
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        url = URL.createObjectURL(await res.blob())
        if (!cancelled) setState({ path, url, status: 'ok' })
      })
      .catch(() => { if (!cancelled) setState({ path, url: null, status: 'error' }) })
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url) }
  }, [path])
  // Until the fetch for the current path lands, report loading rather than the previous image.
  return state.path === path ? state : { url: null, status: 'loading' }
}
