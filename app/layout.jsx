import { Analytics } from '@vercel/analytics/next'
import { Geist, Geist_Mono } from 'next/font/google'
import './globals.css'
import AuthProvider from '@/components/auth/auth-provider'
import SiteHeader from '@/components/layout/site-header'
import SiteFooter from '@/components/layout/site-footer'
import MobileNav from '@/components/layout/mobile-nav'
import PwaManager from '@/components/pwa/pwa-manager'

const geistSans = Geist({
  subsets: ['latin'],
  variable: '--font-geist-sans',
  display: 'swap',
})

const geistMono = Geist_Mono({
  subsets: ['latin'],
  variable: '--font-geist-mono',
  display: 'swap',
})

export const metadata = {
  title: {
    default: 'Krikbuzz Live — Cricket, in full voice',
    template: '%s · Krikbuzz Live',
  },
  description:
    'Live cricket scores, chase equations, match centres and fan leaderboards — sharp, fast and built for matchdays.',
  applicationName: 'Krikbuzz Live',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'Krikbuzz Live',
    statusBarStyle: 'black-translucent',
  },
  icons: {
    icon: '/icon.svg',
    apple: '/icons/icon-192.png',
  },
  keywords: ['cricket scores', 'live cricket', 'cricket leaderboard', 'match centre'],
  openGraph: {
    title: 'Krikbuzz Live',
    description:
      'Live scores, chase equations and the stories around the game — pulled into one calm, fast matchday view.',
    siteName: 'Krikbuzz Live',
    type: 'website',
  },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#070c11',
  colorScheme: 'dark',
}

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} bg-background`}>
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        <AuthProvider>
          <PwaManager />
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
          >
            Skip to content
          </a>
          <div className="flex min-h-dvh flex-col">
            <SiteHeader />
            <main id="main" className="flex-1">
              {children}
            </main>
            <SiteFooter />
          </div>
          <MobileNav />
          {process.env.NODE_ENV === 'production' && <Analytics />}
        </AuthProvider>
      </body>
    </html>
  )
}
