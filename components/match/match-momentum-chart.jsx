'use client'

import { useRef, useState } from 'react'
import { Activity } from 'lucide-react'
import EmptyState from '@/components/ui/empty-state'
import { cn } from '@/lib/utils'

function InningsOverChart({ innings }) {
  const [selectedOver, setSelectedOver] = useState(null)
  const barRefs = useRef([])
  const overs = innings.overs || []
  const lastIndex = overs.length - 1
  const activeIndex =
    selectedOver == null
      ? lastIndex
      : Math.max(0, overs.findIndex((entry) => entry.over === selectedOver))
  const activeOver = overs[activeIndex]
  const maxRuns = Math.max(1, ...overs.map((entry) => entry.runs))
  const labelEvery = overs.length > 20 ? 5 : overs.length > 12 ? 3 : overs.length > 8 ? 2 : 1

  function handleKeyDown(event, index) {
    let next = null
    if (event.key === 'ArrowRight') next = Math.min(lastIndex, index + 1)
    else if (event.key === 'ArrowLeft') next = Math.max(0, index - 1)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = lastIndex
    if (next == null) return
    event.preventDefault()
    setSelectedOver(overs[next].over)
    barRefs.current[next]?.focus()
  }

  return (
    <section
      aria-label={`${innings.label || `Innings ${innings.inningsNumber}`} scoring chart`}
      className="rounded-2xl border border-border/80 bg-background/35 p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            {innings.label || `Innings ${innings.inningsNumber}`}
          </h3>
          {innings.team?.name ? (
            <p className="mt-0.5 text-xs text-muted-foreground">{innings.team.name}</p>
          ) : null}
        </div>
        {innings.isSimulated ? (
          <span className="rounded-full border border-wicket/30 bg-wicket/[0.08] px-2.5 py-1 font-mono text-[9px] font-semibold uppercase tracking-[0.14em] text-wicket">
            Simulated
          </span>
        ) : null}
      </header>

      {overs.length ? (
        <>
          <div
            aria-live="polite"
            className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border border-border/70 bg-surface/60 px-3 py-2"
          >
            <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
              Over {activeOver.over}
            </p>
            <p className="text-xs text-foreground">
              <span className="font-mono font-semibold">{activeOver.runs}</span>{' '}
              {activeOver.runs === 1 ? 'run' : 'runs'}
              <span className="text-subtle-foreground"> · </span>
              <span className={cn('font-mono font-semibold', activeOver.wickets && 'text-wicket')}>
                {activeOver.wickets}
              </span>{' '}
              {activeOver.wickets === 1 ? 'wicket' : 'wickets'}
              <span className="text-subtle-foreground"> · {activeOver.deliveries} deliveries</span>
            </p>
          </div>

          <div
            className="mt-4 overflow-x-auto pb-2"
            role="region"
            aria-label={`${innings.label || `Innings ${innings.inningsNumber}`} runs per over`}
            tabIndex={0}
          >
            <ol
              aria-label="Runs per over; wicket markers show wickets in that over"
              className="flex h-44 items-end gap-2 border-b border-border-strong px-1 sm:h-48"
              style={{ minWidth: `${overs.length * 2.75}rem` }}
            >
              {overs.map((entry, index) => {
                const isActive = activeIndex === index
                const barHeight = entry.runs === 0 ? 2 : Math.max(6, (entry.runs / maxRuns) * 100)
                const showLabel = index === 0 || entry.over % labelEvery === 0
                return (
                  <li key={`${innings.inningsId}-${entry.over}`} className="h-full w-9 shrink-0">
                    <button
                      ref={(node) => {
                        barRefs.current[index] = node
                      }}
                      type="button"
                      tabIndex={isActive ? 0 : -1}
                      onFocus={() => setSelectedOver(entry.over)}
                      onMouseEnter={() => setSelectedOver(entry.over)}
                      onKeyDown={(event) => handleKeyDown(event, index)}
                      aria-label={`Over ${entry.over}: ${entry.runs} ${entry.runs === 1 ? 'run' : 'runs'}, ${entry.wickets} ${entry.wickets === 1 ? 'wicket' : 'wickets'}`}
                      aria-pressed={isActive}
                      className="group flex h-full w-full flex-col items-center justify-end rounded-t-md outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                    >
                      <span className="h-4 font-mono text-[9px] font-semibold leading-4 text-wicket">
                        {entry.wickets ? `W${entry.wickets}` : ''}
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          'font-mono text-[10px] leading-5',
                          isActive ? 'text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        {entry.runs}
                      </span>
                      <span className="flex h-28 w-full items-end justify-center">
                        <span
                          aria-hidden="true"
                          className={cn(
                            'w-full rounded-t-md transition-colors',
                            entry.wickets
                              ? isActive
                                ? 'bg-wicket'
                                : 'bg-wicket/55 group-hover:bg-wicket/80'
                              : isActive
                                ? 'bg-primary'
                                : 'bg-primary/55 group-hover:bg-primary/80',
                          )}
                          style={{ height: `${barHeight}%` }}
                        />
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          'h-5 pt-1 font-mono text-[9px]',
                          showLabel ? 'text-subtle-foreground' : 'text-transparent',
                        )}
                      >
                        {showLabel ? entry.over : '0'}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ol>
          </div>

          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[9px] uppercase tracking-[0.12em] text-subtle-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2 w-2 rounded-sm bg-primary" />
              Runs
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2 w-2 rounded-sm bg-wicket" />
              Wicket over
            </span>
            <span>Over number · Runs above bar · Wickets marked W</span>
          </div>
        </>
      ) : (
        <p className="mt-4 rounded-xl border border-dashed border-border-strong px-3.5 py-4 text-xs leading-5 text-muted-foreground">
          No ball-by-ball data is available for this innings yet.
        </p>
      )}
    </section>
  )
}

export default function MatchMomentumChart({ innings = [], className }) {
  const availableInnings = innings.filter((entry) => entry && Array.isArray(entry.overs))

  if (!availableInnings.length || availableInnings.every((entry) => !entry.overs.length)) {
    return (
      <EmptyState
        compact
        icon={Activity}
        eyebrow="Match momentum"
        title="Ball-by-ball data is not available yet"
        description="The over-by-over runs and wickets chart will appear when recorded deliveries are available."
        className={className}
      />
    )
  }

  return (
    <figure className={cn('rounded-[1.5rem] border border-border bg-surface p-5 sm:p-6', className)}>
      <figcaption className="mb-4">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          Match momentum
        </p>
        <h2 className="mt-1 text-base font-semibold tracking-[-0.03em] text-foreground">
          Over-by-over runs and wickets
        </h2>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Each innings is shown separately. Values come from recorded deliveries.
        </p>
      </figcaption>
      <div className="flex flex-col gap-3">
        {availableInnings.map((entry) => (
          <InningsOverChart key={entry.inningsId} innings={entry} />
        ))}
      </div>
    </figure>
  )
}
