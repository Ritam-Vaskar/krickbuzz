import { ShieldCheck } from 'lucide-react'

export default function AuthShell({ eyebrow, title, description, children }) {
  return (
    <div className="shell pb-20 pt-6 sm:pt-9">
      <div className="reveal grid overflow-hidden rounded-[2rem] border border-border bg-surface lg:grid-cols-[0.92fr_1.08fr]">
        <aside className="relative hidden min-h-[680px] overflow-hidden lg:block">
          <div aria-hidden="true" className="stadium-backdrop absolute inset-0 opacity-55" />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-linear-to-t from-background via-background/70 to-background/25"
          />

          <div className="relative flex h-full flex-col justify-between p-10 xl:p-12">
            <p className="inline-flex w-fit items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-primary" />
              Live cricket, considered
            </p>

            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                The matchday companion
              </p>
              <p className="mt-4 max-w-md text-balance text-4xl font-semibold leading-[1.04] tracking-[-0.05em] text-foreground xl:text-[2.75rem]">
                The noise of the crowd. The quiet clarity of the score.
              </p>
              <p className="mt-4 max-w-sm text-sm leading-6 text-muted-foreground">
                Krikbuzz Live keeps every ball, chase and turn in one sharp, calm view.
              </p>
            </div>

            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck size={14} aria-hidden="true" className="text-primary" />
                Built for matchdays
              </span>
              <span aria-hidden="true" className="h-3 w-px bg-border-strong" />
              <span>No noise. Just cricket.</span>
            </div>
          </div>
        </aside>

        <section
          aria-labelledby="auth-title"
          className="flex items-center px-5 py-10 sm:px-10 lg:px-14 lg:py-16 xl:px-20"
        >
          <div className="mx-auto w-full max-w-md">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-primary">
              {eyebrow}
            </p>
            <h1
              id="auth-title"
              className="mt-3 text-balance text-3xl font-semibold leading-[1.02] tracking-[-0.05em] text-foreground sm:text-4xl"
            >
              {title}
            </h1>
            <p className="mt-3 text-pretty text-sm leading-6 text-muted-foreground">
              {description}
            </p>

            <div className="mt-8">{children}</div>
          </div>
        </section>
      </div>
    </div>
  )
}
