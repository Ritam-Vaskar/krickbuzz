import { cn } from '@/lib/utils'

export default function Field({ id, label, hint, error, children, className }) {
  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {label}
        </label>
        {hint ? <span className="text-[11px] text-subtle-foreground">{hint}</span> : null}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs leading-5 text-wicket">
          {error}
        </p>
      ) : null}
    </div>
  )
}
