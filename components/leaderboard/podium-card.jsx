import { Flame, Minus, Target, TrendingDown, TrendingUp } from 'lucide-react'
import TeamMark from '@/components/cricket/team-mark'
import InitialsAvatar from '@/components/ui/initials-avatar'
import { formatPoints, padRank } from '@/lib/format'
import { cn } from '@/lib/utils'

function Movement({ movement }) {
  if (!movement || movement.direction === 'same' || !movement.places) {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[10px] uppercase tracking-[0.12em] text-subtle-foreground">
        <Minus size={12} aria-hidden="true" />
        Held
      </span>
    )
  }

  const isUp = movement.direction === 'up'
  const Icon = isUp ? TrendingUp : TrendingDown

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 font-mono text-[10px] font-medium uppercase tracking-[0.12em]',
        isUp ? 'text-primary' : 'text-muted-foreground',
      )}
    >
      <Icon size={13} aria-hidden="true" />
      {isUp ? 'Up' : 'Down'} {movement.places}
      <span className="sr-only"> {movement.places === 1 ? 'place' : 'places'}</span>
    </span>
  )
}

export default function PodiumCard({ entry, featured = false }) {
  return (
    <article
      className={cn(
        'flex h-full flex-col rounded-[1.75rem] border p-5 sm:p-6',
        featured ? 'border-primary/30 bg-surface-raised' : 'border-border bg-surface',
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <span
          className={cn(
            'inline-flex h-7 min-w-7 items-center justify-center rounded-full px-2.5 font-mono text-[11px] font-semibold leading-none',
            featured
              ? 'bg-primary text-primary-foreground'
              : 'border border-border-strong bg-background/50 text-muted-foreground',
          )}
        >
          {padRank(entry.rank)}
        </span>
        <Movement movement={entry.movement} />
      </div>

      <div className="mt-5 flex items-center gap-3.5">
        <InitialsAvatar initials={entry.initials} tone={entry.team?.tone} size="lg" />
        <div className="min-w-0">
          <h3 className="truncate text-lg font-semibold tracking-[-0.03em] text-foreground">
            {entry.name}
          </h3>
          {entry.handle ? <p className="mt-0.5 truncate text-xs text-subtle-foreground">{entry.handle}</p> : null}
        </div>
      </div>

      {entry.team ? (
        <div className="mt-5 flex items-center gap-2 text-xs text-muted-foreground">
          <TeamMark team={entry.team} size="xs" />
          <span className="truncate">{entry.team.name}</span>
        </div>
      ) : null}

      <div className="mt-5 flex flex-1 items-end justify-between gap-4 border-t border-border/80 pt-5">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Points
          </p>
          <p className="mt-1.5 font-mono text-3xl font-semibold leading-none tracking-[-0.06em] text-foreground">
            {formatPoints(entry.points)}
          </p>
        </div>

        <div className="flex flex-col items-end gap-1.5 text-right">
          {entry.accuracy !== undefined && entry.accuracy !== null ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Target size={13} aria-hidden="true" className="text-primary" />
              {entry.accuracy}% accuracy
            </span>
          ) : null}
          {entry.streak !== undefined && entry.streak !== null ? (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <Flame
                size={13}
                aria-hidden="true"
                className={entry.streak > 0 ? 'text-primary' : 'text-subtle-foreground'}
              />
              {entry.streak > 0 ? `${entry.streak}-pick streak` : 'No active streak'}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  )
}
