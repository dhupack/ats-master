import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import AlertBanner from '../components/AlertBanner'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const ROLE_LABELS = {
  admin: 'Admin',
  recruiter_lead: 'Recruiter Lead',
  recruiter: 'Recruiter',
  interviewer: 'Interviewer',
  ai_specialist: 'AI Specialist',
}

const ROLE_META = {
  admin: { color: 'bg-primary-fixed text-primary', label: 'Admin' },
  recruiter_lead: { color: 'bg-secondary-fixed text-secondary', label: 'Recruiter Lead' },
  recruiter: { color: 'bg-tertiary-fixed text-tertiary', label: 'Recruiter' },
  interviewer: { color: 'bg-amber-100 text-amber-700', label: 'Interviewer' },
  ai_specialist: { color: 'bg-slate-100 text-slate-700', label: 'AI Specialist' },
}

const INTEGRATION_FIELDS = [
  {
    section: 'Bolna',
    fields: [
      { key: 'bolna_api_key', label: 'API Key', type: 'password' },
      { key: 'bolna_api_url', label: 'API URL', type: 'text', placeholder: 'https://api.bolna.dev...' },
    ],
  },
  {
    section: 'Subverse',
    fields: [
      { key: 'subverse_api_key', label: 'API Key', type: 'password' },
      { key: 'subverse_api_url', label: 'API URL', type: 'text', placeholder: 'https://api.subverse.ai...' },
    ],
  },
  {
    section: 'Email / Feedback',
    fields: [
      { key: 'sendgrid_inbound_secret', label: 'Inbound Webhook Secret', type: 'password' },
      { key: 'feedback_email_domain', label: 'Feedback Email Domain', type: 'text', placeholder: 'mail.axestrack.com' },
    ],
  },
  {
    section: 'General',
    fields: [
      { key: 'ai_call_retry_delay_minutes', label: 'AI Call Retry Delay (minutes)', type: 'text', placeholder: '30' },
    ],
  },
]

