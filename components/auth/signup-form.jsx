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
  User,
} from 'lucide-react'
import Button from '@/components/ui/button'
import Field from '@/components/ui/field'
import Input from '@/components/ui/input'
import { buildAuthHref, sanitizeNextPath } from '@/lib/auth-redirect'
import { isDevelopmentMockEnabled } from '@/lib/config'
import { useAuth } from './auth-provider'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export default function SignupForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { signup } = useAuth()
  const previewMode = isDevelopmentMockEnabled()

  const [values, setValues] = useState({ name: '', email: '', password: '' })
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
    const name = values.name.trim()
    const email = values.email.trim()

    if (!name) {
      nextErrors.name = 'Enter your name.'
    } else if (name.length < 2) {
      nextErrors.name = 'Use at least 2 characters for your name.'
    }

    if (!email) {
      nextErrors.email = 'Enter your email address.'
    } else if (!EMAIL_PATTERN.test(email)) {
      nextErrors.email = 'Enter a valid email address.'
    }

    if (!values.password) {
      nextErrors.password = 'Create a password.'
    } else if (values.password.length < 8 || !/[A-Za-z]/.test(values.password) || !/\d/.test(values.password)) {
      nextErrors.password = 'Use at least 8 characters, including a letter and a number.'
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
      await signup({
        name: values.name.trim(),
        email: values.email.trim(),
        password: values.password,
      })
      const safeNext = sanitizeNextPath(searchParams.get('next'))
      router.push(safeNext || '/profile')
      router.refresh()
    } catch (error) {
      setFormError(error?.message || 'Unable to create your account right now. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        {previewMode ? (
          <div className="flex items-start gap-3 rounded-2xl border border-border bg-background/50 px-4 py-3.5">
            <FlaskConical size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-wicket" />
            <p className="text-xs leading-5 text-muted-foreground">
              <span className="font-medium text-foreground">Preview mode.</span> This form
              validates locally but is not connected to an account service yet. Set{' '}
              <code className="font-mono text-[11px] text-wicket">NEXT_PUBLIC_API_URL</code> to
              enable sign up.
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

        <Field id="signup-name" label="Full name" error={errors.name}>
          <div className="relative">
            <User
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-subtle-foreground"
            />
            <Input
              id="signup-name"
              name="name"
              type="text"
              autoComplete="name"
              required
              placeholder="Arjun Nair"
              value={values.name}
              onChange={handleChange('name')}
              invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? 'signup-name-error' : undefined}
              className="pl-10"
            />
          </div>
        </Field>

        <Field id="signup-email" label="Email address" error={errors.email}>
          <div className="relative">
            <Mail
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-subtle-foreground"
            />
            <Input
              id="signup-email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
              value={values.email}
              onChange={handleChange('email')}
              invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? 'signup-email-error' : undefined}
              className="pl-10"
            />
          </div>
        </Field>

        <Field
          id="signup-password"
          label="Password"
          hint="8+ characters, letter + number"
          error={errors.password}
        >
          <div className="relative">
            <Lock
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-subtle-foreground"
            />
            <Input
              id="signup-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              placeholder="Create a password"
              value={values.password}
              onChange={handleChange('password')}
              invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? 'signup-password-error' : undefined}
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
              Creating account…
            </>
          ) : (
            <>
              Create account
              <ArrowRight size={16} aria-hidden="true" />
            </>
          )}
        </Button>
      </form>

      <p className="mt-7 text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link
          href={buildAuthHref('/login', searchParams.get('next'))}
          className="rounded-sm font-medium text-primary underline-offset-4 outline-none transition-colors hover:text-primary/85 hover:underline focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          Sign in
        </Link>
      </p>
    </div>
  )
}
