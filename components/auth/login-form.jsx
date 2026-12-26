'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  FlaskConical,
  LoaderCircle,
  Lock,
  Mail,
} from 'lucide-react'
import Button from '@/components/ui/button'
import Field from '@/components/ui/field'
import Input from '@/components/ui/input'
import { buildAuthHref, sanitizeNextPath } from '@/lib/auth-redirect'
import { isDevelopmentMockEnabled } from '@/lib/config'
import { useAuth } from './auth-provider'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { login } = useAuth()
  const previewMode = isDevelopmentMockEnabled()

  const [values, setValues] = useState({ email: '', password: '' })
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  function handleChange(field) {
    return (event) => {
      const nextValue = event.target.value
      setValues((current) => ({ ...current, [field]: nextValue }))
      setErrors((current) => (current[field] ? { ...current, [field]: '' } : current))

      if (formError) {
        setFormError('')
      }
    }
  }

  function validate() {
    const nextErrors = {}
    const email = values.email.trim()

    if (!email) {
      nextErrors.email = 'Enter your email address.'
    } else if (!EMAIL_PATTERN.test(email)) {
      nextErrors.email = 'Enter a valid email address.'
    }

    if (!values.password) {
      nextErrors.password = 'Enter your password.'
    }

    return nextErrors
  }

  async function handleSubmit(event) {
    event.preventDefault()

    if (submitting) return

    const nextErrors = validate()
    setErrors(nextErrors)

    if (Object.keys(nextErrors).length > 0) return

    setFormError('')
    setSubmitting(true)

    try {
      await login({ email: values.email.trim(), password: values.password })
      const safeNext = sanitizeNextPath(searchParams.get('next'))
      router.push(safeNext || '/profile')
      router.refresh()
    } catch (error) {
      setFormError(error?.message || 'Unable to sign in right now. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        {searchParams.get('reason') === 'session-expired' ? (
          <div
            role="status"
            className="rounded-2xl border border-primary/25 bg-primary/[0.06] px-4 py-3.5 text-sm leading-5 text-muted-foreground"
          >
            Your session expired. Sign in again to continue.
          </div>
        ) : null}
        {previewMode ? (
          <div className="flex items-start gap-3 rounded-2xl border border-border bg-background/50 px-4 py-3.5">
            <FlaskConical size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-wicket" />
            <p className="text-xs leading-5 text-muted-foreground">
              <span className="font-medium text-foreground">Preview mode.</span> This form
              validates locally but is not connected to an auth service yet. Set{' '}
              <code className="font-mono text-[11px] text-wicket">NEXT_PUBLIC_API_URL</code> to
              enable sign in.
            </p>
          </div>
        ) : null}

        {formError ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-wicket/30 bg-wicket/[0.08] px-4 py-3.5 text-sm leading-5 text-wicket"
          >
            <AlertCircle size={17} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>{formError}</span>
          </div>
        ) : null}

        <Field id="login-email" label="Email address" error={errors.email}>
          <div className="relative">
            <Mail
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-subtle-foreground"
            />
            <Input
              id="login-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
              value={values.email}
              onChange={handleChange('email')}
              invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'login-email-error' : undefined}
              className="pl-10"
            />
          </div>
        </Field>

        <Field id="login-password" label="Password" error={errors.password}>
          <div className="relative">
            <Lock
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-subtle-foreground"
            />
            <Input
              id="login-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              placeholder="Enter your password"
              value={values.password}
              onChange={handleChange('password')}
              invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? 'login-password-error' : undefined}
              className="pl-10 pr-12"
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              aria-pressed={showPassword}
              className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground outline-none transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              {showPassword ? (
                <EyeOff size={17} aria-hidden="true" />
              ) : (
                <Eye size={17} aria-hidden="true" />
              )}
            </button>
          </div>
        </Field>

        <Button type="submit" size="lg" className="mt-1 w-full" disabled={submitting}>
          {submitting ? (
            <>
              <LoaderCircle size={16} aria-hidden="true" className="animate-spin" />
              Signing in…
            </>
          ) : (
            <>
              Sign in
              <ArrowRight size={16} aria-hidden="true" />
            </>
          )}
        </Button>
      </form>

      <p className="mt-7 text-center text-sm text-muted-foreground">
        New to Krikbuzz?{' '}
        <Link
          href={buildAuthHref('/signup', searchParams.get('next'))}
          className="rounded-sm font-medium text-primary underline-offset-4 outline-none transition-colors hover:text-primary/85 hover:underline focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          Create an account
        </Link>
      </p>
    </div>
  )
}
