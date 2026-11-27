// All backend calls go through here. The Vite proxy maps /api -> http://localhost:8000.
export type Role = 'officer' | 'control_owner' | 'head_of_compliance'

let role: Role = 'officer'
export const setRole = (r: Role) => { role = r }
export const getRole = () => role

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', 'X-Role': role, ...(init.headers ?? {}) },
  })
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  return res.json() as Promise<T>
}
