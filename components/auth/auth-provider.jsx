'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { isDevelopmentMockEnabled } from '@/lib/config'
import * as authService from '@/services/auth'
import { subscribeAuthSession } from '@/services/auth-session'

const AuthContext = createContext(null)

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider.')
  }
  return context
}

export default function AuthProvider({ children }) {
  const router = useRouter()
  const previewMode = isDevelopmentMockEnabled()
  const [user, setUser] = useState(null)
  const [status, setStatus] = useState(previewMode ? 'unauthenticated' : 'loading')
  const [sessionExpired, setSessionExpired] = useState(false)

  useEffect(() => {
    return subscribeAuthSession((event) => {
      if (event.type === 'authenticated') {
        setUser(event.user)
        setStatus('authenticated')
        setSessionExpired(false)
      } else if (event.type === 'unauthenticated') {
        setUser(null)
        setStatus('unauthenticated')
        setSessionExpired(event.reason === 'expired')
        if (event.reason === 'expired' && typeof window !== 'undefined') {
          const next = `${window.location.pathname}${window.location.search}`
          router.replace(`/login?reason=session-expired&next=${encodeURIComponent(next)}`)
        }
      }
    })
  }, [router])

  useEffect(() => {
    if (previewMode) return undefined

    let cancelled = false
    authService
      .restoreSession()
      .then((restoredUser) => {
        if (cancelled) return
        setUser(restoredUser)
        setStatus('authenticated')
        setSessionExpired(false)
      })
      .catch(() => {
        if (cancelled) return
        setUser(null)
        setStatus('unauthenticated')
      })

    return () => {
      cancelled = true
    }
  }, [previewMode])

  const login = useCallback(async (credentials) => {
    const nextUser = await authService.login(credentials)
    setUser(nextUser)
    setStatus('authenticated')
    setSessionExpired(false)
    return nextUser
  }, [])

  const signup = useCallback(async (details) => {
    const nextUser = await authService.signup(details)
    setUser(nextUser)
    setStatus('authenticated')
    setSessionExpired(false)
    return nextUser
  }, [])

  const logout = useCallback(async () => {
    try {
      await authService.logout()
    } finally {
      setUser(null)
      setStatus('unauthenticated')
    }
  }, [])

  const logoutAll = useCallback(async () => {
    try {
      await authService.logoutAll()
    } finally {
      setUser(null)
      setStatus('unauthenticated')
    }
  }, [])

  const refreshUser = useCallback(async () => {
    const nextUser = await authService.fetchCurrentUser()
    if (nextUser) {
      setUser(nextUser)
      setStatus('authenticated')
    }
    return nextUser
  }, [])

  const value = useMemo(
    () => ({
      user,
      status,
      sessionExpired,
      isAuthenticated: status === 'authenticated' && Boolean(user),
      isAdmin: user?.role === 'ADMIN',
      previewMode,
      login,
      signup,
      logout,
      logoutAll,
      refreshUser,
    }),
    [user, status, sessionExpired, previewMode, login, signup, logout, logoutAll, refreshUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
