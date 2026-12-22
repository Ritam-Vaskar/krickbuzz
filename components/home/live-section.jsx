import { Radio } from 'lucide-react'
import FeaturedLiveCard from '@/components/cricket/featured-live-card'
import LiveMatchCard from '@/components/cricket/live-match-card'
import EmptyState from '@/components/ui/empty-state'
import SectionHeading from '@/components/ui/section-heading'

export default function LiveSection({ matches = [] }) {
  const [featured, ...rest] = matches

  return (
    <section
      id="live"
      aria-labelledby="live-heading"
      className="reveal scroll-mt-24"
      style={{ animationDelay: '80ms' }}
    >
      <SectionHeading
        id="live-heading"
        eyebrow="On the field"
        title="Live now"
        count={matches.length}
        tone="live"
        description="Chase equations, at-the-crease context and the ball-by-ball pulse."
      />

      {matches.length === 0 ? (
        <EmptyState
          compact
          icon={Radio}
          eyebrow="Quiet out there"
          title="No matches in progress"
          description="When the next game gets underway, live scores will appear here."
          className="mt-7"
        />
      ) : (
        <div className="mt-7 flex flex-col gap-5">
          <FeaturedLiveCard match={featured} />

          {rest.length > 0 ? (
            <div className="grid gap-5 lg:grid-cols-2">
              {rest.map((match) => (
                <LiveMatchCard key={match.id} match={match} />
              ))}
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}
