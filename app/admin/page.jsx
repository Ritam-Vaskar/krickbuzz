import AdminConsole from '@/components/admin/admin-console'
import ProtectedRoute from '@/components/auth/protected-route'

export const metadata = {
  title: 'Admin console',
  description: 'The Krikbuzz Live operations placeholder for fixtures, scoring and corrections.',
}

export default function AdminPage() {
  return (
    <ProtectedRoute requiredRole="ADMIN">
      <AdminConsole />
    </ProtectedRoute>
  )
}
