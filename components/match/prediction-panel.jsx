'use client'

import { useState } from 'react'
import { Check, TrendingUp } from 'lucide-react'
import TeamMark from '@/components/cricket/team-mark'
import EmptyState from '@/components/ui/empty-state'
import { getTeamById } from '@/lib/cricket'
import { cn } from '@/lib/utils'

function clampPercent(value) {
  const number = Number(value)
  if (!Number.isFinite(number)) return 0
  return Math.min(100, Math.max(0, number))
}

export default function PredictionPanel({ prediction, match, onVote, className }) {
  const [pendingOption, setPendingOption] = useState(null)
  const [error, setError] = useState(null)
  const [failedOption, setFailedOption] = useState(null)

  const winProbability = match?.live?.winProbability
  const battingTeam = match?.live ? getTeamById(match, match.live.battingTeamId) : null
  const bowlingTeam = match?.live ? getTeamById(match, match.live.bowlingTeamId) : null

  if (!prediction?.options?.length) {
    return (
      <EmptyState
        compact
        icon={TrendingUp}
        eyebrow="Predictions"
        title="No fan predictions for this match yet"
        description="Winner predictions open as soon as the teams are confirmed."
      />
    )
  }

  const totalVotes =
    prediction.totalVotes || prediction.options.reduce((sum, option) => sum + (option.votes || 0), 0)
  const userVote = prediction.userVote || null
  const locked = prediction.status !== 'open' || Boolean(userVote)
  const resultOption = prediction.resultOptionId
    ? prediction.options.find((option) => option.id === prediction.resultOptionId)
    : null

  async function vote(optionId) {
    if (locked || pendingOption) return
    setPendingOption(optionId)
    setError(null)
    setFailedOption(null)
    try {
      await onVote(optionId)
    } catch (voteError) {
      setError(voteError?.message || 'Your pick could not be saved. Please try again.')
      setFailedOption(optionId)
    } finally {
      setPendingOption(null)
    }
  }

  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <section
        aria-labelledby="prediction-heading"
        className="rounded-[1.5rem] border border-border bg-surface p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Fan prediction
          </p>
          <span
            className={cn(
              'inline-flex items-center rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase leading-none tracking-[0.14em]',
              prediction.status === 'open'
                ? 'border-primary/25 bg-primary/10 text-primary'
                : 'border-border-strong bg-background/50 text-muted-foreground',
            )}
          >
            {prediction.status === 'open' ? 'Open' : prediction.status === 'resolved' ? 'Result in' : 'Locked'}
          </span>
        </div>

        <h2
          id="prediction-heading"
          className="mt-2 text-balance text-lg font-semibold tracking-[-0.03em] text-foreground sm:text-xl"
        >
          {prediction.question}
        </h2>

        {prediction.status === 'resolved' && resultOption ? (
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            <span className="text-foreground">{resultOption.label}</span> took this one.
            {userVote
              ? userVote === prediction.resultOptionId
                ? ' You called it.'
                : ' Better luck next time.'
              : ' Fan predictions are closed for this match.'}
          </p>
        ) : userVote ? (
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            {prediction.scoringRule
              ? `Your pick is locked in — ${prediction.scoringRule}.`
              : 'Your pick is locked in — the fan split updates live until the result lands.'}
          </p>
        ) : (
          <p className="mt-2 text-xs leading-5 text-muted-foreground">
            {prediction.scoringRule || 'One pick per fan. Tap a side to lock it in.'}
          </p>
        )}

        <div
          role="group"
          aria-labelledby="prediction-heading"
          className="mt-4 flex flex-col gap-2.5"
        >
          {prediction.options.map((option) => {
            const team = getTeamById(match, option.id)
            const votes = Number(option.votes) || 0
            const percent = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0
            const chosen = userVote === option.id
            const isResult = prediction.resultOptionId === option.id
            const showResults = locked

            return (
              <button
                key={option.id}
                type="button"
                disabled={locked || Boolean(pendingOption)}
                aria-pressed={chosen}
                onClick={() => vote(option.id)}
                className={cn(
                  'relative w-full overflow-hidden rounded-2xl border px-4 py-3 text-left outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-default',
                  chosen || isResult
                    ? 'border-primary/50 bg-primary/[0.06]'
                    : 'border-border-strong bg-background/40',
                  !locked && 'hover:border-primary/40 hover:bg-primary/[0.04]',
                )}
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 bg-primary/10 transition-[width] duration-500"
                  style={{ width: showResults ? `${percent}%` : '0%' }}
                />

                <span className="relative flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2.5">
                    {team ? <TeamMark team={team} size="sm" /> : null}
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {option.label}
                        {isResult ? ' · Winner' : ''}
                      </span>
                      <span className="mt-0.5 block text-[11px] text-subtle-foreground">
                        {showResults
                          ? option.hint || `${votes.toLocaleString('en-IN')} ${votes === 1 ? 'vote' : 'votes'}`
                          : chosen
                            ? 'Your pick'
                            : option.hint || 'Back this side'}
                      </span>
                    </span>
                  </span>

                  <span className="shrink-0 text-right font-mono">
                    {pendingOption === option.id ? (
                      <span className="text-[11px] text-muted-foreground">Saving…</span>
                    ) : showResults ? (
                      <span className="text-sm font-semibold text-foreground">{percent}%</span>
                    ) : (
                      <span className="text-xs text-muted-foreground">Pick</span>
                    )}
                  </span>
                </span>

                {chosen ? (
                  <span className="relative mt-2 inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                    <Check size={12} aria-hidden="true" />
                    Your pick
                  </span>
                ) : null}
              </button>
            )
          })}
        </div>

        <p className="sr-only" role="status">
          {pendingOption ? 'Saving your prediction.' : ''}
        </p>

        {error ? (
          <div
            role="alert"
            className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-wicket/30 bg-wicket/[0.07] px-4 py-3"
          >
            <p className="text-xs leading-5 text-foreground">{error}</p>
            {failedOption ? (
              <button
                type="button"
                onClick={() => vote(failedOption)}
                className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-primary/60"
              >
                Try again
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      {winProbability && battingTeam && bowlingTeam ? (
        <section
          aria-label="Win probability model"
          className="rounded-[1.5rem] border border-border bg-surface p-5 sm:p-6"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Win probability
            </p>
            <p className="font-mono text-[11px] text-foreground">
              {Math.round(clampPercent(winProbability.batting))}%{' '}
              <span className="text-subtle-foreground">/</span>{' '}
              {Math.round(clampPercent(winProbability.bowling))}%
            </p>
          </div>

          <div
            role="img"
            aria-label={`${battingTeam.name} ${Math.round(clampPercent(winProbability.batting))} percent, ${bowlingTeam.name} ${Math.round(clampPercent(winProbability.bowling))} percent`}
            className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full bg-foreground/10"
          >
            <span
              className="h-full rounded-full bg-primary"
              style={{ width: `${clampPercent(winProbability.batting)}%` }}
            />
            <span className="h-full flex-1 rounded-full bg-wicket/70" />
          </div>

          <div className="mt-2 flex items-center justify-between gap-3 font-mono text-[10px] uppercase tracking-[0.12em] text-subtle-foreground">
            <span>{battingTeam.shortName} batting</span>
            <span>{bowlingTeam.shortName} bowling</span>
          </div>

          <p className="mt-3 text-xs leading-5 text-muted-foreground">
            Model estimate from the live feed — it moves with every delivery.
          </p>
        </section>
      ) : null}
    </div>
  )
}
