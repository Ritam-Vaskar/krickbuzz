import Link from 'next/link'
import { ArrowUpRight, CalendarDays, MapPin } from 'lucide-react'
import { formatMatchDay, formatMatchTime } from '@/lib/format'
import StatusPill from './status-pill'
import TeamMark from './team-mark'

function TeamSide({ team }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-2.5 text-center">
      <TeamMark team={team} size="lg" />
      <p className="text-sm font-medium leading-5 text-foreground">{team.shortName}</p>
    </div>
  )
}

export default function UpcomingMatchCard({ match }) {
  return (
    <Link
      href={`/match/${match.id}`}
      className="group flex flex-col rounded-[1.6rem] border border-border bg-surface p-5 outline-none transition-[border-color,background-color] duration-200 hover:border-border-strong hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-primary/60 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <StatusPill status="upcoming" />
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-subtle-foreground">
          {match.stage}
        </span>
      </div>

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
        <TeamSide team={match.homeTeam} />
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-subtle-foreground">
          vs
        </span>
        <TeamSide team={match.awayTeam} />
      </div>

      <div className="mt-6 flex items-center justify-center gap-2 rounded-xl border border-border/80 bg-background/50 px-3 py-2.5 text-center font-mono text-[11px] uppercase tracking-[0.1em] text-foreground">
        <CalendarDays size={13} aria-hidden="true" className="shrink-0 text-primary" />
        <span>
          {formatMatchDay(match.startAt)} <span className="text-subtle-foreground">·</span>{' '}
          {formatMatchTime(match.startAt)}
        </span>
      </div>

      <p className="mt-3 flex items-start justify-center gap-1.5 text-center text-xs leading-5 text-muted-foreground">
        <MapPin size={12} aria-hidden="true" className="mt-1 shrink-0" />
        {match.venue}
      </p>

      <div className="mt-5 flex-1 border-t border-border/80 pt-4">
        <p className="line-clamp-2 text-pretty text-xs leading-5 text-muted-foreground">
          {match.preview || 'Match preview will appear here once the fixture is published.'}
        </p>
      </div>

      <span className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-foreground transition-colors duration-200 group-hover:text-primary">
        Match preview
        <ArrowUpRight size={15} aria-hidden="true" />
      </span>
    </Link>
  )
}
