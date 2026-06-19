import { createContext, useContext, useState, useEffect } from 'react'
import { AUTH_EXPIRED_EVENT } from '../lib/api'

const AuthContext = createContext(null)

// Role-based permission map
export const PERMISSIONS = {
  admin:          { settings: true,  users: true,  tickets_edit: true,  recruitment: true  },
  recruiter_lead: { settings: true,  users: true,  tickets_edit: true,  recruitment: true  },
  recruiter:      { settings: true,  users: false, tickets_edit: false, recruitment: true  },
  interviewer:    { settings: false, users: false, tickets_edit: false, recruitment: false },
  ai_specialist:  { settings: true,  users: false, tickets_edit: true,  recruitment: false },
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('atats_user')) } catch { return null }
  })

  function logout() {
    localStorage.removeItem('atats_token')
    localStorage.removeItem('atats_user')
    setUser(null)
  }

  useEffect(() => {
    function handleAuthExpired() {
      logout()
    }

    window.addEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired)
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired)
  }, [])

  // Refresh user from server on every page load so role/status changes reflect immediately
  useEffect(() => {
    const token = localStorage.getItem('atats_token')
    if (!token) return
    fetch('/v1/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => {
        if (r.status === 401 || r.status === 403) {
          logout()
          return null
        }
        return r.ok ? r.json() : null
      })
      .then(fresh => {
        if (fresh) {
          localStorage.setItem('atats_user', JSON.stringify(fresh))
          setUser(fresh)
        }
      })
      .catch(() => {})
  }, [])

  async function login(email, password) {
    const res = await fetch('/v1/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Login failed')
    localStorage.setItem('atats_token', data.token)
    localStorage.setItem('atats_user', JSON.stringify(data.user))
    setUser(data.user)
    return data.user
  }

  async function completeOAuthSession(token) {
    localStorage.setItem('atats_token', token)
    try {
      const res = await fetch('/v1/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 403) {
        clearStoredSession()
        return { ok: false, pending: true, error: data.error || 'Your account is awaiting approval.' }
      }
      if (!res.ok) {
        clearStoredSession()
        return { ok: false, pending: false, error: data.error || 'Could not complete sign in.' }
      }
      localStorage.setItem('atats_user', JSON.stringify(data))
      setUser(data)
      return { ok: true, user: data }
    } catch {
      clearStoredSession()
      return { ok: false, pending: false, error: 'Could not complete sign in.' }
    }
  }

  function can(permission) {
    if (!user) return false
    return PERMISSIONS[user.role]?.[permission] ?? false
  }

  function clearStoredSession() {
    localStorage.removeItem('atats_token')
    localStorage.removeItem('atats_user')
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ user, login, logout, can, completeOAuthSession }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
