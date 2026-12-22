'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import {
  AlertCircle,
  KeyRound,
  LoaderCircle,
  LogOut,
  MonitorSmartphone,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import Badge from '@/components/ui/badge'
import Button, { buttonStyles } from '@/components/ui/button'
import Field from '@/components/ui/field'
import Input from '@/components/ui/input'
import { formatMonthYear } from '@/lib/format'
import {
  changePassword,
  fetchSessions,
  revokeSession as revokeSessionRequest,
} from '@/services/auth'
import { useAuth } from '@/components/auth/auth-provider'
import PushNotificationSettings from './push-notification-settings'

const LAST_USED_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatTimestamp(value) {
  if (!value) return 'Unknown'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Unknown' : LAST_USED_FORMATTER.format(date)
}

function SessionRow({ session, busy, onRevoke }) {
  return (
    <li className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-background/45 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-border-strong bg-surface text-muted-foreground">
          <MonitorSmartphone size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-sm font-medium text-foreground">
              {session.current ? 'This device' : session.userAgent || 'Unknown device'}
            </p>
            {session.current ? <Badge tone="live">Current</Badge> : null}
          </div>
          <p className="mt-1 truncate text-xs text-muted-foreground">
            {session.userAgent && session.current ? `${session.userAgent} · ` : ''}
            {session.ipAddress || 'Unknown IP'}
          </p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-subtle-foreground">
            Last active {formatTimestamp(session.lastUsedAt)} · Expires {formatTimestamp(session.expiresAt)}
          </p>
        </div>
      </div>
      <Button
        variant="secondary"
        size="sm"
        disabled={busy}
        onClick={() => onRevoke(session)}
        className="self-start sm:self-center"
      >
        {busy ? <LoaderCircle size={14} aria-hidden="true" className="animate-spin" /> : null}
        {session.current ? 'Sign out' : 'Revoke'}
      </Button>
    </li>
  )
}

