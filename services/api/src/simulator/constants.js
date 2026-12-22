export const SIMULATOR_MATCH_ID = 'demo'

export const SIMULATOR_DEFAULT_INTERVAL_MS = 2000
export const SIMULATOR_MAX_INTERVAL_MS = 3000
export const SIMULATOR_DEFAULT_LOCK_TTL_MS = 10000
export const SIMULATOR_MIN_LOCK_TTL_MS = 1000
export const SIMULATOR_MAX_LOCK_TTL_MS = 60000

export const SIMULATOR_SOURCE = 'SIMULATOR'

export const DEMO_TEAMS = Object.freeze({
  home: Object.freeze({
    id: 'team_sim_demo_home',
    code: 'KBS',
    name: 'Krikbuzz Strikers',
    shortName: 'Strikers',
    homeVenue: 'Krikbuzz Arena',
  }),
  away: Object.freeze({
    id: 'team_sim_demo_away',
    code: 'KBB',
    name: 'Krikbuzz Blasters',
    shortName: 'Blasters',
    homeVenue: 'Krikbuzz Arena',
  }),
})

export function simulatorLockKey(matchId) {
  return `krikbuzz:simulator:${matchId}:lock`
}

export function simulatorControlKey(matchId) {
  return `krikbuzz:simulator:${matchId}:control`
}
