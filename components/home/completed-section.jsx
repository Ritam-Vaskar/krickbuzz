import { Flag } from 'lucide-react'
import CompletedMatchCard from '@/components/cricket/completed-match-card'
import EmptyState from '@/components/ui/empty-state'
import SectionHeading from '@/components/ui/section-heading'

export default function CompletedSection({ matches = [] }) {
  return (
    <section
      id="results"
      aria-labelledby="results-heading"
      className="reveal scroll-mt-24"
      style={{ animationDelay: '200ms' }}
    >
      <SectionHeading
        id="results-heading"
        eyebrow="Results"
        title="Final scores"
        count={matches.length}
        description="Every completed match, with the result at a glance."
      />

      {matches.length === 0 ? (
        <EmptyState
          compact
          icon={Flag}
          eyebrow="No results yet"
          title="Completed matches will appear here"
          description="Once the first game is in the books, you will find the final scores here."
          className="mt-7"
        />
      ) : (
        <div className="mt-7 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {matches.map((match) => (
            <CompletedMatchCard key={match.id} match={match} />
          ))}
        </div>
      )}
    </section>
  )
}
