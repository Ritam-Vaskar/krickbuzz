import { cn } from '@/lib/utils'

export default function Input({ className, invalid = false, ...props }) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={cn(
        'h-12 w-full rounded-xl border border-border-strong bg-background/60 px-4 text-sm text-foreground outline-none transition-[border-color,box-shadow,background-color] duration-200 placeholder:text-subtle-foreground focus:border-primary/60 focus:bg-background focus:ring-4 focus:ring-primary/10 aria-[invalid=true]:border-wicket/70 aria-[invalid=true]:ring-wicket/10 disabled:opacity-60',
        className,
      )}
      {...props}
    />
  )
}
