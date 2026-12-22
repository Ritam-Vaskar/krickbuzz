import Link from 'next/link'
import { ArrowRight, Trophy } from 'lucide-react'
import TeamMark from '@/components/cricket/team-mark'
import { buttonStyles } from '@/components/ui/button'
import EmptyState from '@/components/ui/empty-state'
import InitialsAvatar from '@/components/ui/initials-avatar'
import { formatPoints, padRank } from '@/lib/format'

export default function StandingsPreview({ entries = [] }) {
  return (
    <section
      aria-labelledby="race-heading"
      className="reveal rounded-[1.75rem] border border-border bg-surface p-5 sm:p-7"
      style={{ animationDelay: '260ms' }}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Fan leaderboard
          </p>
          <h2
            id="race-heading"
            className="mt-2.5 text-balance text-2xl font-semibold tracking-[-0.04em] text-foreground sm:text-3xl"
          >
            The race for top spot
          </h2>
        </div>

        <Link
          href="/leaderboard"
          className={buttonStyles({ variant: 'secondary', size: 'sm' })}
        >
          Full table
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>

      {entries.length === 0 ? (
        <EmptyState
          compact
          icon={Trophy}
          eyebrow="Season starting"
          title="No standings yet"
          description="Leaderboard entries will show up after the first predictions are scored."
          className="mt-6 border-0 bg-background/40 py-8"
        />
      ) : (
        <div className="mt-6 overflow-hidden rounded-2xl border border-border/80">
          <div className="hidden grid-cols-[2.5rem_minmax(0,1fr)_9rem_5.5rem_6.5rem] items-center gap-4 border-b border-border/80 bg-background/40 px-5 py-3 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-subtle-foreground sm:grid">
            <span>Rank</span>
            <span>Fan</span>
            <span>Team</span>
            <span className="text-right">Accuracy</span>
            <span className="text-right">Points</span>
          </div>

          <ol className="divide-y divide-border/70">
            {entries.map((entry) => (
              <li key={entry.id}>
                <Link
                  href="/leaderboard"
                  className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3.5 outline-none transition-colors duration-200 hover:bg-foreground/[0.03] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 sm:grid-cols-[2.5rem_minmax(0,1fr)_9rem_5.5rem_6.5rem] sm:gap-4 sm:px-5"
                >
                  <span className="font-mono text-sm text-muted-foreground">
                    {padRank(entry.rank)}
                  </span>

                  <span className="flex min-w-0 items-center gap-3">
                    <InitialsAvatar
                      initials={entry.initials}
                      tone={entry.team?.tone}
                      size="sm"
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {entry.name}
                      </span>
                      {entry.handle ? (
                        <span className="block truncate text-[11px] text-subtle-foreground">
                          {entry.handle}
                        </span>
                      ) : null}
                    </span>
                  </span>

                  <span className="hidden min-w-0 items-center gap-2 sm:flex">
                    {entry.team ? (
                      <>
                        <TeamMark team={entry.team} size="xs" />
                        <span className="truncate text-xs text-muted-foreground">{entry.team.shortName}</span>
                      </>
                    ) : <span className="text-xs text-subtle-foreground">—</span>}
                  </span>

                  <span className="hidden text-right font-mono text-xs text-muted-foreground sm:block">
                    {entry.accuracy === undefined || entry.accuracy === null ? '—' : `${entry.accuracy}%`}
                  </span>

                  <span className="text-right font-mono text-sm font-semibold text-foreground">
                    {formatPoints(entry.points)}
                  </span>
                </Link>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}
