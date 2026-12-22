'use client'

import { useEffect } from 'react'
import ErrorState from '@/components/ui/error-state'

export default function Error({ error, reset }) {
  useEffect(() => {
    console.error('[Krikbuzz] Route error:', error)
  }, [error])

  const detail = process.env.NODE_ENV === 'development' ? error?.message : undefined

  return (
    <div className="shell flex min-h-[65vh] items-center justify-center py-16">
      <ErrorState
        title="We lost the feed"
        description="The score feed could not be reached. Check your connection and try again."
        detail={detail}
        onRetry={reset}
        className="w-full max-w-2xl"
      />
    </div>
  )
}
