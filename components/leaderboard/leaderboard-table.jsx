import { Minus, TrendingDown, TrendingUp } from 'lucide-react'
import TeamMark from '@/components/cricket/team-mark'
import InitialsAvatar from '@/components/ui/initials-avatar'
import { formatPoints, padRank } from '@/lib/format'
import { cn } from '@/lib/utils'

function Movement({ movement }) {
  if (!movement || movement.direction === 'same' || !movement.places) {
    return <Minus size={12} aria-hidden="true" className="text-subtle-foreground" />
  }

  const isUp = movement.direction === 'up'
  const Icon = isUp ? TrendingUp : TrendingDown

  return (
    <span className={isUp ? 'text-primary' : 'text-subtle-foreground'}>
      <Icon size={12} aria-hidden="true" />
      <span className="sr-only">
        {isUp ? 'Up' : 'Down'} {movement.places} {movement.places === 1 ? 'place' : 'places'}
      </span>
    </span>
  )
}

export default function LeaderboardTable({
  entries = [],
  eyebrow = 'Ranks 04–10',
  title = 'The chasing pack',
  season,
}) {
  if (!entries.length) return null

  return (
    <section
      aria-labelledby="chasing-pack-heading"
      className="reveal mt-6 overflow-hidden rounded-[1.75rem] border border-border bg-surface"
      style={{ animationDelay: '160ms' }}
    >
      <div className="flex items-end justify-between gap-4 px-5 py-5 sm:px-7">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            {eyebrow}
          </p>
          <h2
            id="chasing-pack-heading"
            className="mt-2 text-xl font-semibold tracking-[-0.035em] text-foreground sm:text-2xl"
          >
            {title}
          </h2>
        </div>

        {season ? (
          <span className="hidden font-mono text-[10px] uppercase tracking-[0.16em] text-subtle-foreground sm:block">
            {season}
          </span>
        ) : null}
      </div>

      <div className="hidden grid-cols-[3rem_minmax(0,1fr)_9rem_5.5rem_5rem_6rem] items-center gap-4 border-y border-border/80 bg-background/40 px-7 py-3 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-subtle-foreground sm:grid">
        <span>Rank</span>
        <span>Fan</span>
        <span>Team</span>
        <span className="text-right">Correct</span>
        <span className="text-right">Accuracy</span>
        <span className="text-right">Points</span>
      </div>

      <ol className="divide-y divide-border/70">
        {entries.map((entry) => (
          <li
            key={entry.id}
            className="grid grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-3 px-5 py-4 sm:grid-cols-[3rem_minmax(0,1fr)_9rem_5.5rem_5rem_6rem] sm:gap-4 sm:px-7"
          >
            <span className="flex items-center gap-1.5 font-mono text-sm text-muted-foreground">
              {padRank(entry.rank)}
              <span className="hidden sm:inline-flex">
                <Movement movement={entry.movement} />
              </span>
            </span>

            <div className="flex min-w-0 items-center gap-3">
              <InitialsAvatar initials={entry.initials} tone={entry.team?.tone} size="sm" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{entry.name}</p>
                {entry.handle ? <p className="truncate text-xs text-subtle-foreground">{entry.handle}</p> : null}
              </div>
            </div>

            <div className="hidden min-w-0 items-center gap-2 sm:flex">
              {entry.team ? (
                <>
                  <TeamMark team={entry.team} size="xs" />
                  <span className="truncate text-xs text-muted-foreground">{entry.team.shortName}</span>
                </>
              ) : <span className="text-xs text-subtle-foreground">—</span>}
            </div>

            <span className="hidden text-right font-mono text-xs text-muted-foreground sm:block">
              {entry.correctPicks ?? '—'}
            </span>

            <span
              className={cn(
                'hidden text-right font-mono text-xs sm:block',
                entry.accuracy >= 75 ? 'text-primary' : 'text-muted-foreground',
              )}
            >
              {entry.accuracy === undefined || entry.accuracy === null ? '—' : `${entry.accuracy}%`}
            </span>

            <span className="text-right font-mono text-sm font-semibold text-foreground">
              {formatPoints(entry.points)}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
