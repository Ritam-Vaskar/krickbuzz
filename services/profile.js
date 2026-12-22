import { isDevelopmentMockEnabled } from '@/lib/config'
import { DATA_SOURCES } from '@/lib/constants'
import { devProfile } from '@/lib/dev/mock-data'
import { apiRequest } from './http'
import { readEntity } from './normalize'

/**
 * Express API contract
 * ----------------------------------------------------------------------------
 * GET /users/me   (expects the Express session cookie)
 *   -> { data: Profile }   (or { user: Profile })
 */

const ENDPOINT = '/users/me'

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
