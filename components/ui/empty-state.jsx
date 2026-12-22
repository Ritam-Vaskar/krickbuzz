import { cn } from '@/lib/utils'

export default function EmptyState({
  icon: Icon,
  eyebrow,
  title,
  description,
  action,
  compact = false,
  className,
}) {
  return (
    <div
      className={cn(
        'flex flex-col items-center rounded-[1.75rem] border border-border bg-surface text-center',
        compact ? 'px-5 py-8' : 'px-6 py-12 sm:px-10 sm:py-16',
        className,
      )}
    >
      {Icon ? (
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10 text-primary">
          <Icon size={22} aria-hidden="true" />
        </span>
      ) : null}

      {eyebrow ? (
        <p className="mt-5 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          {eyebrow}
        </p>
      ) : null}

      <h2
        className={cn(
          'text-balance font-semibold tracking-[-0.035em] text-foreground',
          eyebrow ? 'mt-2' : 'mt-5',
          compact ? 'text-lg' : 'text-2xl',
        )}
      >
        {title}
      </h2>

      {description ? (
        <p className="mt-2.5 max-w-md text-pretty text-sm leading-6 text-muted-foreground">
          {description}
        </p>
      ) : null}

      {action ? <div className="mt-6 flex flex-wrap justify-center gap-2.5">{action}</div> : null}
    </div>
  )
}
