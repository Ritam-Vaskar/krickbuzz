import { CalendarDays, MapPin } from 'lucide-react'
import TeamMark from '@/components/cricket/team-mark'
import { formatLongDate, formatMatchTime } from '@/lib/format'

function Side({ team, side }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-3 text-center">
      <TeamMark team={team} size="xl" />
      <div>
        <p className="text-balance text-lg font-semibold leading-tight tracking-[-0.035em] text-foreground sm:text-2xl">
          {team.name}
        </p>
        <p className="mt-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-subtle-foreground">
          {team.code} · {side}
        </p>
      </div>
    </div>
  )
}

export default function MatchPreview({ match }) {
  return (
    <section
      aria-label="Match preview"
      className="reveal relative isolate mt-7 overflow-hidden rounded-[1.9rem] border border-border bg-surface"
      style={{ animationDelay: '80ms' }}
    >
      <div aria-hidden="true" className="stadium-backdrop absolute inset-0 opacity-20" />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-linear-to-r from-surface via-surface/95 to-surface/75"
      />

      <div className="relative p-6 sm:p-8 lg:p-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            First ball
          </p>
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
            {match.format} · {match.stage}
          </span>
        </div>

        <div className="mt-8 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-4 sm:gap-8">
          <Side team={match.homeTeam} side="Home" />
          <span className="flex flex-col items-center gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-subtle-foreground">
              vs
            </span>
            <span aria-hidden="true" className="hidden h-8 w-px bg-border-strong sm:block" />
          </span>
          <Side team={match.awayTeam} side="Away" />
        </div>

        <div className="mt-8 grid gap-3 border-t border-border/80 pt-6 sm:grid-cols-2">
          <p className="flex items-center gap-2 text-sm leading-5 text-foreground">
            <CalendarDays size={15} aria-hidden="true" className="shrink-0 text-primary" />
            {formatLongDate(match.startAt)} · {formatMatchTime(match.startAt)} IST
          </p>
          <p className="flex items-center gap-2 text-sm leading-5 text-muted-foreground sm:justify-end">
            <MapPin size={15} aria-hidden="true" className="shrink-0" />
            {match.venue}
          </p>
        </div>

        {match.preview ? (
          <p className="mt-5 max-w-3xl text-pretty text-sm leading-6 text-muted-foreground">
            {match.preview}
          </p>
        ) : null}

        {match.toss ? (
          <p className="mt-4 text-xs leading-5 text-muted-foreground">
            <span className="text-foreground">Toss:</span> {match.toss}
          </p>
        ) : null}

        <p className="mt-6 border-t border-border/80 pt-5 font-mono text-[10px] uppercase tracking-[0.16em] text-subtle-foreground">
          Live scores, momentum and ball-by-ball commentary start with the first delivery.
        </p>
      </div>
    </section>
  )
}
