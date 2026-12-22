'use client'

import { useRef, useState } from 'react'
import { Activity } from 'lucide-react'
import EmptyState from '@/components/ui/empty-state'
import { cn } from '@/lib/utils'

function describeMomentum(entry, battingTeam, bowlingTeam) {
  if (!entry) return ''
  if (entry.edge > 6) return `${battingTeam?.shortName || 'Batting side'} on top`
  if (entry.edge < -6) return `${bowlingTeam?.shortName || 'Bowling side'} on top`
  return 'Even over'
}

export default function MatchMomentumChart({ entries = [], battingTeam, bowlingTeam, className }) {
  const [selectedIndex, setSelectedIndex] = useState(null)
  const barRefs = useRef([])

  if (!entries.length) {
    return (
      <EmptyState
        compact
        icon={Activity}
        eyebrow="Momentum"
        title="Momentum builds from the first over"
        description="Over-by-over pressure appears here once the innings is underway."
        className={className}
      />
    )
  }

  const lastIndex = entries.length - 1
  const active = selectedIndex == null ? lastIndex : Math.min(Math.max(selectedIndex, 0), lastIndex)
  const activeEntry = entries[active]
  const scaleMax = Math.max(40, ...entries.map((entry) => Math.abs(entry.edge) || 0))
  const labelEvery = entries.length > 12 ? 4 : entries.length > 7 ? 2 : 1

  function handleKeyDown(event, index) {
    let next = null
    if (event.key === 'ArrowRight') next = Math.min(lastIndex, index + 1)
    else if (event.key === 'ArrowLeft') next = Math.max(0, index - 1)
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = lastIndex
    if (next == null) return
    event.preventDefault()
    setSelectedIndex(next)
    const node = barRefs.current[next]
    if (node) node.focus()
  }

  return (
    <figure className={cn('rounded-[1.5rem] border border-border bg-surface p-5 sm:p-6', className)}>
      <figcaption className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Match momentum
          </p>
          <h2 className="mt-1 text-base font-semibold tracking-[-0.03em] text-foreground">
            Who is carrying the innings
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[10px] uppercase tracking-[0.12em] text-subtle-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-primary" />
            {battingTeam?.shortName || 'Batting'} ahead
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-wicket" />
            {bowlingTeam?.shortName || 'Bowling'} ahead
          </span>
        </div>
      </figcaption>

      <div
        aria-live="polite"
        className="mt-4 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 rounded-2xl border border-border/80 bg-background/40 px-3.5 py-2.5"
      >
        <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
          Over {activeEntry.over}
        </p>
        <p className="text-xs text-foreground">
          <span className="font-mono font-semibold">{activeEntry.runs}</span>{' '}
          {activeEntry.runs === 1 ? 'run' : 'runs'}
          {activeEntry.wickets ? (
            <>
              {' · '}
              <span className="font-mono font-semibold text-wicket">{activeEntry.wickets}</span>{' '}
              {activeEntry.wickets === 1 ? 'wicket' : 'wickets'}
            </>
          ) : null}
          <span className="text-subtle-foreground"> · </span>
          {describeMomentum(activeEntry, battingTeam, bowlingTeam)}
        </p>
      </div>

      <div className="mt-4">
        <ol className="flex h-40 items-stretch gap-0.5 sm:h-48 sm:gap-1">
          {entries.map((entry, index) => {
            const edge = Number(entry.edge) || 0
            const height = `${Math.max(8, (Math.abs(edge) / scaleMax) * 100)}%`
            const isActive = active === index
            return (
              <li key={entry.over} className="flex min-w-0 flex-1">
                <button
                  ref={(node) => {
                    barRefs.current[index] = node
                  }}
                  type="button"
                  tabIndex={isActive ? 0 : -1}
                  onFocus={() => setSelectedIndex(index)}
                  onMouseEnter={() => setSelectedIndex(index)}
                  onKeyDown={(event) => handleKeyDown(event, index)}
                  aria-label={`Over ${entry.over}: ${entry.runs} ${entry.runs === 1 ? 'run' : 'runs'}${
                    entry.wickets ? `, ${entry.wickets} ${entry.wickets === 1 ? 'wicket' : 'wickets'}` : ''
                  }. ${describeMomentum(entry, battingTeam, bowlingTeam)}.`}
                  className="group flex h-full w-full flex-col rounded-md outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                >
                  <span aria-hidden="true" className="flex h-1/2 w-full items-end justify-center px-px">
                    {edge > 0 ? (
                      <span
                        className={cn(
                          'w-full rounded-t-md transition-colors',
                          isActive ? 'bg-primary' : 'bg-primary/50 group-hover:bg-primary/75',
                        )}
                        style={{ height }}
                      />
                    ) : null}
                  </span>
                  <span aria-hidden="true" className="h-px w-full bg-border-strong" />
                  <span aria-hidden="true" className="flex h-1/2 w-full items-start justify-center px-px">
                    {edge < 0 ? (
                      <span
                        className={cn(
                          'w-full rounded-b-md transition-colors',
                          isActive ? 'bg-wicket' : 'bg-wicket/45 group-hover:bg-wicket/70',
                        )}
                        style={{ height }}
                      />
                    ) : null}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>

        <div className="mt-1.5 flex gap-0.5 sm:gap-1" aria-hidden="true">
          {entries.map((entry, index) => (
            <span
              key={entry.over}
              className={cn(
                'flex-1 text-center font-mono text-[9px] leading-none',
                active === index ? 'text-foreground' : 'text-subtle-foreground',
              )}
            >
              {(lastIndex - index) % labelEvery === 0 ? entry.over : ''}
            </span>
          ))}
        </div>
      </div>

      <p className="mt-3 text-pretty text-[11px] leading-5 text-subtle-foreground">
        Bars rise when the batting side owns the over and drop below the line when the bowlers
        tighten the screws. Hover or use the arrow keys on the bars to step through each over.
      </p>
    </figure>
  )
}
