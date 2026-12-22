import { getToneClasses } from '@/lib/tones'
import { cn } from '@/lib/utils'

const sizes = {
  xs: 'h-7 w-7 text-[9px]',
  sm: 'h-9 w-9 text-[11px]',
  md: 'h-11 w-11 text-xs',
  lg: 'h-14 w-14 text-sm',
  xl: 'h-[4.5rem] w-[4.5rem] text-lg',
}

export default function TeamMark({ team, size = 'md', className }) {
  if (!team) return null

  return (
    <span
      aria-hidden="true"
      className={cn(
        'team-mark inline-flex shrink-0 items-center justify-center border font-mono font-bold tracking-[-0.04em]',
        getToneClasses(team.tone),
        sizes[size] || sizes.md,
        className,
      )}
    >
      {team.code}
    </span>
  )
}
