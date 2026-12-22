const CACHE_NAME = 'krikbuzz-public-match-snapshots-v1'
const MATCH_PREFIX = '/__krikbuzz_offline/matches/'

function text(tag, value, className) {
  const element = document.createElement(tag)
  element.textContent = value
  if (className) element.className = className
  return element
}

async function showSavedMatches() {
  const container = document.getElementById('cached-matches')
  if (!('caches' in window)) {
    container.replaceChildren(text('p', 'Offline storage is not available in this browser.'))
    return
  }

  const cache = await caches.open(CACHE_NAME)
  const requests = (await cache.keys()).filter((request) => new URL(request.url).pathname.startsWith(MATCH_PREFIX))
  const records = await Promise.all(
    requests.map(async (request) => {
      const response = await cache.match(request)
      if (!response) return null
      try {
        return await response.json()
      } catch {
        return null
      }
    }),
  )
  const matches = records.filter((record) => record?.snapshot?.match).sort(
    (left, right) => new Date(right.savedAt).getTime() - new Date(left.savedAt).getTime(),
  )

  if (matches.length === 0) {
    container.replaceChildren(text('p', 'No match scorecards have been saved on this device yet.'))
    return
  }

  container.replaceChildren(
    ...matches.map((record) => {
      const snapshot = record.snapshot
      const card = document.createElement('article')
      card.className = 'card'
      const home = snapshot.match.homeTeam?.name || 'Home'
      const away = snapshot.match.awayTeam?.name || 'Away'
      card.append(text('h3', `${home} vs ${away}`))
      card.append(text('p', 'LAST CONFIRMED SCORE · OFFLINE ONLY', 'meta'))
      const scorecard = document.createElement('div')
      for (const innings of snapshot.scorecard || []) {
        const team = innings.team?.shortName || innings.team?.name || innings.label || 'Team'
        const runs = Number(innings.runs ?? innings.total)
        const wickets = Number(innings.wickets)
        const overs = innings.overs ?? '—'
        scorecard.append(
          text(
            'p',
            `${team}: ${Number.isFinite(runs) ? runs : '—'}/${Number.isFinite(wickets) ? wickets : '—'} (${overs} ov)`,
            'score',
          ),
        )
      }
      card.append(scorecard)
      const syncedAt = new Date(record.savedAt)
      card.append(
        text(
          'p',
          `Saved ${Number.isNaN(syncedAt.getTime()) ? 'at an unknown time' : syncedAt.toLocaleString()}`,
          'meta',
        ),
      )
      const recentBalls = snapshot.commentary?.slice(-6) || []
      if (recentBalls.length) {
        card.append(text('p', `Recent balls: ${recentBalls.map((ball) => ball.label || ball.runs).join(' · ')}`, 'meta'))
      }
      return card
    }),
  )
}

showSavedMatches().catch(() => {
  document.getElementById('cached-matches')?.replaceChildren(
    text('p', 'Saved match data could not be read on this device.'),
  )
})
