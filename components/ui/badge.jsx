import { cn } from '@/lib/utils'

const tones = {
  neutral: 'border-border-strong bg-foreground/[0.04] text-muted-foreground',
  live: 'border-primary/25 bg-primary/10 text-primary',
  wicket: 'border-wicket/30 bg-wicket/10 text-wicket',
  outline: 'border-border-strong bg-transparent text-muted-foreground',
}

export default function Badge({ tone = 'neutral', className, children }) {
  return (
    <span
      className={cn(
        'inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase leading-none tracking-[0.14em]',
        tones[tone] || tones.neutral,
        className,
      )}
    >
      {children}
    </span>
  )
}
