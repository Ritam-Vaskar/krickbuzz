import CompletedSection from '@/components/home/completed-section'
import HomeHero from '@/components/home/home-hero'
import LiveSection from '@/components/home/live-section'
import StandingsPreview from '@/components/home/standings-preview'
import UpcomingSection from '@/components/home/upcoming-section'
import DataNotice from '@/components/shared/data-notice'
import { DATA_SOURCES } from '@/lib/constants'
import { getLeaderboard } from '@/services/leaderboard'
import { getHomeMatches } from '@/services/matches'

export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const matchData = await getHomeMatches()
  const featuredMatch = matchData.live[0] || matchData.upcoming[0] || matchData.completed[0]
  const leaderboardData = await getLeaderboard({ matchId: featuredMatch?.id, limit: 5 })

  const source =
    matchData.source === DATA_SOURCES.mock || leaderboardData.source === DATA_SOURCES.mock
      ? DATA_SOURCES.mock
      : DATA_SOURCES.api

  return (
    <div className="shell pb-20 pt-6 sm:pt-9">
      <DataNotice source={source} className="mb-6" />

      <HomeHero
        league={featuredMatch?.league}
        counts={
          matchData.counts || {
            live: matchData.live.length,
            upcoming: matchData.upcoming.length,
            completed: matchData.completed.length,
          }
        }
      />

      <div className="mt-14 flex flex-col gap-16 sm:mt-16 md:gap-20">
        <LiveSection matches={matchData.live} />
        <UpcomingSection matches={matchData.upcoming} />
        <CompletedSection matches={matchData.completed} />
        <StandingsPreview entries={leaderboardData.items} />
      </div>
    </div>
  )
}
