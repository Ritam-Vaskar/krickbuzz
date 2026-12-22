'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, Radio, ShieldCheck, Trophy, UserRound } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-provider'

const items = [
  {
    href: '/',
    label: 'Home',
    icon: Home,
    isActive: (pathname) => pathname === '/',
  },
  {
    href: '/#live',
    label: 'Live',
    icon: Radio,
    isActive: (pathname) => pathname.startsWith('/match'),
  },
  {
    href: '/leaderboard',
    label: 'Table',
    icon: Trophy,
    isActive: (pathname) => pathname.startsWith('/leaderboard'),
  },
  {
    href: '/profile',
    label: 'Profile',
    icon: UserRound,
    isActive: (pathname) => pathname.startsWith('/profile'),
  },
]

export default function MobileNav() {
  const pathname = usePathname()
  const { isAdmin } = useAuth()
  const visibleItems = isAdmin
    ? [...items.slice(0, -1), { href: '/admin', label: 'Admin', icon: ShieldCheck, isActive: (path) => path.startsWith('/admin') }]
    : items

  return (
    <nav
      aria-label="Mobile primary"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-border/90 bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <div className="grid grid-cols-4 px-3">
        {visibleItems.map((item) => {
          const active = item.isActive(pathname)
          const Icon = item.icon

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className="group flex flex-col items-center gap-1 rounded-xl pb-2 pt-2.5 outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
            >
              <span
                className={cn(
                  'flex h-8 w-12 items-center justify-center rounded-full transition-colors duration-200',
                  active
                    ? 'bg-primary/12 text-primary'
                    : 'text-muted-foreground group-hover:text-foreground',
                )}
              >
                <Icon
                  size={19}
                  strokeWidth={active ? 2.3 : 1.8}
                  aria-hidden="true"
                />
              </span>
              <span
                className={cn(
                  'text-[10px] font-medium tracking-[0.03em] transition-colors duration-200',
                  active ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {item.label}
              </span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
