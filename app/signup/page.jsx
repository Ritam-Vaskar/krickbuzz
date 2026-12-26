import { Suspense } from 'react'
import AuthShell from '@/components/auth/auth-shell'
import SignupForm from '@/components/auth/signup-form'

export const metadata = {
  title: 'Create account',
  description: 'Create a Krikbuzz Live account for live scores, fan predictions and your season profile.',
}

export default function SignupPage() {
  return (
    <AuthShell
      eyebrow="Join Krikbuzz"
      title="Make every matchday yours."
      description="One account for live scores, fan predictions and your season profile."
    >
      <Suspense fallback={null}>
        <SignupForm />
      </Suspense>
    </AuthShell>
  )
}
