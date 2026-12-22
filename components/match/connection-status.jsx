'use client'

import { useEffect, useState } from 'react'
import { RefreshCw, WifiOff } from 'lucide-react'
import LiveDot from '@/components/ui/live-dot'
import { formatClockTime, formatRelativeAge } from '@/lib/format'
import { cn } from '@/lib/utils'

const labels = {
  live: 'Live',
  reconnecting: 'Reconnecting',
  offline: 'Offline',
}

const styles = {
  live: 'border-primary/25 bg-primary/10 text-primary',
  reconnecting: 'border-border-strong bg-foreground/[0.05] text-foreground',
  offline: 'border-wicket/30 bg-wicket/10 text-wicket',
}

export default function ConnectionStatus({
  connection = 'live',
  lastUpdatedAt,
  onRetry,
  emphasizeLive = true,
  isCachedSnapshot = false,
  className,
}) {
  const [now, setNow] = useState(null)

  useEffect(() => {
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  const state = labels[connection] ? connection : 'live'
  const isLive = state === 'live'
  const showPill = !isLive || emphasizeLive
  const updatedMs = lastUpdatedAt ? new Date(lastUpdatedAt).getTime() : null
  const ageSeconds = now != null && Number.isFinite(updatedMs) ? (now - updatedMs) / 1000 : null
  const relative = ageSeconds == null ? 'just now' : formatRelativeAge(ageSeconds)
  const clock = formatClockTime(lastUpdatedAt)

  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5', className)}>
      {showPill ? (
        <span
          role="status"
          aria-live="polite"
          className={cn(
            'inline-flex items-center gap-2 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase leading-none tracking-[0.16em]',
            styles[state],
          )}
        >
          {isLive ? (
            <LiveDot />
          ) : state === 'offline' ? (
            <WifiOff size={12} aria-hidden="true" />
          ) : (
            <RefreshCw size={12} aria-hidden="true" className="motion-safe:animate-spin" />
          )}
          {labels[state]}
        </span>
      ) : null}

      {isCachedSnapshot ? (
        <span className="rounded-full border border-border-strong bg-background/50 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase leading-none tracking-[0.14em] text-muted-foreground">
          Cached score
        </span>
      ) : null}

      <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-subtle-foreground">
        {isLive
          ? `Updated ${relative}`
          : clock
            ? `Stale data as of ${clock}`
            : 'Waiting for data'}
      </span>

      {!isLive && onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 rounded-full border border-border-strong px-2.5 py-1 font-mono text-[10px] font-semibold uppercase leading-none tracking-[0.14em] text-muted-foreground outline-none transition-colors hover:border-primary/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <RefreshCw size={11} aria-hidden="true" />
          Retry now
        </button>
      ) : null}
    </div>
  )
}
