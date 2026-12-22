import AccountDashboard from '@/components/profile/account-dashboard'
import ProtectedRoute from '@/components/auth/protected-route'
import ProfileView from '@/components/profile/profile-view'
import { isDevelopmentMockEnabled } from '@/lib/config'
import { DATA_SOURCES } from '@/lib/constants'
import { devProfile } from '@/lib/dev/mock-data'

export const metadata = {
  title: 'Profile',
  description: 'Your Krikbuzz Live account, active sessions and security settings.',
}

export default function ProfilePage() {
  if (isDevelopmentMockEnabled()) {
    return <ProfileView profile={devProfile} source={DATA_SOURCES.mock} />
  }

  return (
    <ProtectedRoute>
      <AccountDashboard />
    </ProtectedRoute>
  )
}
