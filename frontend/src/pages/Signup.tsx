import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ROLE_LABEL, demoAccounts, signUp, useSession, type Role } from '../api'
import { Button, Callout, Field, Icon, controlCls, cx, useTitle } from '../ui'

export default function Signup() {
  useTitle('Create account')
  const uid = useId()
  const nav = useNavigate()
  const session = useSession()

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('control_owner')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [demo, setDemo] = useState(false)

  // Roles are only self-selectable in demo mode; otherwise the server assigns one.
  useEffect(() => { demoAccounts().then((d) => setDemo(d.accounts.length > 0)) }, [])

  if (session) return <Navigate to="/review" replace />

  const tooShort = password.length > 0 && password.length < 8
  const onSubmit = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!name.trim() || !email.trim() || password.length < 8) return
    setBusy(true)
    setError('')
    try {
      await signUp(name.trim(), email, password, demo ? role : undefined)
      nav('/review', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the account. Try again.')
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-dvh bg-paper text-ink lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <main id="main" className="flex flex-col px-6 py-6 sm:px-10">
        <Link to="/" className="flex w-fit items-center gap-2.5 py-1" aria-label="RegLens home">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand text-white shadow-sm"><Icon name="shield" className="h-[18px] w-[18px]" /></span>
          <span className="font-serif text-lg font-semibold tracking-tight">RegLens</span>
        </Link>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <h1 className="font-serif text-[30px] font-semibold leading-tight tracking-tight">Create your account</h1>
          <p className="mt-1.5 text-sm text-muted">
            {demo ? 'Pick the role you want to try.' : 'New accounts start as Control Owner (read-only). The first account on a fresh install becomes the Compliance Officer.'}
          </p>

          <form onSubmit={onSubmit} className="mt-6 grid gap-4" noValidate>
            {error && <Callout tone="danger" title="Could not create the account">{error}</Callout>}
            <Field label="Full name" htmlFor={`${uid}-name`}>
              <input id={`${uid}-name`} name="name" autoComplete="name" required autoFocus maxLength={120}
                value={name} onChange={(e) => setName(e.target.value)} className={controlCls} />
            </Field>
            <Field label="Work email" htmlFor={`${uid}-email`}>
              <input id={`${uid}-email`} type="email" name="email" autoComplete="username" required
                value={email} onChange={(e) => setEmail(e.target.value)} className={controlCls} />
            </Field>
            <Field label="Password" htmlFor={`${uid}-password`} hint="At least 8 characters.">
              <div className="relative">
                <input id={`${uid}-password`} type={show ? 'text' : 'password'} name="password" autoComplete="new-password" required minLength={8}
                  aria-invalid={tooShort || undefined} value={password} onChange={(e) => setPassword(e.target.value)}
                  className={cx(controlCls, 'w-full pr-14', tooShort && 'border-danger')} />
                <button type="button" aria-pressed={show} onClick={() => setShow((v) => !v)}
                  className="absolute inset-y-0 right-0 rounded-r-lg px-3 text-xs font-medium text-muted hover:text-ink">
                  {show ? 'Hide' : 'Show'}<span className="sr-only"> password</span>
                </button>
              </div>
            </Field>
            {demo && (
              <Field label="Role (demo mode)" htmlFor={`${uid}-role`}>
                <select id={`${uid}-role`} value={role} onChange={(e) => setRole(e.target.value as Role)} className={controlCls}>
                  {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                </select>
              </Field>
            )}
            <Button type="submit" variant="primary" loading={busy} disabled={busy || !name.trim() || !email.trim() || password.length < 8} className="h-10 w-full">
              Create account
            </Button>
          </form>

          <p className="mt-6 text-sm text-muted">Already have an account? <Link to="/login" className="font-medium text-brand underline underline-offset-2">Sign in</Link></p>
        </div>
      </main>

      <aside aria-hidden="true" className="relative hidden overflow-hidden bg-brand text-white lg:block">
        <div className="absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'repeating-linear-gradient(0deg, #fff 0 1px, transparent 1px 28px)' }} />
        <div className="relative flex h-full flex-col justify-center gap-8 p-14 xl:p-20">
          <p className="font-serif text-3xl leading-snug xl:text-4xl">The AI proposes.<br />The officer decides.</p>
          <ul className="grid max-w-md gap-4 text-sm text-white/85">
            <li className="flex gap-3"><Icon name="file" className="mt-0.5 h-5 w-5 text-accent" />Every finding quotes the circular and points to the page.</li>
            <li className="flex gap-3"><Icon name="lock" className="mt-0.5 h-5 w-5 text-accent" />Approvals are reserved for the Compliance Officer role.</li>
            <li className="flex gap-3"><Icon name="ledger" className="mt-0.5 h-5 w-5 text-accent" />Each decision is written to a tamper-evident audit log.</li>
          </ul>
        </div>
      </aside>
    </div>
  )
}
