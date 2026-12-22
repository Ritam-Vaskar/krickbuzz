'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { LogIn, UserRound } from 'lucide-react'
import { buttonStyles } from '@/components/ui/button'
import { useAuth } from '@/components/auth/auth-provider'

export default function AccountAction() {
  const pathname = usePathname()
  const { isAuthenticated } = useAuth()

  if (pathname === '/login' || pathname === '/signup') {
    return null
  }

  const label = isAuthenticated ? 'Profile' : 'Sign in'
  const href = isAuthenticated ? '/profile' : '/login'
  const Icon = isAuthenticated ? UserRound : LogIn

  return (
    <>
      <div className="hidden sm:block">
        <Link href={href} className={buttonStyles({ variant: 'secondary', size: 'sm' })}>
          {label}
          <Icon size={14} aria-hidden="true" />
        </Link>
      </div>
      <div className="sm:hidden">
        <Link
          href={href}
          aria-label={label}
          className={buttonStyles({ variant: 'secondary', size: 'iconSm' })}
        >
          <Icon size={16} aria-hidden="true" />
        </Link>
      </div>
    </>
  )
}
