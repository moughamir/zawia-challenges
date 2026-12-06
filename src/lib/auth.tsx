import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'

import { fetchMe, logout as apiLogout } from './api'
import type { SessionUser } from './api'
import { navigate, useLocation } from './router'

/*
  The signed-in account, loaded from the httpOnly session cookie. Pages that
  need a workspace render inside <RequireAuth>, which sends signed-out visitors
  to /login and remembers where they were going.
*/

type AuthState = {
  user: SessionUser | null
  loading: boolean
  refresh: () => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const { user: next } = await fetchMe()
      setUser(next)
    } catch {
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const signOut = useCallback(async () => {
    await apiLogout().catch(() => {})
    setUser(null)
    navigate('/')
  }, [])

  return <AuthContext.Provider value={{ user, loading, refresh, signOut }}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}

/** Renders children only for a signed-in account; otherwise redirects to /login. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const { path, search } = useLocation()

  useEffect(() => {
    if (!loading && !user) {
      const next = encodeURIComponent(`${path}${search}`)
      navigate(`/login?next=${next}`, { replace: true })
    }
  }, [loading, user, path, search])

  if (loading) {
    return (
      <div className="grid min-h-[50vh] place-items-center" aria-busy="true">
        <div className="skeleton h-24 w-full max-w-md rounded-[18px]" />
      </div>
    )
  }
  if (!user) return null
  return <>{children}</>
}
