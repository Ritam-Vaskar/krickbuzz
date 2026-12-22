import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'
import { getCurrentInnings, getLiveEquation, getLiveRateLabel } from '@/lib/cricket'
import ScoreRow from './score-row'
import StatusPill from './status-pill'

export default function LiveMatchCard({ match }) {
  const currentInnings = getCurrentInnings(match)
  const equation = getLiveEquation(match)
  const rateLabel = getLiveRateLabel(match)

  return (
    <Link
      href={`/match/${match.id}`}
      className="group flex flex-col rounded-[1.6rem] border border-border bg-surface p-4 outline-none transition-[border-color,background-color] duration-200 hover:border-border-strong hover:bg-surface-raised focus-visible:ring-2 focus-visible:ring-primary/60 sm:p-6"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill status="live" />
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
            {currentInnings?.label}
          </span>
        </div>
        <ArrowUpRight
          size={16}
          aria-hidden="true"
          className="text-subtle-foreground transition-colors duration-200 group-hover:text-primary"
        />
      </div>

      <div className="mt-4 flex flex-1 flex-col gap-1.5 sm:mt-5">
        {match.innings.map((innings, index) => (
          <ScoreRow
            key={innings.team.id}
            innings={innings}
            active={index === match.innings.length - 1}
          />
        ))}
      </div>

      <div className="mt-5 flex items-center justify-between gap-3 border-t border-border/80 pt-4">
        <p className="font-mono text-xs font-medium text-foreground">{equation}</p>
        <p className="hidden shrink-0 font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground sm:block">
          {rateLabel}
        </p>
      </div>

      <p className="mt-3 truncate text-xs text-muted-foreground">{match.venue}</p>
    </Link>
  )
}
