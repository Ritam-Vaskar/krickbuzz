import { cn } from '@/lib/utils'

function getBallClasses(ball) {
  if (ball.wicket) {
    return 'border-wicket bg-wicket text-wicket-foreground'
  }

  if (ball.boundary) {
    return 'border-primary/40 bg-primary/10 text-primary'
  }

  if (ball.runs === 0) {
    return 'border-border-strong bg-background/60 text-muted-foreground'
  }

  return 'border-border-strong bg-background/40 text-foreground'
}

function getBallLabel(ball) {
  if (ball.wicket) return 'Wicket'
  if (ball.runs === 0) return 'Dot ball'
  return `${ball.runs} ${ball.runs === 1 ? 'run' : 'runs'}`
}

export default function RecentBalls({ balls = [], label = 'Last six', lastWicket, className }) {
  if (!balls.length) return null

  return (
    <div className={cn('flex flex-wrap items-center gap-x-5 gap-y-3.5', className)}>
      <div>
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          {label}
        </p>
        <div className="mt-2 flex items-center gap-1.5">
          {balls.map((ball, index) => {
            const dotBall = !ball.wicket && ball.runs === 0

            return (
              <span
                key={`${ball.label}-${index}`}
                role="img"
                aria-label={getBallLabel(ball)}
                className={cn(
                  'flex h-7 w-7 items-center justify-center rounded-full border font-mono text-[11px] font-semibold leading-none',
                  getBallClasses(ball),
                )}
              >
                {ball.wicket ? 'W' : dotBall ? '•' : ball.label}
              </span>
            )
          })}
        </div>
      </div>

      {lastWicket ? (
        <div className="min-w-0 max-w-md border-border/80 sm:border-l sm:pl-5">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-wicket">
            Last wicket
          </p>
          <p className="mt-1.5 text-xs leading-5 text-muted-foreground">
            <span className="text-foreground">{lastWicket.batter}</span> {lastWicket.dismissal}{' '}
            <span className="whitespace-nowrap font-mono">
              · {lastWicket.score} ({lastWicket.over})
            </span>
          </p>
        </div>
      ) : null}
    </div>
  )
}
