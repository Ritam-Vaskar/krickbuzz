import { cn } from '@/lib/utils'

const sizes = {
  sm: 'h-7 min-w-7 px-1 text-[10px]',
  md: 'h-8 min-w-8 px-1.5 text-[11px]',
}

export function getBallChipClasses(ball = {}) {
  if (ball.wicket) return 'border-wicket bg-wicket text-wicket-foreground'
  if (ball.wide || ball.noBall) return 'border-dashed border-wicket/50 bg-transparent text-wicket'
  if (ball.six || ball.runs === 6) return 'border-primary bg-primary text-primary-foreground'
  if (ball.boundary || ball.runs === 4) return 'border-primary/40 bg-primary/12 text-primary'
  if ((ball.runs ?? 0) === 0) return 'border-border-strong bg-background/60 text-subtle-foreground'
  return 'border-border-strong bg-background/40 text-foreground'
}

export function getBallLabel(ball = {}) {
  if (ball.wicket) return 'Wicket'
  if (ball.wide) return 'Wide'
  if (ball.noBall) return 'No ball'
  const runs = Number(ball.runs) || 0
  if (runs === 0) return 'Dot ball'
  if (runs === 6) return 'Six'
  if (runs === 4) return 'Four'
  return `${runs} ${runs === 1 ? 'run' : 'runs'}`
}

export function getBallText(ball = {}) {
  if (ball.wicket) return 'W'
  if (ball.wide) return 'wd'
  if (ball.noBall) return 'nb'
  const runs = Number(ball.runs) || 0
  if (runs === 0) return '•'
  return String(runs)
}

export default function BallChip({ ball, size = 'md', className }) {
  return (
    <span
      title={getBallLabel(ball)}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border font-mono font-semibold leading-none',
        sizes[size] || sizes.md,
        getBallChipClasses(ball),
        className,
      )}
    >
      <span aria-hidden="true">{getBallText(ball)}</span>
      <span className="sr-only">{getBallLabel(ball)}</span>
    </span>
  )
}
