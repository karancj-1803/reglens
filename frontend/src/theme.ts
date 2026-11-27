import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'
const KEY = 'reglens-theme'

function stored(): Theme | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch { return null }
}

const systemTheme = (): Theme => (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
const listeners = new Set<() => void>()

export function currentTheme(): Theme {
  return (document.documentElement.dataset.theme as Theme | undefined) ?? stored() ?? systemTheme()
}

function apply(t: Theme) {
  document.documentElement.dataset.theme = t
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#0b1523' : '#14243a')
  listeners.forEach((f) => f())
}

export function setTheme(t: Theme) {
  const root = document.documentElement
  root.classList.add('theme-fade')
  apply(t)
  try { localStorage.setItem(KEY, t) } catch { /* private mode: the choice just won't persist */ }
  window.setTimeout(() => root.classList.remove('theme-fade'), 320)
}

/** Call once at startup: honour the saved choice, else the OS, and follow the OS until the user chooses. */
export function initTheme() {
  apply(stored() ?? systemTheme())
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (!stored()) apply(e.matches ? 'dark' : 'light')
  })
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const theme = useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb) } },
    currentTheme,
  )
  return [theme, setTheme]
}
