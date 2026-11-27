import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ROLE_LABEL, demoAccounts, signIn, useSession, type DemoAccounts } from '../api'
import { Button, Callout, Field, Icon, controlCls, cx, useTitle } from '../ui'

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
    <div className="grid min-h-dvh bg-paper text-ink lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <main id="main" className="flex flex-col px-6 py-6 sm:px-10">
        <Link to="/" className="flex w-fit items-center gap-2.5 py-1" aria-label="RegLens home">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-white shadow-sm"><Icon name="shield" className="h-[18px] w-[18px]" /></span>
          <span className="font-serif text-lg font-semibold tracking-tight">RegLens</span>
        </Link>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="font-serif text-[30px] font-semibold leading-tight tracking-tight">Sign in</h1>
          <p className="mt-1.5 text-sm text-muted">Use your RegLens account to open the review workspace.</p>

          <form onSubmit={onSubmit} className="mt-6 grid gap-4" noValidate>
            {error && <Callout tone="danger" title="Could not sign in">{error}</Callout>}
            <Field label="Email" htmlFor={`${uid}-email`}>
              <input id={`${uid}-email`} type="email" name="email" autoComplete="username" required autoFocus
                value={email} onChange={(e) => setEmail(e.target.value)} className={controlCls} />
            </Field>
            <Field label="Password" htmlFor={`${uid}-password`}>
              <div className="relative">
                <input id={`${uid}-password`} type={show ? 'text' : 'password'} name="password" autoComplete="current-password" required
                  value={password} onChange={(e) => setPassword(e.target.value)} className={cx(controlCls, 'w-full pr-14')} />
                <button type="button" aria-pressed={show} onClick={() => setShow((v) => !v)}
                  className="absolute inset-y-0 right-0 rounded-r-lg px-3 text-xs font-medium text-muted hover:text-ink">
                  {show ? 'Hide' : 'Show'}<span className="sr-only"> password</span>
                </button>
              </div>
            </Field>
            <Button type="submit" variant="primary" loading={busy === 'form'} disabled={!!busy || !email.trim() || !password} className="h-10 w-full">
              Sign in
            </Button>
          </form>

          <p className="mt-6 text-sm text-muted">New to RegLens? <Link to="/signup" className="font-medium text-brand underline underline-offset-2">Create an account</Link></p>

          {demo.accounts.length > 0 && (
            <section aria-labelledby={`${uid}-demo`} className="mt-8 rounded-xl border border-line bg-surface p-4 shadow-card">
              <h2 id={`${uid}-demo`} className="text-sm font-semibold">Demo accounts</h2>
              <p className="mt-0.5 text-xs text-muted">Demo mode is on. Pick a role to see what it can do; the approval buttons only work for the Compliance Officer.</p>
              <ul className="mt-3 grid gap-2">
                {demo.accounts.map((a) => (
                  <li key={a.email}>
                    <button type="button" disabled={!!busy} onClick={() => submit(a.email, demo.password, a.email)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg border border-line-strong px-3 py-2 text-left transition-colors hover:border-brand hover:bg-brand-soft disabled:opacity-50">
                      <span className="min-w-0">
                        <span className="block text-sm font-medium">{ROLE_LABEL[a.role]}</span>
                        <span className="block truncate text-xs text-muted">{a.name} · {a.email}</span>
                      </span>
                      <Icon name={busy === a.email ? 'ledger' : 'chevron'} className={cx('h-4 w-4 text-muted', busy === a.email && 'animate-spin')} />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <p className="text-xs text-faint">AI output in RegLens is labelled until an officer approves it.</p>
      </main>

      <aside aria-hidden="true" className="relative hidden overflow-hidden bg-brand text-white lg:block">
        <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'repeating-linear-gradient(0deg, #fff 0 1px, transparent 1px 28px)' }} />
        <div className="relative flex h-full flex-col justify-center gap-8 p-14 xl:p-20">
          <p className="font-serif text-3xl leading-snug xl:text-4xl">The AI proposes.<br />The officer decides.</p>
          <ul className="grid max-w-md gap-4 text-sm text-white/85">
            <li className="flex gap-3"><Icon name="file" className="mt-0.5 h-5 w-5 text-accent" />Every finding quotes the circular and points to the page.</li>
            <li className="flex gap-3"><Icon name="review" className="mt-0.5 h-5 w-5 text-accent" />Nothing is approved until a Compliance Officer decides.</li>
            <li className="flex gap-3"><Icon name="ledger" className="mt-0.5 h-5 w-5 text-accent" />Each decision is written to a tamper-evident audit log.</li>
          </ul>
        </div>
      </aside>
    </div>
  )
}
