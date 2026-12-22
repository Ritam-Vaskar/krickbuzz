import Image from 'next/image'
import Link from 'next/link'
import { ArrowDown, CalendarDays, Flag, Radio } from 'lucide-react'
import { padRank } from '@/lib/format'

export default function HomeHero({ league, counts }) {
  const sections = [
    { index: '01', label: 'Live now', count: counts.live, href: '#live', icon: Radio },
    { index: '02', label: 'Coming up', count: counts.upcoming, href: '#upcoming', icon: CalendarDays },
    { index: '03', label: 'Final scores', count: counts.completed, href: '#results', icon: Flag },
  ]

  return (
    <section
      aria-labelledby="home-hero-title"
      className="reveal relative isolate overflow-hidden rounded-[2rem] border border-border bg-surface"
    >
      <Image
        src="/images/hero-stadium.webp"
        alt=""
        fill
        priority
        loading="eager"
        fetchPriority="high"
        sizes="(min-width: 1280px) 1216px, 100vw"
        className="object-cover object-[64%_48%] opacity-45"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-linear-to-t from-background via-background/80 to-background/35 sm:bg-linear-to-r sm:from-background sm:via-background/85 sm:to-background/25"
      />

      <div className="relative flex flex-col p-6 sm:p-10 lg:p-12">
        <p className="inline-flex w-fit items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary" />
          {league || 'Premier Night League'}
        </p>

        <div className="flex min-h-[280px] items-center py-9 sm:min-h-[360px] sm:py-14 lg:min-h-[400px]">
          <div className="max-w-3xl">
            <h1
              id="home-hero-title"
              className="text-balance text-[2.9rem] font-semibold leading-[0.93] tracking-[-0.06em] text-foreground sm:text-6xl lg:text-[5.25rem]"
            >
              Every ball.
              <br />
              <span className="text-muted-foreground">In full voice.</span>
            </h1>
            <p className="mt-5 max-w-xl text-pretty text-[15px] leading-7 text-muted-foreground sm:text-base">
              Live scores, chase equations and the stories around the game — pulled into one
              calm, fast matchday view.
            </p>
          </div>
        </div>

        <nav
          aria-label="Matchday sections"
          className="grid overflow-hidden rounded-2xl border border-border/80 bg-background/65 backdrop-blur-xl sm:grid-cols-3"
        >
          {sections.map((section) => {
            const Icon = section.icon

            return (
              <Link
                key={section.href}
                href={section.href}
                className="group flex items-center justify-between gap-3 rounded-xl border-b border-border/80 px-4 py-3 transition-colors duration-200 last:border-b-0 hover:bg-foreground/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60 sm:border-b-0 sm:border-r sm:px-5 sm:py-4 sm:last:border-r-0"
              >
                <span className="flex items-center gap-2.5 sm:gap-3">
                  <span className="hidden font-mono text-[10px] text-subtle-foreground lg:inline">
                    {section.index}
                  </span>
                  <Icon size={15} aria-hidden="true" className="text-primary sm:text-muted-foreground" />
                  <span className="whitespace-nowrap text-xs font-medium text-foreground sm:text-sm">
                    {section.label}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-sm text-foreground">
                    {padRank(section.count || 0)}
                  </span>
                  <ArrowDown
                    size={13}
                    aria-hidden="true"
                    className="hidden text-subtle-foreground transition-colors duration-200 group-hover:text-primary lg:block"
                  />
                </span>
              </Link>
            )
          })}
        </nav>
      </div>
    </section>
  )
}
