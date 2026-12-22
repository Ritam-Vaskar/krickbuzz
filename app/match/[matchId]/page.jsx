import { notFound } from 'next/navigation'
import MatchCentreView from '@/components/match/match-centre-view'
import { ApiError } from '@/services/api-error'
import { getMatchCentre } from '@/services/match-centre'
import { getMatchById } from '@/services/matches'

export const dynamic = 'force-dynamic'

export async function generateMetadata({ params }) {
  const { matchId } = await params

  try {
    const { match } = await getMatchById(matchId)

    return {
      title: `${match.homeTeam.shortName} vs ${match.awayTeam.shortName}`,
      description: `${match.league} ${match.stage} at ${match.venue}. Live score, ball-by-ball commentary and fan chat on Krikbuzz Live.`,
    }
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return {
        title: 'Match not found',
        description: 'This fixture could not be found on Krikbuzz Live.',
      }
    }

    return {
      title: 'Match centre',
      description: 'Live scores, chase equations and match context on Krikbuzz Live.',
    }
  }
}

export default async function MatchCentrePage({ params }) {
  const { matchId } = await params

  let data

  try {
    data = await getMatchCentre(matchId)
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      notFound()
    }

    throw error
  }

  return (
    <MatchCentreView
      key={data.snapshot.match.id}
      initialSnapshot={data.snapshot}
      source={data.source}
    />
  )
}
