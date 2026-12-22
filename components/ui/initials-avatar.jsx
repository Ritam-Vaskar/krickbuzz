import { getToneClasses } from '@/lib/tones'
import { cn } from '@/lib/utils'

const sizes = {
  sm: 'h-8 w-8 text-[10px]',
  md: 'h-10 w-10 text-xs',
  lg: 'h-14 w-14 text-sm',
  xl: 'h-20 w-20 text-lg',
}

export default function InitialsAvatar({ initials, tone = 'ice', size = 'md', className }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full border font-mono font-semibold tracking-[-0.03em]',
        getToneClasses(tone),
        sizes[size] || sizes.md,
        className,
      )}
    >
      {initials}
    </span>
  )
}
