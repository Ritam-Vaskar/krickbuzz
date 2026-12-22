import { Trophy } from 'lucide-react'
import LeaderboardTable from '@/components/leaderboard/leaderboard-table'
import PodiumCard from '@/components/leaderboard/podium-card'
import DataNotice from '@/components/shared/data-notice'
import EmptyState from '@/components/ui/empty-state'
import { formatPoints, padRank } from '@/lib/format'
import { DATA_SOURCES } from '@/lib/constants'
import { getLeaderboard } from '@/services/leaderboard'
import { getHomeMatches } from '@/services/matches'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Match leaderboard',
  description: 'Follow the Krikbuzz Live fan leaderboard for the featured match.',
}

export default async function LeaderboardPage() {
  const matchData = await getHomeMatches()
  const match = matchData.live[0] || matchData.upcoming[0] || matchData.completed[0]
  const leaderboardData = await getLeaderboard({ matchId: match?.id })
  const items = leaderboardData.items
  const source =
    matchData.source === DATA_SOURCES.mock || leaderboardData.source === DATA_SOURCES.mock
      ? DATA_SOURCES.mock
      : DATA_SOURCES.api
  const topThree = items.slice(0, 3)
  const chasing = items.slice(3)
  const leader = items[0]
  const accuracies = items
    .map((entry) => Number(entry.accuracy))
    .filter(Number.isFinite)
  const bestAccuracy = accuracies.length ? Math.max(...accuracies) : null

  return (
    <div className="shell pb-20 pt-7 sm:pt-10">
      <DataNotice source={source} className="mb-6" />

      <header className="reveal flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Match leaderboard
          </p>
          <h1 className="mt-3 text-balance text-4xl font-semibold leading-[0.97] tracking-[-0.055em] text-foreground sm:text-5xl lg:text-6xl">
            The race for <span className="text-muted-foreground">bragging rights.</span>
          </h1>
          <p className="mt-4 max-w-xl text-pretty text-sm leading-6 text-muted-foreground sm:text-base">
            {match
              ? `Every bold call, every close finish. See who is reading ${match.homeTeam?.shortName ?? match.homeTeam?.name} vs ${match.awayTeam?.shortName ?? match.awayTeam?.name} best.`
              : 'Fan standings will appear when a match has been scheduled.'}
          </p>
        </div>

        {leader ? (
          <dl className={`grid w-full max-w-sm gap-3 lg:w-auto ${bestAccuracy === null ? 'grid-cols-1' : 'grid-cols-2 lg:min-w-[20rem]'}`}>
            <div className="rounded-2xl border border-border bg-surface p-4">
              <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-subtle-foreground">
                Top score
              </dt>
              <dd className="mt-2 font-mono text-2xl font-semibold tracking-[-0.05em] text-foreground">
                {formatPoints(leader.points)}
              </dd>
            </div>
            {bestAccuracy !== null ? <div className="rounded-2xl border border-border bg-surface p-4">
              <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-subtle-foreground">
                Best accuracy
              </dt>
              <dd className="mt-2 font-mono text-2xl font-semibold tracking-[-0.05em] text-foreground">
                {bestAccuracy}%
              </dd>
            </div> : null}
          </dl>
        ) : null}
      </header>

      {items.length === 0 ? (
        <EmptyState
          icon={Trophy}
          eyebrow="Season starting"
          title="No leaderboard entries yet"
          description="Standings will appear once the first predictions are scored."
          className="mt-9"
        />
      ) : (
        <>
          <section aria-label="Top three fans" className="mt-9 grid gap-4 md:grid-cols-3">
            {topThree.map((entry, index) => (
              <div
                key={entry.id}
                className="reveal h-full"
                style={{ animationDelay: `${80 + index * 60}ms` }}
              >
                <PodiumCard entry={entry} featured={index === 0} />
              </div>
            ))}
          </section>

          <LeaderboardTable
            entries={chasing}
            eyebrow={`Ranks 04–${padRank(items.length)}`}
            title="The chasing pack"
            season="Current standings"
          />
        </>
      )}
    </div>
  )
}
