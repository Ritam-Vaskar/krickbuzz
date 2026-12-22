import { cn } from '@/lib/utils'
import { Sparkles } from 'lucide-react'
import BallChip from './ball-chip'

function groupBalls(balls, order) {
  const groups = new Map()

  for (const ball of balls) {
    const key = ball.over
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(ball)
  }

  return [...groups.entries()]
    .map(([over, entries]) => {
      const ascending = [...entries].sort((a, b) => a.seq - b.seq)
      return {
        over,
        latest: ascending[ascending.length - 1],
        balls: order === 'newest' ? [...ascending].reverse() : ascending,
      }
    })
    .sort((a, b) => (order === 'newest' ? b.over - a.over : a.over - b.over))
}

export default function BallByBallFeed({ balls = [], order = 'newest', className }) {
  if (!balls.length) return null

  const groups = groupBalls(balls, order)

  return (
    <div className={cn('flex flex-col gap-6', className)}>
      {groups.map((group) => {
        const overRuns = group.latest?.overRuns
        const overWickets = group.latest?.overWickets
        const hasOverTotal = typeof overRuns === 'number'

        return (
          <section key={group.over} aria-label={`Over ${group.over}`}>
            <div className="flex items-center justify-between gap-3 border-b border-border/70 pb-2.5">
              <h3 className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                Over {group.over}
              </h3>
              {hasOverTotal ? (
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-subtle-foreground">
                  {overRuns} {overRuns === 1 ? 'run' : 'runs'}
                  {overWickets ? ` · ${overWickets} ${overWickets === 1 ? 'wkt' : 'wkts'}` : ''}
                </span>
              ) : null}
            </div>

            <ol className="mt-1 flex flex-col">
              {group.balls.map((ball) => (
                <li
                  key={ball.id || ball.seq}
                  className={cn(
                    'grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-start gap-3 rounded-xl px-1.5 py-3',
                    ball.wicket
                      ? 'my-1.5 border border-wicket/25 bg-wicket/[0.07]'
                      : 'border-b border-border/50 last:border-b-0',
                  )}
                >
                  <span className="pt-0.5 font-mono text-[11px] font-medium leading-5 text-muted-foreground">
                    {ball.overs}
                  </span>

                  <div className="min-w-0">
                    <p className="text-pretty text-sm leading-6 text-foreground/90">
                      {ball.text}
                      {ball.aiGenerated ? (
                        <span className="ml-2 inline-flex items-center gap-1 align-middle font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-primary">
                          <Sparkles size={10} aria-hidden="true" />
                          AI-generated
                        </span>
                      ) : null}
                    </p>
                    <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-subtle-foreground">
                      {ball.scoreAfter}
                      {ball.wicket ? <span className="text-wicket"> · Wicket</span> : null}
                    </p>
                  </div>

                  <BallChip ball={ball} />
                </li>
              ))}
            </ol>
          </section>
        )
      })}
    </div>
  )
}
