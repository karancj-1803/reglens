import { useEffect, useId, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ROLE_LABEL, demoAccounts, signUp, useSession, type Role } from '../api'
import { AuthShell, Button, Callout, Field, Icon, Select, controlCls, cx, useTitle } from '../ui'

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
    <AuthShell points={[
      { icon: 'file', text: 'Every finding quotes the circular and points to the page.' },
      { icon: 'lock', text: 'Approvals are reserved for the Compliance Officer role.' },
      { icon: 'ledger', text: 'Each decision is written to a tamper-evident audit log.' },
    ]}>
          <h1 className="text-[34px] font-semibold leading-tight tracking-tight">Create your account</h1>
          <p className="mt-1.5 text-sm text-rl-muted">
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
                  className={cx(controlCls, 'w-full pr-10', tooShort && 'border-rl-gap')} />
                <button type="button" aria-pressed={show} onClick={() => setShow((v) => !v)}
                  aria-label={show ? 'Hide password' : 'Show password'}
                  title={show ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex items-center justify-center rounded-r-rl-panel px-3 text-rl-muted transition-colors hover:text-rl-ink focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-rl-accent">
                  <Icon name={show ? 'eyeoff' : 'eye'} className="h-4 w-4" />
                </button>
              </div>
            </Field>
            {demo && (
              <Field label="Role (demo mode)" htmlFor={`${uid}-role`}>
                <Select id={`${uid}-role`} value={role} onChange={(v) => setRole(v as Role)}
                  options={(Object.keys(ROLE_LABEL) as Role[]).map((r) => ({ value: r, label: ROLE_LABEL[r] }))} />
              </Field>
            )}
            <Button type="submit" variant="primary" loading={busy} disabled={busy || !name.trim() || !email.trim() || password.length < 8} size="lg" className="w-full">
              Create account
            </Button>
          </form>

          <p className="mt-6 text-sm text-rl-muted">Already have an account? <Link to="/login" className="font-medium text-rl-accent underline underline-offset-2">Sign in</Link></p>
    </AuthShell>
  )
}
