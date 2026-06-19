import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import AlertBanner from '../components/AlertBanner'

export default function ChangePassword() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ current: '', next: '', confirm: '' })
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSuccess(false)

    if (form.next !== form.confirm) {
      setError('Make sure the new passwords match before saving.')
      return
    }

    if (form.next.length < 8) {
      setError('Use at least 8 characters for the new password.')
      return
    }

    if (form.current === form.next) {
      setError('Choose a new password that is different from the current one.')
      return
    }

    setLoading(true)

    try {
      await api.patch(`/users/${user.id}/password`, {
        current_password: form.current,
        password: form.next,
      })
      setSuccess(true)
      setForm({ current: '', next: '', confirm: '' })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const passwordHint =
    form.next.length >= 12
      ? { text: 'Strong password', className: 'text-emerald-600' }
      : form.next.length >= 8
        ? { text: 'Good start. Add a few more characters for extra strength.', className: 'text-amber-600' }
        : { text: 'Use at least 8 characters.', className: 'text-red-500' }

  return (
    <div className="app-page max-w-lg">
      <div className="mb-8 flex items-center gap-3">
        <button type="button" aria-label="Go back" onClick={() => navigate(-1)} className="app-icon-button bg-white shadow-sm">
          <span className="material-symbols-outlined text-xl" aria-hidden="true">arrow_back</span>
        </button>
        <div>
          <h1 className="app-page-title text-2xl">Change Password</h1>
          <p className="app-page-subtitle">Update the password for {user?.email}.</p>
        </div>
      </div>

      <div className="app-panel">
        {success ? (
          <div className="py-6 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-green-50">
              <span className="material-symbols-outlined text-3xl text-green-600" aria-hidden="true">check_circle</span>
            </div>
            <h2 className="font-headline text-lg font-bold text-slate-900">Password Updated</h2>
            <p className="mb-6 mt-2 text-sm text-slate-500">Your password has been changed successfully.</p>
            <button type="button" onClick={() => navigate(-1)} className="app-button-secondary">
              Go Back
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="current-password" className="app-label">Current Password</label>
              <input
                id="current-password"
                required
                name="current-password"
                type="password"
                autoComplete="current-password"
                value={form.current}
                onChange={(event) => setForm((current) => ({ ...current, current: event.target.value }))}
                placeholder="Enter your current password…"
                className="app-input"
              />
            </div>

            <div className="h-px bg-slate-100" />

            <div>
              <label htmlFor="new-password" className="app-label">New Password</label>
              <input
                id="new-password"
                required
                name="new-password"
                type="password"
                autoComplete="new-password"
                value={form.next}
                onChange={(event) => setForm((current) => ({ ...current, next: event.target.value }))}
                placeholder="Create a new password…"
                className="app-input"
              />
            </div>

            <div>
              <label htmlFor="confirm-password" className="app-label">Confirm New Password</label>
              <input
                id="confirm-password"
                required
                name="confirm-password"
                type="password"
                autoComplete="new-password"
                value={form.confirm}
                onChange={(event) => setForm((current) => ({ ...current, confirm: event.target.value }))}
                placeholder="Repeat the new password…"
                className="app-input"
              />
              {form.next && (
                <p className={`mt-1.5 text-xs font-medium ${passwordHint.className}`}>
                  {passwordHint.text}
                </p>
              )}
            </div>

            <AlertBanner message={error} />

            <button type="submit" disabled={loading} className="app-button mt-2 w-full">
              {loading ? (
                <span className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
              ) : (
                <span className="material-symbols-outlined text-sm" aria-hidden="true">lock_reset</span>
              )}
              {loading ? 'Updating…' : 'Update Password'}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
