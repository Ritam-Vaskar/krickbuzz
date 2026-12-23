import Link from 'next/link'
import { ArrowUpRight, MapPin } from 'lucide-react'
import { buttonStyles } from '@/components/ui/button'
import {
  getCurrentInnings,
  getLiveEquation,
  getLiveRateLabel,
  getTeamById,
} from '@/lib/cricket'
import CreasePanel from './crease-panel'
import RecentBalls from './recent-balls'
import ScoreRow from './score-row'
import StatusPill from './status-pill'

export default function FeaturedLiveCard({ match }) {
  const currentInnings = getCurrentInnings(match)
  const equation = getLiveEquation(match)
  const rateLabel = getLiveRateLabel(match)
  const battingTeam = getTeamById(match, match.live?.battingTeamId)
  const bowlingTeam = getTeamById(match, match.live?.bowlingTeamId)

  return (
    <article className="relative isolate overflow-hidden rounded-[1.9rem] border border-border bg-surface shadow-[0_30px_90px_-50px_rgba(0,0,0,0.95)]">
      <div aria-hidden="true" className="stadium-backdrop absolute inset-0 opacity-25" />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-linear-to-r from-surface via-surface/95 to-surface/70"
      />

      <div className="relative p-5 sm:p-7 lg:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <StatusPill status="live" />
            <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              {currentInnings?.label}{match.stage ? ` · ${match.stage}` : ''}
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin size={13} aria-hidden="true" />
            {match.venue}
          </span>
        </div>

        <div className="mt-6 grid gap-7 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)] lg:gap-9">
          <div className="min-w-0">
            <div className="flex flex-col gap-2">
              {match.innings.map((innings, index) => (
                <ScoreRow
                  key={innings.team.id}
                  innings={innings}
                  active={index === match.innings.length - 1}
                />
              ))}
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/80 pt-4">
              {equation ? (
                <p className="font-mono text-sm font-medium tracking-[-0.02em] text-foreground">
                  {equation}
                </p>
              ) : null}
              {equation && rateLabel ? (
                <span aria-hidden="true" className="h-3.5 w-px bg-border-strong" />
              ) : null}
              {rateLabel ? (
                <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
                  {rateLabel}
                </p>
              ) : null}
              <span className="ml-auto hidden font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground sm:block">
                {match.format}
              </span>
            </div>

            <RecentBalls
              balls={match.live?.recentBalls}
              lastWicket={match.live?.lastWicket}
              className="mt-5"
            />

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link href={`/match/${match.id}`} className={buttonStyles({ size: 'md' })}>
                Open match centre
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
                {match.league}
              </span>
            </div>
          </div>

          <CreasePanel live={match.live} battingTeam={battingTeam} bowlingTeam={bowlingTeam} />
        </div>
      </div>
    </article>
  )
}
