import { getEconomy, getStrikeRate } from '@/lib/cricket'
import { formatDecimal } from '@/lib/format'
import { cn } from '@/lib/utils'

export default function CreasePanel({ live, battingTeam, bowlingTeam, className }) {
  if (!live) return null

  const { batters = [], bowler, winProbability } = live

  return (
    <aside
      className={cn(
        'rounded-[1.4rem] border border-border/90 bg-background/65 p-4 backdrop-blur-md sm:p-5',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          At the crease
        </p>
        <span className="font-mono text-[10px] text-subtle-foreground">BAT</span>
      </div>

      <ul className="mt-3.5 flex flex-col gap-3">
        {batters.map((batter) => (
          <li key={batter.name} className="flex items-baseline justify-between gap-3">
            <div className="min-w-0">
              <p
                className={cn(
                  'truncate text-sm text-foreground',
                  batter.onStrike ? 'font-semibold' : 'font-normal text-foreground/85',
                )}
              >
                {batter.name}
                {batter.onStrike ? (
                  <>
                    <span aria-hidden="true" className="ml-1 text-primary">
                      *
                    </span>
                    <span className="sr-only">, on strike</span>
                  </>
                ) : null}
              </p>
              <p className="mt-0.5 font-mono text-[10px] text-subtle-foreground">
                SR {getStrikeRate(batter)}
              </p>
            </div>
            <p className="shrink-0 font-mono text-sm font-medium text-foreground">
              {batter.runs}
              <span className="text-muted-foreground"> ({batter.balls})</span>
            </p>
          </li>
        ))}
      </ul>

      {bowler ? (
        <div className="mt-4 border-t border-border/80 pt-4">
          <div className="flex items-center justify-between gap-3">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Bowler
            </p>
            <p className="font-mono text-xs font-medium text-foreground">
              {bowler.overs}-{bowler.maidens}-{bowler.runs}-{bowler.wickets}
            </p>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-3">
            <p className="truncate text-sm text-foreground/90">{bowler.name}</p>
            <p className="shrink-0 font-mono text-[10px] text-subtle-foreground">
              Econ {getEconomy(bowler)}
            </p>
          </div>
        </div>
      ) : null}

      {winProbability ? (
        <div className="mt-4 border-t border-border/80 pt-4">
          <div className="flex items-center justify-between gap-3">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Win probability
            </p>
            <p className="font-mono text-[11px] text-foreground">
              {formatDecimal(winProbability.batting, 0)}%{' '}
              <span className="text-subtle-foreground">/</span>{' '}
              {formatDecimal(winProbability.bowling, 0)}%
            </p>
          </div>

          <div
            role="img"
            aria-label={`${battingTeam?.shortName || 'Batting side'} ${winProbability.batting} percent, ${bowlingTeam?.shortName || 'Bowling side'} ${winProbability.bowling} percent`}
            className="mt-2.5 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-foreground/10"
          >
            <span
              className="h-full rounded-full bg-primary"
              style={{ width: `${winProbability.batting}%` }}
            />
            <span className="h-full flex-1 rounded-full bg-foreground/25" />
          </div>

          <div className="mt-2 flex items-center justify-between gap-3 font-mono text-[10px] uppercase tracking-[0.12em] text-subtle-foreground">
            <span>{battingTeam?.shortName || 'Batting'}</span>
            <span>{bowlingTeam?.shortName || 'Bowling'}</span>
          </div>
        </div>
      ) : null}
    </aside>
  )
}
