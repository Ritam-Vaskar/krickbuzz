import { getStrikeRate } from '@/lib/cricket'
import { formatOvers } from '@/lib/format'
import { cn } from '@/lib/utils'

export default function BattingSummary({ card, className }) {
  if (!card?.batting?.length) return null

  const { extras } = card
  const extrasDetail = [
    `b ${extras?.byes ?? 0}`,
    `lb ${extras?.legByes ?? 0}`,
    `w ${extras?.wides ?? 0}`,
    extras?.noBalls ? `nb ${extras.noBalls}` : null,
  ]
    .filter(Boolean)
    .join(', ')

  return (
    <section
      aria-labelledby="batting-summary-heading"
      className={cn('overflow-hidden rounded-[1.5rem] border border-border bg-surface', className)}
    >
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1 px-5 py-4 sm:px-6">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
            Batting
          </p>
          <h2
            id="batting-summary-heading"
            className="mt-1 text-base font-semibold tracking-[-0.03em] text-foreground"
          >
            {card.team.name}{' '}
            <span className="font-mono text-sm font-medium text-muted-foreground">
              {card.total.runs}/{card.total.wickets} ({formatOvers(card.total.overs)} ov)
            </span>
          </h2>
        </div>
        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
          {card.label}
        </span>
      </header>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] border-collapse text-left">
          <caption className="sr-only">
            {card.team.name} batting card, {card.label}
          </caption>
          <thead>
            <tr className="border-y border-border/70 bg-background/40 font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
              <th scope="col" className="py-2.5 pl-5 pr-3 font-semibold sm:pl-6">
                Batter
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                R
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                B
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                4s
              </th>
              <th scope="col" className="px-3 py-2.5 text-right font-semibold">
                6s
              </th>
              <th scope="col" className="py-2.5 pl-3 pr-5 text-right font-semibold sm:pr-6">
                SR
              </th>
            </tr>
          </thead>
          <tbody>
            {card.batting.map((batter, index) => (
              <tr
                key={`${batter.name}-${index}`}
                className="border-b border-border/50 align-top last:border-0"
              >
                <th scope="row" className="py-3 pl-5 pr-3 font-normal sm:pl-6">
                  <span
                    className={cn(
                      'text-sm',
                      batter.notOut ? 'font-semibold text-foreground' : 'text-foreground/90',
                    )}
                  >
                    {batter.name}
                    {batter.onStrike ? (
                      <>
                        <span aria-hidden="true" className="ml-1 text-primary">
                          *
                        </span>
                        <span className="sr-only">, on strike</span>
                      </>
                    ) : null}
                    {batter.notOut ? <span className="sr-only">, not out</span> : null}
                  </span>
                  <span className="mt-0.5 block text-xs leading-4 text-subtle-foreground">
                    {batter.notOut ? 'not out' : batter.dismissal || 'out'}
                  </span>
                </th>
                <td className="px-3 py-3 text-right font-mono text-sm font-semibold text-foreground">
                  {batter.runs}
                </td>
                <td className="px-3 py-3 text-right font-mono text-xs text-muted-foreground">
                  {batter.balls}
                </td>
                <td className="px-3 py-3 text-right font-mono text-xs text-muted-foreground">
                  {batter.fours ?? 0}
                </td>
                <td className="px-3 py-3 text-right font-mono text-xs text-muted-foreground">
                  {batter.sixes ?? 0}
                </td>
                <td className="py-3 pl-3 pr-5 text-right font-mono text-xs text-muted-foreground sm:pr-6">
                  {getStrikeRate(batter)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-border/70">
              <th scope="row" className="py-3 pl-5 pr-3 text-left text-xs font-normal text-muted-foreground sm:pl-6">
                Extras
              </th>
              <td colSpan={5} className="py-3 pl-3 pr-5 text-right font-mono text-xs text-muted-foreground sm:pr-6">
                {extras?.total ?? 0}{' '}
                <span className="text-subtle-foreground">({extrasDetail})</span>
              </td>
            </tr>
            <tr className="border-t border-border/70">
              <th scope="row" className="py-3 pl-5 pr-3 text-left text-sm font-semibold text-foreground sm:pl-6">
                Total
              </th>
              <td colSpan={5} className="py-3 pl-3 pr-5 text-right font-mono text-sm font-semibold text-foreground sm:pr-6">
                {card.total.runs}/{card.total.wickets}{' '}
                <span className="font-normal text-muted-foreground">
                  in {formatOvers(card.total.overs)} ov
                </span>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {card.didNotBat?.length ? (
        <p className="border-t border-border/60 px-5 py-3 text-xs leading-5 text-muted-foreground sm:px-6">
          <span className="mr-2 font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
            Did not bat
          </span>
          {card.didNotBat.join(', ')}
        </p>
      ) : null}
    </section>
  )
}
