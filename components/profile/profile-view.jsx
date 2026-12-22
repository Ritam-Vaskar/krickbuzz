import { CheckCircle2, Target, XCircle } from 'lucide-react'
import TeamMark from '@/components/cricket/team-mark'
import DataNotice from '@/components/shared/data-notice'
import EmptyState from '@/components/ui/empty-state'
import InitialsAvatar from '@/components/ui/initials-avatar'
import { formatMonthYear, formatPoints, padRank } from '@/lib/format'
import { cn } from '@/lib/utils'

function StatTile({ label, value, suffix }) {
  return (
    <div className="rounded-2xl border border-border/80 bg-background/45 p-4">
      <dt className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-subtle-foreground">
        {label}
      </dt>
      <dd className="mt-2 font-mono text-2xl font-semibold leading-none tracking-[-0.05em] text-foreground">
        {value}
        {suffix ? (
          <span className="ml-1 font-sans text-xs font-normal text-muted-foreground">
            {suffix}
          </span>
        ) : null}
      </dd>
    </div>
  )
}

export default function ProfileView({ profile, source }) {
  const recentPicks = profile.recentPicks || []
  const accuracy = Number(profile.accuracy) || 0

  return (
    <div className="shell pb-20 pt-7 sm:pt-10">
      <DataNotice source={source} className="mb-6" />

      <header className="reveal max-w-3xl">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
          Fan profile
        </p>
        <h1 className="mt-3 text-balance text-4xl font-semibold leading-[0.98] tracking-[-0.055em] text-foreground sm:text-5xl lg:text-6xl">
          Your matchday, <span className="text-muted-foreground">at a glance.</span>
        </h1>
        <p className="mt-4 max-w-xl text-pretty text-sm leading-6 text-muted-foreground sm:text-base">
          Your season rank, recent calls and the numbers behind your run.
        </p>
      </header>

      <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
        <section
          aria-labelledby="profile-card-heading"
          className="reveal min-w-0 rounded-[1.75rem] border border-border bg-surface p-5 sm:p-7"
          style={{ animationDelay: '80ms' }}
        >
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <InitialsAvatar
              initials={profile.initials}
              tone={profile.favouriteTeam?.tone}
              size="xl"
            />

            <div className="min-w-0">
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
                {profile.season || 'Current season'}
              </p>
              <h2
                id="profile-card-heading"
                className="mt-2 truncate text-2xl font-semibold tracking-[-0.04em] text-foreground sm:text-3xl"
              >
                {profile.name}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">{profile.handle}</p>

              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-2">
                  <TeamMark team={profile.favouriteTeam} size="xs" />
                  {profile.favouriteTeam?.name}
                </span>
                <span aria-hidden="true" className="hidden h-3 w-px bg-border-strong sm:block" />
                <span>Member since {formatMonthYear(profile.memberSince)}</span>
              </div>
            </div>
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-3 border-t border-border/80 pt-6">
            <StatTile label="Season rank" value={`#${padRank(profile.rank)}`} />
            <StatTile label="Points" value={formatPoints(profile.points)} />
            <StatTile
              label="Correct picks"
              value={profile.correctPicks}
              suffix={`/ ${profile.totalPicks}`}
            />
            <StatTile label="Current streak" value={profile.streak} suffix="picks" />
          </dl>

          <div className="mt-6 border-t border-border/80 pt-5">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-muted-foreground">Season accuracy</span>
              <span className="font-mono font-medium text-foreground">{accuracy}%</span>
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-foreground/10">
              <div
                className="h-full rounded-full bg-primary"
                style={{ width: `${Math.min(Math.max(accuracy, 0), 100)}%` }}
              />
            </div>
          </div>
        </section>

        <section
          aria-labelledby="recent-picks-heading"
          className="reveal min-w-0 rounded-[1.75rem] border border-border bg-surface p-5 sm:p-7"
          style={{ animationDelay: '140ms' }}
        >
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                Recent picks
              </p>
              <h2
                id="recent-picks-heading"
                className="mt-2 text-2xl font-semibold tracking-[-0.04em] text-foreground"
              >
                Last three calls
              </h2>
            </div>
            <span className="hidden font-mono text-[10px] uppercase tracking-[0.16em] text-subtle-foreground sm:block">
              {profile.season}
            </span>
          </div>

          {recentPicks.length === 0 ? (
            <EmptyState
              compact
              icon={Target}
              eyebrow="No picks yet"
              title="Your calls will show up here"
              description="Once you start predicting match results, your recent picks and points will appear here."
              className="mt-6 border-0 bg-background/40 py-8"
            />
          ) : (
            <ul className="mt-6 divide-y divide-border/70 border-t border-border/70">
              {recentPicks.map((pick) => {
                const won = pick.result === 'won'

                return (
                  <li key={pick.id} className="flex items-center gap-3.5 py-4">
                    <TeamMark team={pick.pickedTeam} size="md" />

                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-foreground">{pick.fixture}</p>
                      <p className="mt-1 text-pretty text-xs leading-5 text-muted-foreground">
                        Picked {pick.pickedTeam?.shortName} · {pick.resultText}
                      </p>
                    </div>

                    <div className="shrink-0 text-right">
                      <p
                        className={cn(
                          'font-mono text-sm font-semibold',
                          won ? 'text-primary' : 'text-wicket',
                        )}
                      >
                        {won ? `+${pick.points}` : '0'}{' '}
                        <span className="font-sans text-[10px] font-normal text-muted-foreground">
                          pts
                        </span>
                      </p>
                      <p className="mt-1 inline-flex items-center justify-end gap-1 text-[11px] text-muted-foreground">
                        {won ? (
                          <CheckCircle2
                            size={12}
                            aria-hidden="true"
                            className="text-primary"
                          />
                        ) : (
                          <XCircle size={12} aria-hidden="true" className="text-wicket" />
                        )}
                        {won ? 'Correct' : 'Missed'}
                      </p>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
