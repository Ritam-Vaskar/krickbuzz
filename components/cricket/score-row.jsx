import { formatOvers } from '@/lib/format'
import { cn } from '@/lib/utils'
import TeamMark from './team-mark'

const scoreSizes = {
  default: 'text-2xl sm:text-[1.9rem]',
  large: 'text-[2rem] sm:text-[2.65rem]',
  compact: 'text-xl',
}

const markSizes = {
  default: 'md',
  large: 'lg',
  compact: 'sm',
}

export default function ScoreRow({
  innings,
  active = false,
  size = 'default',
  muted = false,
  dense = false,
  className,
}) {
  if (!innings?.team) return null

  return (
    <div
      className={cn(
        'flex items-center',
        dense
          ? 'gap-3 py-2.5'
          : 'gap-3 rounded-2xl border px-3.5 py-3 sm:gap-4 sm:px-4',
        !dense && (active ? 'border-foreground/10 bg-background/55' : 'border-transparent'),
        className,
      )}
    >
      <TeamMark team={innings.team} size={markSizes[size] || markSizes.default} />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p
            className={cn(
              'truncate text-sm font-medium sm:text-base',
              muted ? 'text-muted-foreground' : 'text-foreground',
            )}
          >
            {innings.team.name}
          </p>
          {active && !dense ? (
            <span className="hidden shrink-0 items-center gap-1.5 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-primary sm:inline-flex">
              <span aria-hidden="true" className="h-1 w-1 rounded-full bg-primary" />
              Batting
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
          {innings.label}
        </p>
      </div>

      <div className="shrink-0 text-right">
        <p
          className={cn(
            'font-mono font-semibold leading-none tracking-[-0.06em] text-foreground',
            scoreSizes[size] || scoreSizes.default,
          )}
        >
          {innings.runs}
          <span className="text-muted-foreground">/{innings.wickets}</span>
        </p>
        <p className="mt-1.5 font-mono text-[11px] text-muted-foreground">
          {formatOvers(innings.overs)} ov
        </p>
      </div>
    </div>
  )
}
