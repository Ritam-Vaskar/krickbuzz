import { cn } from '@/lib/utils'
import BallChip from './ball-chip'

export default function RecentBalls({ balls = [], lastWicket, label = 'Recent deliveries', className }) {
  if (!balls.length) return null

  return (
    <div className={cn('flex flex-wrap items-start gap-x-8 gap-y-4', className)}>
      <div>
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          {label}
        </p>
        <ol className="mt-2.5 flex flex-wrap items-center gap-1.5" aria-label={`${label}, oldest first`}>
          {balls.map((ball, index) => (
            <li key={`${ball.label ?? ball.runs}-${index}`}>
              <BallChip ball={ball} />
            </li>
          ))}
        </ol>
      </div>

      {lastWicket ? (
        <div className="min-w-0 max-w-md border-border/80 sm:border-l sm:pl-6">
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
