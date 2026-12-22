import { Skeleton } from '@/components/ui/skeleton'

function SectionSkeleton({ cards = 3 }) {
  return (
    <div>
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-3 w-28 rounded-full" />
          <Skeleton className="h-8 w-52 rounded-xl" />
        </div>
        <Skeleton className="h-4 w-10 rounded-full" />
      </div>
      <div className="mt-7 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: cards }).map((_, index) => (
          <Skeleton key={index} className="h-64 w-full rounded-[1.6rem]" />
        ))}
      </div>
    </div>
  )
}

export default function Loading() {
  return (
    <div className="shell pb-20 pt-6 sm:pt-9" role="status" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading matchday…</span>
      <Skeleton className="h-16 w-full rounded-2xl" />
      <Skeleton className="mt-6 h-[520px] w-full rounded-[2rem] sm:h-[580px]" />

      <div className="mt-14 flex flex-col gap-16 md:gap-20">
        <div>
          <div className="flex items-end justify-between gap-4">
            <div className="flex flex-col gap-3">
              <Skeleton className="h-3 w-28 rounded-full" />
              <Skeleton className="h-8 w-44 rounded-xl" />
            </div>
            <Skeleton className="h-4 w-10 rounded-full" />
          </div>
          <Skeleton className="mt-7 h-[460px] w-full rounded-[1.9rem]" />
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <Skeleton className="h-72 w-full rounded-[1.6rem]" />
            <Skeleton className="h-72 w-full rounded-[1.6rem]" />
          </div>
        </div>

        <SectionSkeleton />
        <SectionSkeleton />
        <Skeleton className="h-96 w-full rounded-[1.75rem]" />
      </div>
    </div>
  )
}
