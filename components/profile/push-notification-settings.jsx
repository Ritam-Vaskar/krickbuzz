'use client'

import { useEffect, useState } from 'react'
import { AlertCircle, Bell, LoaderCircle } from 'lucide-react'
import Button from '@/components/ui/button'
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushPreferences,
  getPushVapidPublicKey,
  updatePushPreferences,
} from '@/services/push-notifications'

export default function PushNotificationSettings() {
  const [enabled, setEnabled] = useState(false)
  const [publicKey, setPublicKey] = useState(null)
  const [preferences, setPreferences] = useState({ wickets: true, matchEvents: true })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([getPushPreferences(), getPushVapidPublicKey()])
      .then(([result, key]) => {
        if (!active) return
        setEnabled(result.enabled === true)
        setPreferences(result.preferences || { wickets: true, matchEvents: true })
        setPublicKey(key)
      })
      .catch(() => {
        if (active) setError('Notification settings could not be loaded.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  async function toggleNotifications() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (enabled) {
        await disablePushNotifications()
        setEnabled(false)
      } else {
        await enablePushNotifications(publicKey)
        setEnabled(true)
      }
    } catch (reason) {
      setError(reason?.message || 'Notification settings could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  async function togglePreference(field) {
    if (busy) return
    const updated = { ...preferences, [field]: !preferences[field] }
    setBusy(true)
    setError('')
    try {
      const result = await updatePushPreferences(updated)
      setPreferences(result.preferences)
    } catch (reason) {
      setError(reason?.message || 'Notification preferences could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-labelledby="push-settings-heading"
      className="reveal rounded-[1.75rem] border border-border bg-surface p-5 sm:p-7 lg:col-span-2"
      style={{ animationDelay: '200ms' }}
    >
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
            <Bell size={19} aria-hidden="true" />
          </span>
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
              Match alerts
            </p>
            <h2 id="push-settings-heading" className="mt-1 text-2xl font-semibold tracking-[-0.04em] text-foreground">
              Push notifications
            </h2>
            <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">
              Opt in to receive wicket and match-event alerts on this device. Permission is requested only when you enable alerts.
            </p>
          </div>
        </div>
        <Button
          variant={enabled ? 'secondary' : 'primary'}
          disabled={loading || busy || (!enabled && !publicKey)}
          onClick={() => void toggleNotifications()}
          className="shrink-0"
        >
          {busy || loading ? <LoaderCircle size={15} aria-hidden="true" className="animate-spin" /> : null}
          {loading ? 'Loading…' : enabled ? 'Turn off alerts' : 'Enable alerts'}
        </Button>
      </div>

      {error ? (
        <div role="alert" className="mt-5 flex items-start gap-2.5 rounded-2xl border border-wicket/30 bg-wicket/[0.08] px-4 py-3.5 text-sm text-wicket">
          <AlertCircle size={17} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}
      {!loading && !publicKey ? (
        <p role="status" className="mt-4 text-sm text-muted-foreground">
          Push alerts are not configured for this service.
        </p>
      ) : null}

      <fieldset disabled={loading || busy} className="mt-5 flex flex-wrap gap-x-6 gap-y-3 border-0 p-0">
        <legend className="sr-only">Choose which push notifications to receive</legend>
        {[
          ['wickets', 'Wickets'],
          ['matchEvents', 'Match events'],
        ].map(([field, label]) => (
          <label key={field} className="inline-flex items-center gap-2.5 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={preferences[field]}
              onChange={() => void togglePreference(field)}
              className="h-4 w-4 accent-primary"
            />
            {label}
          </label>
        ))}
      </fieldset>
    </section>
  )
}
