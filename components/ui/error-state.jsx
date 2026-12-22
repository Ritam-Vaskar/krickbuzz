import { AlertCircle, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import Button from './button'

export default function ErrorState({
  title = 'We lost the feed',
  description = 'The score feed could not be reached. Check your connection and try again.',
  detail,
  onRetry,
  className,
}) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center rounded-[1.75rem] border border-border bg-surface px-6 py-12 text-center sm:px-10 sm:py-16',
        className,
      )}
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-wicket/25 bg-wicket/10 text-wicket">
        <AlertCircle size={22} aria-hidden="true" />
      </span>
      <p className="mt-5 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-wicket">
        Connection lost
      </p>
      <h2 className="mt-2 text-balance text-2xl font-semibold tracking-[-0.035em] text-foreground">
        {title}
      </h2>
      <p className="mt-2.5 max-w-md text-pretty text-sm leading-6 text-muted-foreground">
        {description}
      </p>

      {detail ? (
        <p className="mt-4 max-w-lg break-words rounded-xl border border-border bg-background/60 px-3.5 py-2.5 font-mono text-[11px] leading-5 text-muted-foreground">
          {detail}
        </p>
      ) : null}

      {onRetry ? (
        <Button onClick={onRetry} className="mt-6">
          <RefreshCw size={15} aria-hidden="true" />
          Try again
        </Button>
      ) : null}
    </div>
  )
}
