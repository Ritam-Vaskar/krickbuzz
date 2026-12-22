'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { LoaderCircle, ShieldAlert } from 'lucide-react'
import { buttonStyles } from '@/components/ui/button'
import { useAuth } from './auth-provider'

function StatusPanel({ children }) {
  return (
    <div className="shell flex min-h-[50vh] items-center justify-center pb-20 pt-10">
      <div className="flex max-w-md flex-col items-center gap-4 rounded-[1.75rem] border border-border bg-surface p-7 text-center">
        {children}
      </div>
    </div>
  )
}

export default function ProtectedRoute({ children, requiredRole, fallback = null }) {
  const { user, status, isAuthenticated, sessionExpired } = useAuth()
  const router = useRouter()
  const pathname = usePathname()

  useEffect(() => {
    if (status === 'unauthenticated') {
      const next = encodeURIComponent(pathname || '/')
      router.replace(`/login?next=${next}${sessionExpired ? '&reason=session-expired' : ''}`)
    }
  }, [status, router, pathname, sessionExpired])

  if (status === 'loading') {
    return (
      <StatusPanel>
        <LoaderCircle size={22} aria-hidden="true" className="animate-spin text-primary" />
        <p role="status" className="text-sm text-muted-foreground">
          Checking your session…
        </p>
      </StatusPanel>
    )
  }

  if (!isAuthenticated) {
    return (
      <StatusPanel>
        <LoaderCircle size={22} aria-hidden="true" className="animate-spin text-primary" />
        <p role="status" className="text-sm text-muted-foreground">
          Redirecting to sign in…
        </p>
      </StatusPanel>
    )
  }

  if (requiredRole && user?.role !== requiredRole) {
    if (fallback) return fallback

    return (
      <StatusPanel>
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-wicket/30 bg-wicket/10 text-wicket">
          <ShieldAlert size={22} aria-hidden="true" />
        </span>
        <h1 className="text-balance text-2xl font-semibold tracking-[-0.04em] text-foreground">
          You don&apos;t have access to this area.
        </h1>
        <p className="text-pretty text-sm leading-6 text-muted-foreground">
          This section is limited to matchday operators. Your account is signed in as{' '}
          <span className="font-mono text-xs text-foreground">{user?.role}</span>.
        </p>
        <Link href="/" className={buttonStyles({ variant: 'secondary', size: 'sm', className: 'mt-1' })}>
          Back to match centre
        </Link>
      </StatusPanel>
    )
  }

  return children
}
