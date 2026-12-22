import { getEconomy } from '@/lib/cricket'
import { formatOvers } from '@/lib/format'
import { cn } from '@/lib/utils'

export default function BowlingSummary({ card, bowlingTeam, className }) {
  if (!card?.bowling?.length) return null

  return (
    <section
      aria-labelledby="bowling-summary-heading"
      className={cn('overflow-hidden rounded-[1.5rem] border border-border bg-surface', className)}
    >
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-5 py-4 sm:px-6">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Bowling
          </p>
          <h2
            id="bowling-summary-heading"
            className="mt-1 text-base font-semibold tracking-[-0.03em] text-foreground"
          >
            {bowlingTeam ? `${bowlingTeam.name} bowling` : 'Bowling figures'}
          </h2>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
          O-M-R-W
        </span>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] border-collapse text-left">
          <caption className="sr-only">Bowling figures for {card.label}</caption>
          <thead>
            <tr className="border-y border-border/70 bg-background/40 font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
              <th scope="col" className="py-2.5 pl-5 pr-3 font-semibold sm:pl-6">
                Bowler
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                O
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                M
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                R
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                W
              </th>
              <th scope="col" className="py-2.5 pl-3 pr-5 text-right font-semibold sm:pr-6">
                Econ
              </th>
            </tr>
          </thead>
          <tbody>
            {card.bowling.map((bowler, index) => (
              <tr key={`${bowler.name}-${index}`} className="border-b border-border/50 last:border-0">
                <th scope="row" className="py-3 pl-5 pr-3 font-normal sm:pl-6">
                  <span className="text-sm text-foreground">{bowler.name}</span>
                </th>
                <td className="px-3 py-3 text-right font-mono text-xs text-muted-foreground">
                  {formatOvers(bowler.overs)}
                </td>
                <td className="px-3 py-3 text-right font-mono text-xs text-muted-foreground">
                  {bowler.maidens ?? 0}
                </td>
                <td className="px-3 py-3 text-right font-mono text-xs text-muted-foreground">
                  {bowler.runs}
                </td>
                <td className="px-3 py-3 text-right font-mono text-sm font-semibold text-foreground">
                  {bowler.wickets}
                </td>
                <td className="py-3 pl-3 pr-5 text-right font-mono text-xs text-muted-foreground sm:pr-6">
                  {getEconomy(bowler)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
