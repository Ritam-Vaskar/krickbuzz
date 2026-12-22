import { cn } from '@/lib/utils'

export function Skeleton({ className }) {
  return (
    <div
      aria-hidden="true"
      className={cn('rounded-2xl bg-foreground/[0.06] motion-safe:animate-pulse', className)}
    />
  )
}

export default Skeleton
