import { Trophy } from 'lucide-react'
import ScoreRow from '@/components/cricket/score-row'
import TeamMark from '@/components/cricket/team-mark'
import {
  getCurrentInnings,
  getLiveEquation,
  getLiveRateLabel,
  getTeamById,
} from '@/lib/cricket'
import { formatDecimal, formatOvers } from '@/lib/format'
import CurrentPlayers from './current-players'
import MatchMomentumChart from './match-momentum-chart'
import RecentBalls from './recent-balls'

function Backdrop() {
  return (
    <>
      <div aria-hidden="true" className="stadium-backdrop absolute inset-0 opacity-20" />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-linear-to-r from-surface via-surface/95 to-surface/75"
      />
    </>
  )
}

export default function LiveScoreboard({ match, momentum = [], isCurrent = true }) {
  const isLive = match.status === 'live'
  const live = match.live
  const currentInnings = getCurrentInnings(match)

  if (isLive && live && currentInnings) {
    const battingTeam = getTeamById(match, live.battingTeamId) || currentInnings.team
    const bowlingTeam = getTeamById(match, live.bowlingTeamId)
    const equation = getLiveEquation(match)
    const rateLabel = getLiveRateLabel(match)
    const earlierInnings = match.innings.slice(0, -1)
    const showCurrentRate = Boolean(live.chase) && typeof live.currentRate === 'number'

    return (
      <>
        <section
          aria-label={isCurrent ? 'Live scoreboard' : 'Last confirmed score'}
          className="reveal relative isolate mt-7 overflow-hidden rounded-[1.9rem] border border-border bg-surface shadow-[0_30px_90px_-55px_rgba(0,0,0,0.95)]"
          style={{ animationDelay: '80ms' }}
        >
          <Backdrop />

          <div className="relative p-5 sm:p-7 lg:p-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                {currentInnings.label} · {isCurrent ? 'In progress' : 'Last confirmed in progress'}
              </p>
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
                {match.format} · {match.stage}
              </span>
            </div>

            <div className="mt-6 grid gap-7 lg:grid-cols-[minmax(0,1.15fr)_minmax(280px,0.85fr)] lg:gap-9">
              <div className="min-w-0">
                <div className="flex items-center gap-3.5">
                  <TeamMark team={battingTeam} size="lg" />
                  <div className="min-w-0">
                    <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-subtle-foreground">
                      Batting
                    </p>
                    <p className="truncate text-lg font-semibold tracking-[-0.03em] text-foreground sm:text-2xl">
                      {battingTeam.name}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-end gap-x-5 gap-y-2">
                  <p
                    aria-label={`${battingTeam.name} ${currentInnings.runs} for ${currentInnings.wickets}`}
                    className="font-mono text-[3.25rem] font-semibold leading-[0.9] tracking-[-0.07em] text-foreground sm:text-[4.5rem]"
                  >
                    {currentInnings.runs}
                    <span className="text-muted-foreground">/{currentInnings.wickets}</span>
                  </p>
                  <div className="flex flex-col gap-1 pb-1">
                    <span className="font-mono text-sm text-foreground">
                      {formatOvers(currentInnings.overs)}{' '}
                      <span className="text-muted-foreground">overs</span>
                    </span>
                    {bowlingTeam ? (
                      <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
                        vs {bowlingTeam.shortName}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center gap-2">
                  {equation ? (
                    <span className="rounded-full border border-primary/25 bg-primary/10 px-3 py-1.5 font-mono text-xs font-medium tracking-[-0.01em] text-primary">
                      {equation}
                    </span>
                  ) : null}
                  {rateLabel ? (
                    <span className="rounded-full border border-border-strong bg-background/50 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
                      {rateLabel}
                    </span>
                  ) : null}
                  {showCurrentRate ? (
                    <span className="rounded-full border border-border-strong bg-background/50 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
                      CRR {formatDecimal(live.currentRate)}
                    </span>
                  ) : null}
                </div>

                {earlierInnings.length > 0 ? (
                  <div className="mt-6 border-t border-border/80 pt-4">
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                      Earlier
                    </p>
                    <div className="mt-2.5 flex flex-col gap-1.5">
                      {earlierInnings.map((innings, index) => (
                        <ScoreRow
                          key={`${innings.team.id}-${index}`}
                          innings={innings}
                          dense
                          muted
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>

              <CurrentPlayers live={live} battingTeam={battingTeam} bowlingTeam={bowlingTeam} />
            </div>

            {live.recentBalls?.length ? (
              <div className="mt-6 border-t border-border/80 pt-5">
                <RecentBalls balls={live.recentBalls} lastWicket={live.lastWicket} />
              </div>
            ) : null}
          </div>
        </section>

        <MatchMomentumChart
          className="mt-5"
          entries={momentum}
          battingTeam={battingTeam}
          bowlingTeam={bowlingTeam}
        />
      </>
    )
  }

  if (!match.innings?.length) return null

  const finalInnings = currentInnings
  const battingTeam = finalInnings?.team
  const bowlingTeam =
    battingTeam?.id === match.homeTeam.id ? match.awayTeam : match.homeTeam

  return (
    <>
      <section
        aria-label="Final score"
        className="reveal relative isolate mt-7 overflow-hidden rounded-[1.9rem] border border-border bg-surface shadow-[0_30px_90px_-55px_rgba(0,0,0,0.95)]"
        style={{ animationDelay: '80ms' }}
      >
        <Backdrop />

        <div className="relative p-5 sm:p-7 lg:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Match complete
            </p>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
              {match.format} · {match.stage}
            </span>
          </div>

          <div className="mt-6 flex flex-col gap-2.5">
            {match.innings.map((innings, index) => (
              <ScoreRow
                key={`${innings.team.id}-${index}`}
                innings={innings}
                size="large"
                muted={
                  Boolean(match.result?.winnerTeamId) &&
                  match.result.winnerTeamId !== innings.team.id
                }
              />
            ))}
          </div>

          {match.result?.text ? (
            <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-primary/20 bg-primary/[0.06] px-4 py-3.5">
              <Trophy size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-primary" />
              <p className="text-pretty text-sm font-medium leading-5 text-foreground">
                {match.result.text}
              </p>
            </div>
          ) : null}

          {match.toss ? (
            <p className="mt-4 text-xs leading-5 text-muted-foreground">
              <span className="text-foreground">Toss:</span> {match.toss}
            </p>
          ) : null}
        </div>
      </section>

      <MatchMomentumChart
        className="mt-5"
        entries={momentum}
        battingTeam={battingTeam}
        bowlingTeam={bowlingTeam}
      />
    </>
  )
}
