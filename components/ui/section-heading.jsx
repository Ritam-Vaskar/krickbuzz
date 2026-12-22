import { cn } from '@/lib/utils'
import LiveDot from './live-dot'

export default function SectionHeading({
  id,
  eyebrow,
  title,
  description,
  count,
  tone = 'default',
  action,
  className,
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between',
        className,
      )}
    >
      <div className="max-w-2xl">
        <div className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          {tone === 'live' ? (
            <LiveDot />
          ) : (
            <span aria-hidden="true" className="h-1 w-1 rounded-full bg-subtle-foreground" />
          )}
          <span>{eyebrow}</span>
          {typeof count === 'number' ? (
            <span className="text-subtle-foreground">/ {String(count).padStart(2, '0')}</span>
          ) : null}
        </div>

        <h2
          id={id}
          className="mt-2.5 text-balance text-2xl font-semibold tracking-[-0.04em] text-foreground sm:text-3xl"
        >
          {title}
        </h2>

        {description ? (
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">{description}</p>
        ) : null}
      </div>

      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  )
}
