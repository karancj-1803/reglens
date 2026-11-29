import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ROLE_LABEL, demoAccounts, signIn, useSession, type DemoAccounts } from '../api'
import { AuthShell, Button, Callout, Field, Icon, controlCls, cx, useTitle } from '../ui'

export default function Login() {
  useTitle('Sign in')
  const uid = useId()
  const nav = useNavigate()
  const session = useSession()
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/review'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [demo, setDemo] = useState<DemoAccounts>({ accounts: [], password: '' })

  useEffect(() => { demoAccounts().then(setDemo) }, [])

  if (session) return <Navigate to={from} replace />

  const submit = async (e: string, p: string, key: string) => {
    setBusy(key)
    setError('')
    try {
      await signIn(e, p)
      nav(from, { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in. Try again.')
      setBusy(null)
    }
  }

  const onSubmit = (ev: FormEvent) => {
    ev.preventDefault()
    if (email.trim() && password) submit(email, password, 'form')
  }

  return (
    <AuthShell points={[
      { icon: 'file', text: 'Every finding quotes the circular and points to the page.' },
      { icon: 'review', text: 'Nothing is approved until a Compliance Officer decides.' },
      { icon: 'ledger', text: 'Each decision is written to a tamper-evident audit log.' },
    ]}>
          <h1 className="text-[34px] font-semibold leading-tight tracking-tight">Welcome back</h1>
          <p className="mt-1.5 text-sm text-rl-muted">Sign in to open the review workspace.</p>

          <form onSubmit={onSubmit} className="mt-6 grid gap-4" noValidate>
            {error && <Callout tone="danger" title="Could not sign in">{error}</Callout>}
            <Field label="Email" htmlFor={`${uid}-email`}>
              <input id={`${uid}-email`} type="email" name="email" autoComplete="username" required autoFocus
                value={email} onChange={(e) => setEmail(e.target.value)} className={controlCls} />
            </Field>
            <Field label="Password" htmlFor={`${uid}-password`}>
              <div className="relative">
                <input id={`${uid}-password`} type={show ? 'text' : 'password'} name="password" autoComplete="current-password" required
                  value={password} onChange={(e) => setPassword(e.target.value)} className={cx(controlCls, 'w-full pr-10')} />
                <button type="button" aria-pressed={show} onClick={() => setShow((v) => !v)}
                  aria-label={show ? 'Hide password' : 'Show password'}
                  title={show ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex items-center justify-center rounded-r-rl-panel px-3 text-rl-muted transition-colors hover:text-rl-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rl-accent">
                  <Icon name={show ? 'eyeoff' : 'eye'} className="h-4 w-4" />
                </button>
              </div>
            </Field>
            <Button type="submit" variant="primary" loading={busy === 'form'} disabled={!!busy || !email.trim() || !password} size="lg" className="w-full">
              Sign in
            </Button>
          </form>

          <p className="mt-6 text-sm text-rl-muted">New to RegLens? <Link to="/signup" className="font-medium text-rl-accent underline underline-offset-2">Create an account</Link></p>

          {demo.accounts.length > 0 && (
            <section aria-labelledby={`${uid}-demo`} className="mt-8 rounded-rl-panel border border-rl-hairline bg-rl-surface p-4">
              <h2 id={`${uid}-demo`} className="text-sm font-semibold">Demo accounts</h2>
              <p className="mt-0.5 text-xs text-rl-muted">Demo mode is on. Pick a role to see what it can do; the approval buttons only work for the Compliance Officer.</p>
              <ul className="mt-3 grid gap-2">
                {demo.accounts.map((a) => (
                  <li key={a.email}>
                    <button type="button" disabled={!!busy} onClick={() => submit(a.email, demo.password, a.email)}
                      className="flex w-full items-center justify-between gap-3 rounded-rl-panel border border-rl-divider px-3 py-2 text-left transition-colors hover:border-rl-accent hover:bg-rl-accent-wash disabled:opacity-50">
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{ROLE_LABEL[a.role]}</span>
                        <span className="block truncate text-xs text-rl-muted">{a.name} · {a.email}</span>
                      </span>
                      <Icon name={busy === a.email ? 'ledger' : 'chevron'} className={cx('h-4 w-4 text-rl-muted', busy === a.email && 'animate-spin')} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
    </AuthShell>
  )
}
