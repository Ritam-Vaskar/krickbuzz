'use client'

import { useEffect } from 'react'
import ErrorState from '@/components/ui/error-state'

export default function MatchCentreError({ error, reset }) {
  useEffect(() => {
    console.error('[Krikbuzz] Match centre error:', error)
  }, [error])

  const detail = process.env.NODE_ENV === 'development' ? error?.message : undefined

  return (
    <div className="shell flex min-h-[65vh] items-center justify-center py-16">
      <ErrorState
        title="This match centre lost the feed"
        description="We couldn't load the score snapshot for this match. Check your connection and try again."
        detail={detail}
        onRetry={reset}
        className="w-full max-w-2xl"
      />
    </div>
  )
}
