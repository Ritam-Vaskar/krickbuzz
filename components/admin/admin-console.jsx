import { CalendarDays, FileCheck2, RadioTower, ShieldCheck } from 'lucide-react'
import Badge from '@/components/ui/badge'

const modules = [
  {
    icon: CalendarDays,
    title: 'Fixture desk',
    description: 'Create, schedule and publish fixtures across every round.',
  },
  {
    icon: RadioTower,
    title: 'Live score ingest',
    description: 'Monitor the scorer feed and step in when a delivery needs correcting.',
  },
  {
    icon: FileCheck2,
    title: 'Results and corrections',
    description: 'Review final scorecards and publish audited corrections.',
  },
]

export default function AdminConsole() {
  return (
    <div className="shell pb-20 pt-7 sm:pt-10">
      <header className="reveal max-w-3xl">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          Operations
        </p>
        <h1 className="mt-3 text-balance text-4xl font-semibold leading-[0.98] tracking-[-0.055em] text-foreground sm:text-5xl lg:text-6xl">
          Matchday <span className="text-muted-foreground">control room.</span>
        </h1>
        <p className="mt-4 max-w-xl text-pretty text-sm leading-6 text-muted-foreground sm:text-base">
          The operational home for fixtures, live scores and corrections. This is the frontend
          placeholder — no admin actions are wired yet.
        </p>
      </header>

      <div className="mt-8 grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <section
          aria-labelledby="admin-workspace-heading"
          className="reveal rounded-[1.75rem] border border-border bg-surface p-5 sm:p-7"
          style={{ animationDelay: '80ms' }}
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                Workspace
              </p>
              <h2
                id="admin-workspace-heading"
                className="mt-2 text-2xl font-semibold tracking-[-0.04em] text-foreground"
              >
                Admin modules
              </h2>
            </div>
            <Badge tone="outline">Placeholder</Badge>
          </div>

          <ul className="mt-6 flex flex-col gap-3">
            {modules.map((module) => {
              const Icon = module.icon

              return (
                <li
                  key={module.title}
                  className="flex items-start gap-4 rounded-2xl border border-border/80 bg-background/40 p-4"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-border-strong bg-surface text-muted-foreground">
                    <Icon size={18} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-medium text-foreground">{module.title}</h3>
                      <span className="font-mono text-[9px] font-semibold uppercase tracking-[0.16em] text-subtle-foreground">
                        Planned
                      </span>
                    </div>
                    <p className="mt-1 text-pretty text-xs leading-5 text-muted-foreground">
                      {module.description}
                    </p>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>

        <aside
          className="reveal flex flex-col rounded-[1.75rem] border border-primary/20 bg-primary/[0.05] p-5 sm:p-7"
          style={{ animationDelay: '140ms' }}
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-primary/25 bg-primary/10 text-primary">
            <ShieldCheck size={20} aria-hidden="true" />
          </span>

          <h2 className="mt-5 text-balance text-xl font-semibold tracking-[-0.03em] text-foreground">
            Nothing is published from this screen yet.
          </h2>
          <p className="mt-2.5 text-pretty text-sm leading-6 text-muted-foreground">
            This shell stays read-only until the Express admin endpoints and role checks are in
            place.
          </p>

          <div className="mt-6 rounded-2xl border border-border/80 bg-background/55 p-4">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-subtle-foreground">
              Suggested API surface
            </p>
            <ul className="mt-3 flex flex-col gap-2 font-mono text-[11px] leading-5 text-muted-foreground">
              <li>
                <span className="text-primary">GET</span> /api/admin/overview
              </li>
              <li>
                <span className="text-primary">POST</span> /api/admin/matches
              </li>
              <li>
                <span className="text-primary">PATCH</span> /api/admin/matches/:id
              </li>
            </ul>
          </div>

          <p className="mt-5 text-xs leading-5 text-subtle-foreground">
            Set <code className="font-mono text-[11px] text-muted-foreground">NEXT_PUBLIC_API_URL</code>{' '}
            when the admin service is ready.
          </p>
        </aside>
      </div>
    </div>
  )
}
