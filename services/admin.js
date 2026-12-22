import { apiRequest } from './http'

export async function controlMatchSimulator(matchId, action) {
  if (!matchId || !['start', 'stop', 'reset'].includes(action)) {
    throw new Error('Select a match and a valid simulator action.')
  }
  return apiRequest(`/matches/${encodeURIComponent(matchId)}/simulate`, {
    method: 'POST',
    body: { action },
  })
}
