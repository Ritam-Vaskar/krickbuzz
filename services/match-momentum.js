export function buildMatchMomentum(balls, scorecard, isSimulated = false) {
  const innings = scorecard.map((card, index) => {
    const inningsId = String(card.inningsId ?? card.id ?? index)
    return {
      id: inningsId,
      inningsId,
      inningsNumber: Number(card.inningsNumber ?? card.innings) || index + 1,
      label: card.label || `${index + 1}${index === 0 ? 'st' : index === 1 ? 'nd' : index === 2 ? 'rd' : 'th'} innings`,
      team: card.team ?? card.battingTeam ?? null,
      isSimulated,
      overs: new Map(),
    }
  })
  const inningsById = new Map(innings.map((entry) => [entry.inningsId, entry]))

  for (const ball of balls) {
    const entry = inningsById.get(String(ball.inningsId))
    const overNumber = Number(ball.overNumber)
    const runs = Number(ball.totalRuns)
    if (
      !entry ||
      ball.totalRuns == null ||
      !Number.isInteger(overNumber) ||
      overNumber < 0 ||
      !Number.isFinite(runs)
    ) {
      continue
    }

    if (!entry.overs.has(overNumber)) {
      entry.overs.set(overNumber, { over: overNumber + 1, runs: 0, wickets: 0, deliveries: 0 })
    }
    const over = entry.overs.get(overNumber)
    over.runs += runs
    over.wickets += ball.isWicket ? 1 : 0
    over.deliveries += 1
  }

  return innings
    .sort((left, right) => left.inningsNumber - right.inningsNumber)
    .map((entry) => ({
      ...entry,
      overs: [...entry.overs.values()].sort((left, right) => left.over - right.over),
    }))
}