export default function AccountDashboard() {
  const { user, isAdmin, logout, logoutAll } = useAuth()

  const [sessions, setSessions] = useState([])
  const [sessionsLoading, setSessionsLoading] = useState(true)
  const [sessionsError, setSessionsError] = useState('')
  const [revokingId, setRevokingId] = useState(null)
  const [signingOutAll, setSigningOutAll] = useState(false)

  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  })
  const [passwordError, setPasswordError] = useState('')
  const [passwordSubmitting, setPasswordSubmitting] = useState(false)

  const loadSessions = useCallback(async () => {
    setSessionsError('')
    try {
      setSessions(await fetchSessions())
    } catch (error) {
      setSessionsError(error?.message || 'Unable to load your active sessions.')
    } finally {
      setSessionsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  async function handleRevoke(session) {
    if (revokingId) return
    setRevokingId(session.id)
    setSessionsError('')
    try {
      await revokeSessionRequest(session.id)
      if (session.current) {
        await logout()
        return
      }
      await loadSessions()
    } catch (error) {
      setSessionsError(error?.message || 'Unable to revoke that session.')
    } finally {
      setRevokingId(null)
    }
  }

  async function handleLogoutAll() {
    if (signingOutAll) return
    setSigningOutAll(true)
    try {
      await logoutAll()
    } catch (error) {
      setSessionsError(error?.message || 'Unable to sign out of all devices.')
      setSigningOutAll(false)
    }
  }

  function updatePasswordField(field) {
    return (event) => {
      const value = event.target.value
      setPasswordForm((current) => ({ ...current, [field]: value }))
      if (passwordError) setPasswordError('')
    }
  }

  async function handleChangePassword(event) {
    event.preventDefault()
    if (passwordSubmitting) return

    const { currentPassword, newPassword, confirmPassword } = passwordForm

    if (!currentPassword) {
      setPasswordError('Enter your current password.')
      return
    }
    if (newPassword.length < 10 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setPasswordError('Use at least 10 characters, including a letter and a number.')
      return
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('The new passwords do not match.')
      return
    }
    if (newPassword === currentPassword) {
      setPasswordError('Choose a new password that differs from your current one.')
      return
    }

    setPasswordError('')
    setPasswordSubmitting(true)
    try {
      await changePassword({ currentPassword, newPassword })
    } catch (error) {
      setPasswordError(error?.message || 'Unable to update your password right now.')
      setPasswordSubmitting(false)
    }
  }

  return (
    <div className="shell pb-20 pt-7 sm:pt-10">
      <header className="reveal max-w-3xl">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          Account
        </p>
        <h1 className="mt-3 text-balance text-4xl font-semibold leading-[0.98] tracking-[-0.055em] text-foreground sm:text-5xl lg:text-6xl">
          Your matchday <span className="text-muted-foreground">identity.</span>
        </h1>
        <p className="mt-4 max-w-xl text-pretty text-sm leading-6 text-muted-foreground sm:text-base">
          Manage the devices signed in to your account and keep your password fresh.
        </p>
      </header>

      <section
        aria-labelledby="account-summary-heading"
        className="reveal mt-8 rounded-[1.75rem] border border-border bg-surface p-5 sm:p-7"
        style={{ animationDelay: '80ms' }}
      >
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
              <UserRound size={24} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="account-summary-heading"
                  className="truncate text-2xl font-semibold tracking-[-0.04em] text-foreground"
                >
                  {user.name}
                </h2>
                <Badge tone={isAdmin ? 'live' : 'neutral'}>{isAdmin ? 'Admin' : 'Fan'}</Badge>
              </div>
              <p className="mt-1 truncate text-sm text-muted-foreground">{user.email}</p>
              <p className="mt-1 text-xs text-subtle-foreground">
                Member since {formatMonthYear(user.createdAt)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin ? (
              <Link href="/admin" className={buttonStyles({ variant: 'secondary', size: 'sm' })}>
                <ShieldCheck size={14} aria-hidden="true" />
                Admin console
              </Link>
            ) : null}
            <Button variant="secondary" size="sm" onClick={() => void logout()}>
              <LogOut size={14} aria-hidden="true" />
              Sign out
            </Button>
          </div>
        </div>
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        <section
          aria-labelledby="sessions-heading"
          className="reveal min-w-0 rounded-[1.75rem] border border-border bg-surface p-5 sm:p-7"
          style={{ animationDelay: '120ms' }}
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                Devices
              </p>
              <h2
                id="sessions-heading"
                className="mt-2 text-2xl font-semibold tracking-[-0.04em] text-foreground"
              >
                Active sessions
              </h2>
            </div>
            <Button
              variant="ghost"
              size="sm"
              disabled={signingOutAll}
              onClick={() => void handleLogoutAll()}
            >
              {signingOutAll ? (
                <LoaderCircle size={14} aria-hidden="true" className="animate-spin" />
              ) : (
                <LogOut size={14} aria-hidden="true" />
              )}
              Sign out everywhere
            </Button>
          </div>

          {sessionsError ? (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-2xl border border-wicket/30 bg-wicket/[0.08] px-4 py-3.5 text-sm leading-5 text-wicket"
            >
              <AlertCircle size={17} aria-hidden="true" className="mt-0.5 shrink-0" />
              <span>{sessionsError}</span>
            </div>
          ) : null}

          {sessionsLoading ? (
            <div className="mt-6 flex items-center gap-2.5 text-sm text-muted-foreground">
              <LoaderCircle size={16} aria-hidden="true" className="animate-spin text-primary" />
              Loading active sessions…
            </div>
          ) : sessions.length === 0 ? (
            <p className="mt-6 text-sm text-muted-foreground">No active sessions were found.</p>
          ) : (
            <ul className="mt-6 flex flex-col gap-3">
              {sessions.map((session) => (
                <SessionRow
                  key={session.id}
                  session={session}
                  busy={revokingId === session.id}
                  onRevoke={handleRevoke}
                />
              ))}
            </ul>
          )}

          <p className="mt-5 text-pretty text-xs leading-5 text-subtle-foreground">
            Sessions are tied to refresh tokens stored as SHA-256 hashes. Revoking a session signs that
            device out immediately and blocks its access tokens.
          </p>
        </section>

        <section
          aria-labelledby="password-heading"
          className="reveal min-w-0 rounded-[1.75rem] border border-border bg-surface p-5 sm:p-7"
          style={{ animationDelay: '160ms' }}
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
            <KeyRound size={20} aria-hidden="true" />
          </span>
          <h2
            id="password-heading"
            className="mt-5 text-2xl font-semibold tracking-[-0.04em] text-foreground"
          >
            Change password
          </h2>
          <p className="mt-2 text-pretty text-sm leading-6 text-muted-foreground">
            Updating your password signs every device out, including this one.
          </p>

          <form onSubmit={handleChangePassword} noValidate className="mt-6 flex flex-col gap-4">
            {passwordError ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-wicket/30 bg-wicket/[0.08] px-4 py-3.5 text-sm leading-5 text-wicket"
              >
                <AlertCircle size={17} aria-hidden="true" className="mt-0.5 shrink-0" />
                <span>{passwordError}</span>
              </div>
            ) : null}

            <Field id="account-current-password" label="Current password">
              <Input
                id="account-current-password"
                name="current-password"
                type="password"
                autoComplete="current-password"
                required
                value={passwordForm.currentPassword}
                onChange={updatePasswordField('currentPassword')}
                invalid={Boolean(passwordError)}
              />
            </Field>

            <Field id="account-new-password" label="New password" hint="10+ characters, letter + number">
              <Input
                id="account-new-password"
                name="new-password"
                type="password"
                autoComplete="new-password"
                required
                value={passwordForm.newPassword}
                onChange={updatePasswordField('newPassword')}
                invalid={Boolean(passwordError)}
              />
            </Field>

            <Field id="account-confirm-password" label="Confirm new password">
              <Input
                id="account-confirm-password"
                name="confirm-password"
                type="password"
                autoComplete="new-password"
                required
                value={passwordForm.confirmPassword}
                onChange={updatePasswordField('confirmPassword')}
                invalid={Boolean(passwordError)}
              />
            </Field>

            <Button type="submit" className="mt-1 w-full" disabled={passwordSubmitting}>
              {passwordSubmitting ? (
                <>
                  <LoaderCircle size={16} aria-hidden="true" className="animate-spin" />
                  Updating password…
                </>
              ) : (
                'Update password'
              )}
            </Button>
          </form>
        </section>

        <PushNotificationSettings />
      </div>
    </div>
  )
}
