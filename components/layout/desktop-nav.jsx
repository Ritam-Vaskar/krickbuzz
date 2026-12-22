'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-provider'

const links = [
  {
    href: '/',
    label: 'Scores',
    isActive: (pathname) => pathname === '/' || pathname.startsWith('/match'),
  },
  {
    href: '/leaderboard',
    label: 'Leaderboard',
    isActive: (pathname) => pathname.startsWith('/leaderboard'),
  },
  {
    href: '/admin',
    label: 'Admin',
    isActive: (pathname) => pathname.startsWith('/admin'),
  },
]

export default function DesktopNav() {
  const pathname = usePathname()
  const { isAdmin } = useAuth()
  const visibleLinks = isAdmin ? links : links.filter((link) => link.href !== '/admin')

  return (
    <nav aria-label="Primary" className="hidden items-center gap-1 md:flex">
      {visibleLinks.map((link) => {
        const active = link.isActive(pathname)

        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-sm transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
              active
                ? 'bg-foreground/[0.06] text-foreground'
                : 'text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground',
            )}
          >
            {link.label}
            {active ? (
              <span aria-hidden="true" className="h-1 w-1 rounded-full bg-primary" />
            ) : null}
          </Link>
        )
      })}
    </nav>
  )
}
