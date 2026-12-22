import { isDevelopmentMockEnabled } from '@/lib/config'
import { DATA_SOURCES } from '@/lib/constants'
import { devProfile } from '@/lib/dev/mock-data'
import { apiRequest } from './http'
import { readEntity } from './normalize'

/**
 * Express API contract
 * ----------------------------------------------------------------------------
 * GET /auth/me    (uses the in-memory access token)
 *   -> { data: Profile }   (or { user: Profile })
 */

const ENDPOINT = '/auth/me'

export async function getProfile({ cookie } = {}) {
  if (isDevelopmentMockEnabled()) {
    return { profile: devProfile, source: DATA_SOURCES.mock }
  }

  const payload = await apiRequest(ENDPOINT, { cookie })

  return {
    profile: readEntity(payload, 'profile', ['user', 'profile']),
    source: DATA_SOURCES.api,
  }
}
