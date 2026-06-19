import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import AlertBanner from '../components/AlertBanner'
import AxestrackLogo from '../components/AxestrackLogo'

export default function Login() {
  const { completeOAuthSession, user } = useAuth()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    if (user?.status === 'active') {
      navigate(searchParams.get('redirect') || '/', { replace: true })
    }
  }, [navigate, searchParams, user])

  useEffect(() => {
    const token = searchParams.get('token')
    const status = searchParams.get('status')
    const queryError = searchParams.get('error')
    const queryMessage = searchParams.get('message')

    if (queryError) setError(queryError)
    if (queryMessage) setMessage(queryMessage)
    if (!token) return

    let active = true
    setLoading(true)

    completeOAuthSession(token)
      .then((result) => {
        if (!active) return
        if (result.ok) return
        if (status === 'pending' || result.pending) {
          setMessage(result.error || 'Your Google Workspace account is pending approval.')
          return
        }
        setError(result.error || 'Could not complete sign in.')
      })
      .finally(() => {
        if (!active) return
        setLoading(false)
        const next = new URLSearchParams(searchParams)
        next.delete('token')
        next.delete('status')
        next.delete('redirect')
        setSearchParams(next, { replace: true })
      })

    return () => {
      active = false
    }
  }, [completeOAuthSession, searchParams, setSearchParams])

  function startGoogleSignIn() {
    window.location.href = '/v1/auth/google/start'
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-container-low p-4">
      <div className="w-full max-w-sm">
        <div className="mb-10 flex justify-center">
          <AxestrackLogo size={48} showText textClass="text-xl text-on-surface" />
        </div>

        <div className="app-panel">
          <h1 className="font-headline text-xl font-bold text-on-surface">Sign In</h1>
          <p className="mb-8 mt-1 text-sm text-outline">Use your Axestrack Google Workspace account to access the workspace.</p>

          <div className="space-y-4">
            <AlertBanner variant="success" message={message} />
            <AlertBanner message={error} />

            <button type="button" disabled={loading} onClick={startGoogleSignIn} className="app-button mt-2 w-full">
              {loading ? (
                <span className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
              ) : (
                <span className="material-symbols-outlined text-sm" aria-hidden="true">login</span>
              )}
              {loading ? 'Signing In...' : 'Continue With Google'}
            </button>

            <div className="rounded-xl bg-surface-container px-4 py-3 text-xs text-outline">
              Only <strong>@axestrack.com</strong> and <strong>@it.axestrack.com</strong> accounts are allowed.
            </div>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-outline">
          Need access first?{' '}
          <Link to="/signup" className="font-semibold text-primary transition-colors hover:text-primary-container hover:underline">
            Learn how approval works
          </Link>
        </p>

        <div className="mt-4 flex items-center justify-center gap-4 text-xs text-outline">
          <Link to="/privacy-policy" className="transition-colors hover:text-on-surface hover:underline">
            Privacy Policy
          </Link>
          <span className="text-outline/50">•</span>
          <Link to="/terms-of-service" className="transition-colors hover:text-on-surface hover:underline">
            Terms of Service
          </Link>
        </div>
      </div>
    </div>
  )
}
