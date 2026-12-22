import { Trophy } from 'lucide-react'
import LeaderboardTable from '@/components/leaderboard/leaderboard-table'
import PodiumCard from '@/components/leaderboard/podium-card'
import DataNotice from '@/components/shared/data-notice'
import EmptyState from '@/components/ui/empty-state'
import { formatPoints, padRank } from '@/lib/format'
import { getLeaderboard } from '@/services/leaderboard'

export const dynamic = 'force-dynamic'

export const metadata = {
  title: 'Leaderboard',
  description: 'Follow the Krikbuzz Live fan leaderboard — points, accuracy and streaks across the season.',
}

export default async function LeaderboardPage() {
  const { items, source } = await getLeaderboard()
  const topThree = items.slice(0, 3)
  const chasing = items.slice(3)
  const leader = items[0]
  const bestAccuracy = items.reduce(
    (best, entry) => Math.max(best, Number(entry.accuracy) || 0),
    0,
  )

  return (
    <div className="shell pb-20 pt-7 sm:pt-10">
      <DataNotice source={source} className="mb-6" />

      <header className="reveal flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-3xl">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Fan leaderboard
          </p>
          <h1 className="mt-3 text-balance text-4xl font-semibold leading-[0.97] tracking-[-0.055em] text-foreground sm:text-5xl lg:text-6xl">
            The race for <span className="text-muted-foreground">bragging rights.</span>
          </h1>
          <p className="mt-4 max-w-xl text-pretty text-sm leading-6 text-muted-foreground sm:text-base">
            Every bold call, every close finish. See who is reading the game best this season.
          </p>
        </div>

        {leader ? (
          <dl className="grid w-full max-w-sm grid-cols-2 gap-3 lg:w-auto lg:min-w-[20rem]">
            <div className="rounded-2xl border border-border bg-surface p-4">
              <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-subtle-foreground">
                Top score
              </dt>
              <dd className="mt-2 font-mono text-2xl font-semibold tracking-[-0.05em] text-foreground">
                {formatPoints(leader.points)}
              </dd>
            </div>
            <div className="rounded-2xl border border-border bg-surface p-4">
              <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-subtle-foreground">
                Best accuracy
              </dt>
              <dd className="mt-2 font-mono text-2xl font-semibold tracking-[-0.05em] text-foreground">
                {bestAccuracy}%
              </dd>
            </div>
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
