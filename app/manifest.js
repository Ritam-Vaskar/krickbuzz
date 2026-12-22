export default function manifest() {
  return {
    id: '/',
    name: 'Krikbuzz Live',
    short_name: 'Krikbuzz',
    description: 'Live cricket scores, match centres and matchday updates.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#070c11',
    theme_color: '#070c11',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  }
}
