import Link from 'next/link'
import { ArrowUpRight, Trophy } from 'lucide-react'
import { formatMatchDay, formatOvers } from '@/lib/format'
import { cn } from '@/lib/utils'
import StatusPill from './status-pill'
import TeamMark from './team-mark'

export default function CompletedMatchCard({ match }) {
  return (
    <Link
      href={`/match/${match.id}`}
      className="group flex flex-col rounded-[1.6rem] border border-border bg-surface p-5 outline-none transition-[border-color,background-color] duration-200 hover:border-border-strong hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-primary/60 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          {formatMatchDay(match.startAt)}{match.stage ? ` · ${match.stage}` : ''}
        </span>
        <StatusPill status="completed" />
      </div>

      <div className="mt-5 flex flex-1 flex-col">
        {match.innings.map((innings, index) => {
          const isWinner = match.result?.winnerTeamId === innings.team.id

          return (
            <div
              key={innings.team.id}
              className="flex items-center gap-3 border-b border-border/70 py-3 first:pt-0 last:border-b-0 last:pb-0"
            >
              <TeamMark team={innings.team} size="sm" />

              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    'truncate text-sm font-medium',
                    isWinner ? 'text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {innings.team.name}
                  {isWinner ? (
                    <span
                      aria-hidden="true"
                      className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-primary align-middle"
                    />
                  ) : null}
                  {isWinner ? <span className="sr-only"> (winner)</span> : null}
                </p>
                <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-subtle-foreground">
                  {innings.label}
                </p>
              </div>

              <div className="shrink-0 text-right">
                <p className="font-mono text-xl font-semibold leading-none tracking-[-0.05em] text-foreground">
                  {innings.runs}
                  <span className="text-muted-foreground">/{innings.wickets}</span>
                </p>
                <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                  {formatOvers(innings.overs)} ov
                </p>
              </div>
            </div>
          )
        })}
      </div>

      <div className="mt-5 flex items-start justify-between gap-3 border-t border-border/80 pt-4">
        <p className="flex items-start gap-2 text-xs font-medium leading-5 text-primary">
          <Trophy size={14} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{match.result?.text}</span>
        </p>
        <ArrowUpRight
          size={16}
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-subtle-foreground transition-colors duration-200 group-hover:text-primary"
        />
      </div>
    </Link>
  )
}
