import LiveDot from '@/components/ui/live-dot'
import { cn } from '@/lib/utils'

const styles = {
  live: 'border-primary/25 bg-primary/10 text-primary',
  upcoming: 'border-border-strong bg-foreground/[0.04] text-muted-foreground',
  completed: 'border-border-strong bg-background/50 text-muted-foreground',
  stale: 'border-border-strong bg-background/50 text-muted-foreground',
}

const labels = {
  live: 'Live',
  upcoming: 'Upcoming',
  completed: 'Final',
  stale: 'Last confirmed live',
}

export default function StatusPill({ status = 'upcoming', className }) {
  const normalized = styles[status] ? status : 'upcoming'

  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase leading-none tracking-[0.16em]',
        styles[normalized],
        className,
      )}
    >
      {normalized === 'live' ? <LiveDot /> : null}
      {labels[normalized]}
    </span>
  )
}
