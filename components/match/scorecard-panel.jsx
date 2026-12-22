'use client'

import { useState } from 'react'
import { ClipboardList } from 'lucide-react'
import EmptyState from '@/components/ui/empty-state'
import BattingSummary from './batting-summary'
import BowlingSummary from './bowling-summary'
import InningsTabs from './innings-tabs'

export default function ScorecardPanel({ scorecard = [], matchStatus = 'upcoming', match }) {
  const cards = scorecard || []
  const [selected, setSelected] = useState(() => Math.max(0, cards.length - 1))

  if (!cards.length) {
    return (
      <EmptyState
        compact
        icon={ClipboardList}
        eyebrow={matchStatus === 'upcoming' ? 'At the toss' : 'Scorecard'}
        title="The scorecard isn't posted yet"
        description="Batting and bowling cards appear here once team sheets are confirmed and the innings gets underway."
      />
    )
  }

  const activeIndex = Math.min(Math.max(selected, 0), cards.length - 1)
  const activeCard = cards[activeIndex]
  const opponent =
    activeCard?.team?.id && match
      ? activeCard.team.id === match.homeTeam.id
        ? match.awayTeam
        : match.homeTeam
      : null

  return (
    <div className="flex flex-col gap-4">
      <InningsTabs innings={cards} value={activeIndex} onChange={setSelected} />
      <BattingSummary card={activeCard} />
      <BowlingSummary card={activeCard} bowlingTeam={opponent} />
    </div>
  )
}