function TeamMembers() {
  const { user } = useAuth()
  const [users, setUsers] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')

  const availableRoles = user?.role === 'admin'
    ? ['admin', 'recruiter_lead', 'recruiter', 'interviewer', 'ai_specialist']
    : ['recruiter_lead', 'recruiter', 'interviewer']

  const fetchUsers = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api.get('/users?status=active')
      setUsers(data || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchUsers()
  }, [fetchUsers])

  async function changeRole(userId, role) {
    setError('')
    try {
      await api.patch(`/users/${userId}`, { role })
      setFeedback('Role updated successfully.')
      fetchUsers()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <div className="space-y-4">
      <AlertBanner variant="success" message={feedback} />
      <AlertBanner message={error} />

      {loading ? (
        <div className="app-panel py-12 text-center text-sm text-outline">Loading team members...</div>
      ) : (
        <div className="space-y-3">
          {users.map((member) => {
            const roleMeta = ROLE_META[member.role] || ROLE_META.recruiter
            const isSelf = member.id === user?.id
            return (
              <div key={member.id} className="app-panel flex items-center gap-4 py-4">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-fixed/60 text-xs font-bold text-primary">
                  {member.name?.split(' ').map((name) => name[0]).join('').slice(0, 2).toUpperCase()}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-on-surface">
                    {member.name} {isSelf && <span className="text-[10px] text-outline">(you)</span>}
                  </p>
                  <p className="truncate text-xs text-outline">{member.email}</p>
                </div>

                <select
                  value={member.role}
                  onChange={(event) => changeRole(member.id, event.target.value)}
                  disabled={isSelf}
                  className="app-select max-w-[11rem] py-2 text-xs disabled:opacity-50"
                >
                  {availableRoles.map((role) => (
                    <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                  ))}
                </select>

                <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${roleMeta.color}`}>
                  {roleMeta.label}
                </span>
                {member.can_interview && (
                  <span className="rounded-full bg-blue-50 px-2.5 py-1 text-[10px] font-bold uppercase text-blue-700">
                    Interviewer
                  </span>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function GoogleWorkspaceCard() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [status, setStatus] = useState({ connected: false, connection: null })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')

  const fetchStatus = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api.get('/integrations/google/status')
      setStatus(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchStatus()
  }, [fetchStatus])

  useEffect(() => {
    const connected = searchParams.get('google')
    const queryError = searchParams.get('google_error')
    if (!connected && !queryError) return

    if (connected === 'connected') {
      setFeedback('Google Workspace connected successfully.')
      fetchStatus()
    }
    if (queryError) {
      setError(queryError)
    }

    const next = new URLSearchParams(searchParams)
    next.delete('google')
    next.delete('google_error')
    setSearchParams(next, { replace: true })
  }, [fetchStatus, searchParams, setSearchParams])

  async function connectGoogle() {
    setBusy(true)
    setError('')
    try {
      const data = await api.get('/integrations/google/connect')
      if (!data?.url) {
        throw new Error('Could not start Google connection.')
      }
      window.location.assign(data.url)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  async function disconnectGoogle() {
    setBusy(true)
    setError('')
    try {
      await api.del('/integrations/google/disconnect')
      setFeedback('Google connection removed.')
      fetchStatus()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app-panel space-y-4 p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="font-headline text-lg font-bold text-on-surface">Google Workspace</h3>
          <p className="mt-1 text-sm text-outline">Connect your Gmail and Calendar to send candidate emails, sync replies, and schedule Meet interviews.</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase ${status.connected ? 'bg-green-100 text-green-700' : 'bg-surface-container text-outline'}`}>
          {status.connected ? 'Connected' : 'Not Connected'}
        </span>
      </div>

      <AlertBanner variant="success" message={feedback} />
      <AlertBanner message={error || status.connection?.last_error} />

      {loading ? (
        <div className="text-sm text-outline">Checking Google connection...</div>
      ) : (
        <>
          {status.connection && (
            <div className="rounded-xl bg-surface-container-low p-4 text-sm text-on-surface space-y-1">
              <p><strong>Email:</strong> {status.connection.email}</p>
              <p><strong>Scopes:</strong> {status.connection.scope || 'Unknown'}</p>
              <p><strong>Last sync:</strong> {status.connection.last_synced_at ? new Date(status.connection.last_synced_at).toLocaleString() : 'Not synced yet'}</p>
            </div>
          )}

          <div className="flex items-center gap-3">
            {!status.connected ? (
              <button type="button" onClick={connectGoogle} disabled={busy} className="app-button disabled:opacity-60">
                <Icon name="link" className="text-sm" />
                {busy ? 'Connecting...' : 'Connect Google'}
              </button>
            ) : (
              <button type="button" onClick={disconnectGoogle} disabled={busy} className="app-button-secondary text-red-600 hover:bg-red-50 hover:text-red-700">
                <Icon name="link_off" className="text-sm" />
                {busy ? 'Disconnecting...' : 'Disconnect Google'}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}

function IntegrationSettingsForm() {
  const [values, setValues] = useState({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [show, setShow] = useState({})

  useEffect(() => {
    api.get('/settings')
      .then((data) => {
        const next = {}
        Object.entries(data || {}).forEach(([key, value]) => {
          next[key] = value.value
        })
        setValues(next)
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }, [])

  async function handleSave(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      await api.put('/settings', values)
      setSaved(true)
      window.setTimeout(() => setSaved(false), 3000)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <div className="app-panel py-10 text-center text-sm text-outline">Loading workspace settings...</div>
  }

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {INTEGRATION_FIELDS.map(({ section, fields }) => (
        <div key={section} className="app-panel space-y-4 p-5">
          <h4 className="text-xs font-bold uppercase tracking-wider text-outline">{section}</h4>
          {fields.map(({ key, label, type, placeholder }) => (
            <div key={key}>
              <label htmlFor={key} className="app-label">{label}</label>
              <div className="relative">
                <input
                  id={key}
                  type={type === 'password' && !show[key] ? 'password' : 'text'}
                  value={values[key] || ''}
                  onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
                  placeholder={placeholder || ''}
                  className="app-input pr-10"
                />
                {type === 'password' && (
                  <button
                    type="button"
                    onClick={() => setShow((current) => ({ ...current, [key]: !current[key] }))}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-outline transition-colors hover:text-on-surface"
                  >
                    <Icon name={show[key] ? 'visibility_off' : 'visibility'} className="text-sm" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      ))}

      <AlertBanner variant="success" message={saved ? 'Settings saved successfully.' : ''} />
      <AlertBanner message={error} />

      <div className="flex justify-end">
        <button type="submit" disabled={saving} className="app-button">
          {saving ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </form>
  )
}

export default function Settings() {
  const { user } = useAuth()
  const canManageUsers = ['admin', 'recruiter_lead'].includes(user?.role)
  const canEditSettings = ['admin', 'recruiter_lead', 'ai_specialist'].includes(user?.role)

  const tabs = useMemo(() => {
    const items = [{ value: 'google', label: 'Google' }]
    if (canManageUsers) items.push({ value: 'users', label: 'Team' })
    if (canEditSettings) items.push({ value: 'workspace', label: 'Workspace' })
    return items
  }, [canEditSettings, canManageUsers])

  const [tab, setTab] = useState(tabs[0]?.value || 'google')

  useEffect(() => {
    if (!tabs.find((item) => item.value === tab)) {
      setTab(tabs[0]?.value || 'google')
    }
  }, [tab, tabs])

  return (
    <div className="app-page max-w-4xl space-y-6">
      <div>
        <p className="text-sm font-medium text-secondary">Workspace configuration</p>
        <h1 className="app-page-title">Settings</h1>
      </div>

      <div className="flex w-fit gap-1 rounded-xl bg-surface-container p-1">
        {tabs.map((item) => (
          <button
            key={item.value}
            type="button"
            onClick={() => setTab(item.value)}
            className={`app-chip-toggle text-xs ${tab === item.value ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-outline hover:text-on-surface'}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'google' && <GoogleWorkspaceCard />}
      {tab === 'users' && canManageUsers && <TeamMembers />}
      {tab === 'workspace' && canEditSettings && <IntegrationSettingsForm />}
    </div>
  )
}
