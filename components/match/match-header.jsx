import Link from 'next/link'
import { ArrowLeft, CalendarDays, Clock3, MapPin } from 'lucide-react'
import StatusPill from '@/components/cricket/status-pill'
import DataNotice from '@/components/shared/data-notice'
import { formatMatchDay, formatMatchTime } from '@/lib/format'
import ConnectionStatus from './connection-status'

export default function MatchHeader({
  match,
  source,
  connection,
  lastUpdatedAt,
  isCachedSnapshot,
  onRetry,
}) {
  const cachedConnection = isCachedSnapshot && connection === 'live' ? 'reconnecting' : connection
  const status =
    match.status === 'live' && (cachedConnection !== 'live' || isCachedSnapshot)
      ? 'stale'
      : match.status
  return (
    <header>
      <DataNotice source={source} className="mb-6" />

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full text-xs font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          Matchday
        </Link>

        <ConnectionStatus
          connection={cachedConnection}
          lastUpdatedAt={lastUpdatedAt}
          isCachedSnapshot={isCachedSnapshot}
          onRetry={onRetry}
          emphasizeLive={match.status === 'live'}
        />
      </div>

      <div className="reveal mt-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <StatusPill status={status} />
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            {match.league || match.format}{match.stage ? ` · ${match.stage}` : ''}
          </span>
        </div>

        <h1 className="mt-4 max-w-5xl text-balance text-3xl font-semibold leading-[1.02] tracking-[-0.05em] text-foreground sm:text-5xl lg:text-[3.5rem]">
          {match.homeTeam.name} <span className="text-muted-foreground">vs</span>{' '}
          {match.awayTeam.name}
        </h1>

        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <MapPin size={13} aria-hidden="true" />
            {match.venue || 'Venue to be confirmed'}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays size={13} aria-hidden="true" />
            {formatMatchDay(match.startAt)}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock3 size={13} aria-hidden="true" />
            {formatMatchTime(match.startAt)} IST
          </span>
        </div>
      </div>
    </header>
  )
}
