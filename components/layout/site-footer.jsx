import Link from 'next/link'
import KrikbuzzLogo from '@/components/brand/krikbuzz-logo'

const footerLinks = [
  { href: '/#live', label: 'Live scores' },
  { href: '/leaderboard', label: 'Leaderboard' },
  { href: '/admin', label: 'Admin' },
]

export default function SiteFooter() {
  return (
    <footer className="mt-auto border-t border-border/80 bg-background pb-24 pt-8 md:pb-8">
      <div className="shell flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-5">
          <KrikbuzzLogo compact />
          <p className="max-w-sm text-xs leading-5 text-muted-foreground">
            Cricket, in full voice. Scores, context and community in one matchday view.
          </p>
        </div>

        <nav
          aria-label="Footer"
          className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground"
        >
          {footerLinks.map((link) => (
            <Link key={link.href} href={link.href} className="transition-colors hover:text-foreground">
              {link.label}
            </Link>
          ))}
          <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-subtle-foreground">
            © 2026 Krikbuzz Live
          </span>
        </nav>
      </div>
    </footer>
  )
}
