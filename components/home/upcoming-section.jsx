import { CalendarDays } from 'lucide-react'
import UpcomingMatchCard from '@/components/cricket/upcoming-match-card'
import EmptyState from '@/components/ui/empty-state'
import SectionHeading from '@/components/ui/section-heading'

export default function UpcomingSection({ matches = [] }) {
  return (
    <section
      id="upcoming"
      aria-labelledby="upcoming-heading"
      className="reveal scroll-mt-24"
      style={{ animationDelay: '140ms' }}
    >
      <SectionHeading
        id="upcoming-heading"
        eyebrow="Next on the slate"
        title="Coming up"
        count={matches.length}
        description="Fixtures on the horizon, with date, venue and the early read."
      />

      {matches.length === 0 ? (
        <EmptyState
          compact
          icon={CalendarDays}
          eyebrow="Nothing scheduled"
          title="No upcoming fixtures yet"
          description="New fixtures will land here as soon as the league publishes them."
          className="mt-7"
        />
      ) : (
        <div className="mt-7 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {matches.map((match) => (
            <UpcomingMatchCard key={match.id} match={match} />
          ))}
        </div>
      )}
    </section>
  )
}
