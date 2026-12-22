import AuthShell from '@/components/auth/auth-shell'
import LoginForm from '@/components/auth/login-form'
import { Suspense } from 'react'

export const metadata = {
  title: 'Sign in',
  description: 'Sign in to your Krikbuzz Live account to follow scores and track your season.',
}

export default function LoginPage() {
  return (
    <AuthShell
      eyebrow="Welcome back"
      title="Sign in to your matchday."
      description="Follow live scores, track your calls and pick up right where you left off."
    >
      <Suspense fallback={null}>
        <LoginForm />
      </Suspense>
    </AuthShell>
  )
}
