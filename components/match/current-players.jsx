import { getEconomy, getStrikeRate } from '@/lib/cricket'
import { cn } from '@/lib/utils'

export default function CurrentPlayers({ live, battingTeam, bowlingTeam, className }) {
  if (!live) return null

  const batters = live.batters || []
  const bowler = live.bowler

  return (
    <aside
      aria-label="Current players"
      className={cn(
        'rounded-[1.4rem] border border-border/90 bg-background/65 p-4 backdrop-blur-md sm:p-5',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          At the crease
        </p>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
          {battingTeam?.shortName || 'Batting'}
        </span>
      </div>

      {batters.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Batters not confirmed yet.</p>
      ) : (
        <ul className="mt-3.5 flex flex-col gap-3">
          {batters.map((batter) => (
            <li key={batter.name} className="flex items-baseline justify-between gap-3">
              <div className="min-w-0">
                <p
                  className={cn(
                    'truncate text-sm',
                    batter.onStrike ? 'font-semibold text-foreground' : 'text-foreground/85',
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
                  4s {batter.fours ?? 0} · 6s {batter.sixes ?? 0} · SR {getStrikeRate(batter)}
                </p>
              </div>
              <p className="shrink-0 font-mono text-base font-semibold text-foreground">
                {batter.runs}
                <span className="text-sm font-normal text-muted-foreground"> ({batter.balls})</span>
              </p>
            </li>
          ))}
        </ul>
      )}

      {bowler ? (
        <div className="mt-4 border-t border-border/80 pt-4">
          <div className="flex items-center justify-between gap-3">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Bowling{bowlingTeam ? ` · ${bowlingTeam.shortName}` : ''}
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
    </aside>
  )
}
