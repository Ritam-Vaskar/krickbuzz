import Link from 'next/link'
import { cn } from '@/lib/utils'

export function KrikbuzzMark({ className }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex h-8 w-8 shrink-0 items-end justify-center gap-[3px] rounded-[10px] bg-primary px-[7px] py-[7px]',
        className,
      )}
    >
      <span className="h-[7px] w-[3px] rounded-full bg-primary-foreground" />
      <span className="h-[17px] w-[3px] rounded-full bg-primary-foreground" />
      <span className="h-[11px] w-[3px] rounded-full bg-primary-foreground" />
    </span>
  )
}

export default function KrikbuzzLogo({ href = '/', compact = false, className }) {
  return (
    <Link
      href={href}
      aria-label="Krikbuzz Live — home"
      className={cn(
        'group inline-flex w-fit items-center gap-2.5 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-4 focus-visible:ring-offset-background',
        className,
      )}
    >
      <KrikbuzzMark />
      <span className="flex items-center gap-2">
        <span className="text-[19px] font-semibold leading-none tracking-[-0.055em] text-foreground">
          Krikbuzz
        </span>
        {!compact ? (
          <span className="rounded-full border border-primary/25 bg-primary/10 px-2 py-[3px] font-mono text-[9px] font-semibold uppercase leading-none tracking-[0.16em] text-primary">
            Live
          </span>
        ) : null}
      </span>
    </Link>
  )
}
