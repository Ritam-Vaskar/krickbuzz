import Link from 'next/link'
import { Compass } from 'lucide-react'
import { buttonStyles } from '@/components/ui/button'
import EmptyState from '@/components/ui/empty-state'

export const metadata = {
  title: 'Page not found',
}

export default function NotFound() {
  return (
    <div className="shell flex min-h-[65vh] items-center justify-center py-16">
      <EmptyState
        icon={Compass}
        eyebrow="404 · Out of bounds"
        title="That page has left the field."
        description="The page you were looking for does not exist, or the fixture has moved."
        action={
          <Link href="/" className={buttonStyles()}>
            Back to matchday
          </Link>
        }
        className="w-full max-w-2xl"
      />
    </div>
  )
}
