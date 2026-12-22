import { Skeleton } from '@/components/ui/skeleton'

export default function MatchCentreLoading() {
  return (
    <div className="shell pb-20 pt-6 sm:pt-9" role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading match centre…</span>

      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-4 w-24 rounded-full" />
        <Skeleton className="h-6 w-44 rounded-full" />
      </div>

      <div className="mt-6 flex flex-col gap-4">
        <Skeleton className="h-3 w-48 rounded-full" />
        <Skeleton className="h-12 w-full max-w-2xl rounded-2xl sm:h-16" />
        <Skeleton className="h-4 w-80 max-w-full rounded-full" />
      </div>

      <div className="mt-7 flex flex-col gap-4 rounded-[1.9rem] border border-border bg-surface p-5 sm:p-8">
        <div className="flex flex-wrap gap-5">
          <Skeleton className="h-14 w-14 rounded-2xl" />
          <Skeleton className="h-16 w-52 rounded-2xl" />
        </div>
        <Skeleton className="h-20 w-64 max-w-full rounded-2xl" />
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-7 w-40 rounded-full" />
          <Skeleton className="h-7 w-24 rounded-full" />
        </div>
        <Skeleton className="h-40 w-full rounded-[1.4rem]" />
      </div>

      <Skeleton className="mt-5 h-64 w-full rounded-[1.5rem]" />

      <Skeleton className="mt-6 h-12 w-full rounded-full" />

      <div className="mt-4 flex flex-col gap-3 rounded-[1.75rem] border border-border bg-surface p-5 sm:p-6">
        <Skeleton className="h-5 w-40 rounded-full" />
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-16 w-full rounded-xl" />
      </div>
    </div>
  )
}
