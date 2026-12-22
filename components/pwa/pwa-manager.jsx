'use client'

import { useEffect, useRef, useState } from 'react'
import { Download, RefreshCw, X } from 'lucide-react'

export default function PwaManager() {
  const [installPrompt, setInstallPrompt] = useState(null)
  const [updateReady, setUpdateReady] = useState(false)
  const [notice, setNotice] = useState('')
  const reloadAfterUpdate = useRef(false)

  useEffect(() => {
    const handleInstallPrompt = (event) => {
      event.preventDefault()
      setInstallPrompt(event)
    }
    const handleInstalled = () => setInstallPrompt(null)
    const handleControllerChange = () => {
      if (reloadAfterUpdate.current) window.location.reload()
    }

    window.addEventListener('beforeinstallprompt', handleInstallPrompt)
    window.addEventListener('appinstalled', handleInstalled)

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange)
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((registration) => {
          const checkWaitingWorker = () => {
            if (registration.waiting && navigator.serviceWorker.controller) {
              setUpdateReady(true)
            }
          }
          checkWaitingWorker()
          registration.addEventListener('updatefound', () => {
            const worker = registration.installing
            worker?.addEventListener('statechange', () => {
              if (worker.state === 'installed' && navigator.serviceWorker.controller) {
                setUpdateReady(true)
              }
            })
          })
          void registration.update().catch((error) => {
            console.warn('PWA update check failed.', error)
          })
        })
        .catch((error) => {
          console.error('Service worker registration failed.', error)
        })
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt)
      window.removeEventListener('appinstalled', handleInstalled)
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange)
      }
    }
  }, [])

  async function installApp() {
    if (!installPrompt) return
    try {
      await installPrompt.prompt()
      const choice = await installPrompt.userChoice
      if (choice?.outcome === 'accepted') setInstallPrompt(null)
    } catch {
      setNotice('The app could not be installed. Please try again from your browser menu.')
    }
  }

  async function applyUpdate() {
    try {
      const registration = await navigator.serviceWorker?.getRegistration()
      const worker = registration?.waiting
      if (!worker) {
        setUpdateReady(false)
        return
      }
      reloadAfterUpdate.current = true
      worker.postMessage({ type: 'SKIP_WAITING' })
    } catch {
      setNotice('The update could not be applied. Please reload the app to try again.')
    }
  }

  if (!installPrompt && !updateReady && !notice) return null

  return (
    <aside
      aria-live="polite"
      className="fixed inset-x-3 bottom-24 z-[80] mx-auto flex max-w-xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-strong bg-surface p-3.5 shadow-2xl sm:inset-x-auto sm:bottom-5 sm:right-5"
    >
      <p className="min-w-0 flex-1 text-sm text-foreground">
        {notice || (updateReady ? 'A new Krikbuzz Live update is ready.' : 'Install Krikbuzz Live for matchday access.')}
      </p>
      {installPrompt ? (
        <button
          type="button"
          onClick={() => void installApp()}
          className="inline-flex items-center gap-2 rounded-full bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"
        >
          <Download size={14} aria-hidden="true" />
          Install
        </button>
      ) : null}
      {updateReady ? (
        <button
          type="button"
          onClick={() => void applyUpdate()}
          className="inline-flex items-center gap-2 rounded-full bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground"
        >
          <RefreshCw size={14} aria-hidden="true" />
          Update
        </button>
      ) : null}
      {notice ? (
        <button
          type="button"
          aria-label="Dismiss install message"
          onClick={() => setNotice('')}
          className="rounded-full p-1.5 text-muted-foreground hover:text-foreground"
        >
          <X size={15} aria-hidden="true" />
        </button>
      ) : null}
    </aside>
  )
}
