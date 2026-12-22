import KrikbuzzLogo from '@/components/brand/krikbuzz-logo'
import AccountAction from './account-action'
import DesktopNav from './desktop-nav'

export default function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-border/80 bg-background/85 backdrop-blur-xl">
      <div className="shell flex h-16 items-center justify-between gap-4">
        <KrikbuzzLogo />
        <DesktopNav />

        <div className="flex items-center gap-2">
          <AccountAction />
        </div>
      </div>
    </header>
  )
}
