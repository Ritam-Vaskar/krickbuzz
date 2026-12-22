'use client'

import { useRef } from 'react'
import { formatOvers } from '@/lib/format'
import { cn } from '@/lib/utils'

export default function InningsTabs({ innings = [], value, onChange, className }) {
  const buttonRefs = useRef([])

  if (!innings.length) return null

  const activeIndex = Math.min(Math.max(Number(value) || 0, 0), innings.length - 1)

  function handleKeyDown(event, index) {
    let nextIndex = null
    if (event.key === 'ArrowRight') nextIndex = Math.min(innings.length - 1, index + 1)
    else if (event.key === 'ArrowLeft') nextIndex = Math.max(0, index - 1)
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = innings.length - 1
    if (nextIndex == null) return
    event.preventDefault()
    onChange(nextIndex)
    const node = buttonRefs.current[nextIndex]
    if (node) node.focus()
  }

  if (innings.length === 1) {
    const card = innings[0]
    return (
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-2xl border border-border-strong bg-background/40 px-4 py-3',
          className,
        )}
      >
        <div>
          <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-subtle-foreground">
            {card.label}
          </p>
          <p className="mt-1 text-sm font-medium text-foreground">{card.team.name}</p>
        </div>
        <p className="font-mono text-sm font-semibold text-foreground">
          {card.total.runs}
          <span className="text-muted-foreground">/{card.total.wickets}</span>{' '}
          <span className="text-[10px] font-normal text-subtle-foreground">
            ({formatOvers(card.total.overs)} ov)
          </span>
        </p>
      </div>
    )
  }

  return (
    <div
      role="tablist"
      aria-label="Innings"
      className={cn('grid gap-1.5 rounded-2xl border border-border bg-background/40 p-1.5 sm:grid-cols-2', className)}
    >
      {innings.map((card, index) => {
        const selected = index === activeIndex
        return (
          <button
            key={card.inningsIndex ?? index}
            ref={(node) => {
              buttonRefs.current[index] = node
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(index)}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={cn(
              'rounded-xl border px-3.5 py-2.5 text-left outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-primary/60',
              selected
                ? 'border-primary/30 bg-primary/10'
                : 'border-transparent hover:bg-foreground/[0.04]',
            )}
          >
            <span className="block font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-subtle-foreground">
              {card.label}
            </span>
            <span className="mt-1 flex items-baseline justify-between gap-2">
              <span
                className={cn(
                  'truncate text-sm font-medium',
                  selected ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {card.team.shortName}
              </span>
              <span className="shrink-0 font-mono text-sm font-semibold text-foreground">
                {card.total.runs}
                <span className="text-muted-foreground">/{card.total.wickets}</span>{' '}
                <span className="text-[10px] font-normal text-subtle-foreground">
                  ({formatOvers(card.total.overs)})
                </span>
              </span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
