'use client'

import { useMemo, useState } from 'react'
import { ArrowDownUp, Mic } from 'lucide-react'
import EmptyState from '@/components/ui/empty-state'
import { cn } from '@/lib/utils'
import BallByBallFeed from './ball-by-ball-feed'

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'boundaries', label: 'Boundaries' },
  { id: 'wickets', label: 'Wickets' },
]

export default function CommentaryPanel({ balls = [], matchStatus = 'live' }) {
  const [filter, setFilter] = useState('all')
  const [order, setOrder] = useState('newest')

  const counts = useMemo(
    () => ({
      all: balls.length,
      boundaries: balls.filter((ball) => ball.boundary).length,
      wickets: balls.filter((ball) => ball.wicket).length,
    }),
    [balls],
  )

  const filtered = useMemo(() => {
    if (filter === 'boundaries') return balls.filter((ball) => ball.boundary)
    if (filter === 'wickets') return balls.filter((ball) => ball.wicket)
    return balls
  }, [balls, filter])

  if (!balls.length) {
    return (
      <EmptyState
        compact
        icon={Mic}
        eyebrow="Waiting for the first ball"
        title="Commentary hasn't started yet"
        description={
          matchStatus === 'completed'
            ? 'The ball-by-ball feed for this match is not available.'
            : 'Every delivery will land here, ball by ball, as soon as play begins.'
        }
      />
    )
  }

  return (
    <section
      aria-label="Ball-by-ball commentary"
      className="overflow-hidden rounded-[1.75rem] border border-border bg-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter commentary">
          {FILTERS.map((item) => {
            const active = filter === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(item.id)}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-full border px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-primary/60',
                  active
                    ? 'border-primary/40 bg-primary/12 text-primary'
                    : 'border-border bg-background/40 text-muted-foreground hover:border-border-strong hover:text-foreground',
                )}
              >
                {item.label}
                <span className={cn('font-normal', active ? 'text-primary/80' : 'text-subtle-foreground')}>
                  {counts[item.id]}
                </span>
              </button>
            )
          })}
        </div>

        <button
          type="button"
          onClick={() => setOrder((current) => (current === 'newest' ? 'oldest' : 'newest'))}
          aria-label={`Sort commentary: ${order === 'newest' ? 'newest delivery first' : 'in delivery order'}. Switch order.`}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border-strong bg-background/40 px-3 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground outline-none transition-colors hover:border-primary/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <ArrowDownUp size={12} aria-hidden="true" />
          {order === 'newest' ? 'Newest first' : 'In order'}
        </button>
      </div>

      <div className="border-t border-border/70 px-5 py-5 sm:px-6">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <p className="text-sm text-muted-foreground">
              {filter === 'wickets'
                ? 'No wickets in this commentary window yet.'
                : 'No boundaries in this commentary window yet.'}
            </p>
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="rounded-full border border-border-strong px-3.5 py-1.5 text-xs font-medium text-foreground outline-none transition-colors hover:border-primary/40 hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              Show all deliveries
            </button>
          </div>
        ) : (
          <>
            <p className="mb-5 font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
              Showing {filtered.length} {filtered.length === 1 ? 'delivery' : 'deliveries'} from the live feed
            </p>
            <BallByBallFeed balls={filtered} order={order} />
          </>
        )}
      </div>
    </section>
  )
}
