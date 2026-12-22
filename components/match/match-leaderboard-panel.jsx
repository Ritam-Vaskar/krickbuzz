import { Trophy } from 'lucide-react'
import TeamMark from '@/components/cricket/team-mark'
import EmptyState from '@/components/ui/empty-state'
import InitialsAvatar from '@/components/ui/initials-avatar'
import { formatPoints, padRank } from '@/lib/format'
import { cn } from '@/lib/utils'

export default function MatchLeaderboardPanel({ entries = [], match, className }) {
  if (!entries.length) {
    return (
      <EmptyState
        compact
        icon={Trophy}
        eyebrow="Leaderboard"
        title="No fan points on the board yet"
        description="Predictions and chat activity put names on this board once the match gets going."
      />
    )
  }

  return (
    <section
      aria-labelledby="match-leaderboard-heading"
      className={cn('overflow-hidden rounded-[1.5rem] border border-border bg-surface', className)}
    >
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-5 py-5 sm:px-6">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Match leaderboard
          </p>
          <h2
            id="match-leaderboard-heading"
            className="mt-1.5 text-lg font-semibold tracking-[-0.035em] text-foreground sm:text-xl"
          >
            Top fans for {match?.stage || 'this match'}
          </h2>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
          Match points
        </span>
      </header>

      <ol className="divide-y divide-border/70 border-t border-border/80">
        {entries.map((entry, index) => (
          <li
            key={entry.id || entry.name}
            className="flex items-center gap-3.5 px-5 py-3.5 sm:px-6"
          >
            <span className="w-6 shrink-0 font-mono text-sm text-muted-foreground">
              {padRank(entry.rank ?? index + 1)}
            </span>
            <InitialsAvatar
              initials={entry.initials || '??'}
              tone={entry.team?.tone || 'ice'}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">{entry.name}</p>
              <p className="truncate text-xs text-subtle-foreground">
                {entry.handle || entry.team?.shortName || 'Fan'}
              </p>
            </div>
            {entry.team ? <TeamMark team={entry.team} size="xs" className="hidden sm:inline-flex" /> : null}
            <span className="shrink-0 text-right font-mono">
              <span className="block text-sm font-semibold text-foreground">
                {formatPoints(entry.matchPoints ?? entry.points)}
              </span>
              <span className="block text-[10px] uppercase tracking-[0.12em] text-subtle-foreground">
                this match
              </span>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
