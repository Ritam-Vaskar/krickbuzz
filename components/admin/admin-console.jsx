'use client'

import { useEffect, useState } from 'react'
import { AlertCircle, LoaderCircle, RadioTower, ShieldCheck } from 'lucide-react'
import Badge from '@/components/ui/badge'
import Button from '@/components/ui/button'
import { getMatches } from '@/services/matches'
import { controlMatchSimulator } from '@/services/admin'

export default function AdminConsole() {
  const [matches, setMatches] = useState([])
  const [matchId, setMatchId] = useState('')
  const [loading, setLoading] = useState(true)
  const [pendingAction, setPendingAction] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    getMatches()
      .then(({ items }) => {
        if (!active) return
        setMatches(items)
        setMatchId(items[0]?.id ?? '')
      })
      .catch(() => {
        if (active) setError('Matches could not be loaded. Check the API connection and try again.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  async function runAction(action) {
    if (!matchId || pendingAction) return
    setPendingAction(action)
    setError('')
    setNotice('')
    try {
      await controlMatchSimulator(matchId, action)
      setNotice(`Simulator ${action} request completed.`)
    } catch (actionError) {
      setError(actionError?.message || `Unable to ${action} the simulator.`)
    } finally {
      setPendingAction('')
    }
  }

  return (
    <div className="shell pb-20 pt-7 sm:pt-10">
      <header className="max-w-3xl">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          Operations
        </p>
        <h1 className="mt-3 text-balance text-4xl font-semibold leading-[0.98] tracking-[-0.055em] text-foreground sm:text-5xl lg:text-6xl">
          Matchday <span className="text-muted-foreground">control room.</span>
        </h1>
        <p className="mt-4 max-w-xl text-pretty text-sm leading-6 text-muted-foreground sm:text-base">
          Simulator commands are sent to the protected Express endpoint and require an administrator account.
        </p>
      </header>

      <section className="mt-8 max-w-2xl rounded-[1.75rem] border border-border bg-surface p-5 sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
              <RadioTower size={20} aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-foreground">Simulator controls</h2>
              <p className="mt-1 text-sm leading-5 text-muted-foreground">
                Choose a match, then start, stop, or reset its simulator.
              </p>
            </div>
          </div>
          <Badge tone="outline"><ShieldCheck size={12} aria-hidden="true" /> Admin</Badge>
        </div>

        <label htmlFor="simulator-match" className="mt-6 block text-xs font-medium text-muted-foreground">
          Match
        </label>
        <select
          id="simulator-match"
          value={matchId}
          onChange={(event) => setMatchId(event.target.value)}
          disabled={loading || matches.length === 0 || Boolean(pendingAction)}
          className="mt-2 h-11 w-full rounded-xl border border-border-strong bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-60"
        >
          <option value="">{loading ? 'Loading matches…' : 'Select a match'}</option>
          {matches.map((match) => (
            <option key={match.id} value={match.id}>
              {match.homeTeam?.shortName ?? match.homeTeam?.name ?? 'Home'} vs {match.awayTeam?.shortName ?? match.awayTeam?.name ?? 'Away'} · {match.status}
            </option>
          ))}
        </select>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {['start', 'stop', 'reset'].map((action) => (
            <Button
              key={action}
              type="button"
              variant={action === 'reset' ? 'secondary' : 'primary'}
              disabled={!matchId || loading || Boolean(pendingAction)}
              onClick={() => runAction(action)}
            >
              {pendingAction === action ? <LoaderCircle size={15} className="animate-spin" /> : null}
              {pendingAction === action ? 'Working…' : action[0].toUpperCase() + action.slice(1)}
            </Button>
          ))}
        </div>

        {error ? (
          <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-wicket/30 bg-wicket/[0.08] p-3 text-sm leading-5 text-wicket">
            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /> {error}
          </p>
        ) : null}
        {notice ? <p role="status" className="mt-4 text-sm text-primary">{notice}</p> : null}
        {!loading && matches.length === 0 && !error ? (
          <p className="mt-4 text-sm text-muted-foreground">No matches are available for simulator controls.</p>
        ) : null}
      </section>
    </div>
  )
}
