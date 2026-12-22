import { FlaskConical } from 'lucide-react'
import { DATA_SOURCES } from '@/lib/constants'
import { cn } from '@/lib/utils'

export default function DataNotice({ source, className }) {
  if (source !== DATA_SOURCES.mock) {
    return null
  }

  return (
    <div
      role="note"
      className={cn(
        'flex items-start gap-3 rounded-2xl border border-wicket/25 bg-wicket/[0.07] px-4 py-3.5 sm:items-center sm:px-5',
        className,
      )}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-wicket/25 bg-wicket/10 text-wicket">
        <FlaskConical size={15} aria-hidden="true" />
      </span>
      <p className="text-pretty text-xs leading-5 text-muted-foreground sm:text-[13px]">
        <span className="font-semibold text-foreground">Demo mode.</span> Every score, result,
        profile detail and leaderboard entry on this page is sample data from{' '}
        <code className="font-mono text-[11px] text-wicket">lib/dev/mock-data.js</code>. No live
        feed is connected.
      </p>
    </div>
  )
}
