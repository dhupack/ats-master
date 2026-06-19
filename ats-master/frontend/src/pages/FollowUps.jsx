import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api'
import AlertBanner from '../components/AlertBanner'
import Tooltip from '../components/Tooltip'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const STATUS_META = {
  pending: { label: 'Pending', color: 'bg-secondary-fixed text-secondary' },
  triggered: { label: 'Triggered', color: 'bg-primary-fixed text-primary' },
  completed: { label: 'Completed', color: 'bg-green-100 text-green-700' },
  cancelled: { label: 'Cancelled', color: 'bg-surface-container-high text-outline' },
}

export default function FollowUps() {
  const [followUps, setFollowUps] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const [filterStatus, setFilterStatus] = useState('')

  const fetchFollowUps = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const params = new URLSearchParams()
      if (filterStatus) params.set('status', filterStatus)
      const data = await api.get(`/follow-ups?${params}`)
      setFollowUps(data || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [filterStatus])

  useEffect(() => {
    fetchFollowUps()
  }, [fetchFollowUps])

  async function updateStatus(id, status) {
    setError('')

    try {
      await api.patch(`/follow-ups/${id}`, { status })
      setFollowUps((current) => current.map((item) => (item.id === id ? { ...item, status } : item)))
      setFeedback(status === 'completed' ? 'Follow-up marked as completed.' : 'Follow-up cancelled.')
    } catch (err) {
      setError(err.message)
    }
  }

  const today = new Date().toISOString().slice(0, 10)
  const dueToday = followUps.filter((item) => item.status === 'pending' && item.scheduled_at?.startsWith(today)).length

  return (
    <div className="app-page">
      <div className="app-page-header">
        <div>
          <p className="text-sm font-medium text-secondary">
            {dueToday > 0 ? `${dueToday} due today` : 'All clear today'}
          </p>
          <h1 className="app-page-title">Follow Ups</h1>
        </div>

        <div className="flex gap-1 rounded-xl bg-surface-container p-1">
          {[['', 'All'], ...Object.entries(STATUS_META).map(([key, value]) => [key, value.label])].map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setFilterStatus(value)
                setFeedback('')
              }}
              className={`app-chip-toggle text-xs ${filterStatus === value ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-outline hover:text-on-surface'}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {Object.entries(STATUS_META).map(([key, meta]) => (
          <div key={key} className="app-panel p-5">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-outline">{meta.label}</p>
            <p className="font-headline text-3xl font-extrabold text-on-surface">
              {loading ? '—' : followUps.filter((item) => item.status === key).length}
            </p>
          </div>
        ))}
      </div>

      <div className="mb-6 space-y-3">
        <AlertBanner variant="success" message={feedback} />
        <AlertBanner message={error} />
      </div>

      <div className="space-y-4">
        {loading ? (
          Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="app-panel flex items-center gap-5 p-5 animate-pulse">
              <div className="h-12 w-12 shrink-0 rounded-xl bg-surface-container" />
              <div className="flex-1 space-y-2">
                <div className="h-3 w-40 rounded bg-surface-container" />
                <div className="h-2 w-28 rounded bg-surface-container" />
              </div>
            </div>
          ))
        ) : followUps.length === 0 ? (
          <div className="app-panel py-16 text-center text-sm text-outline">No follow-ups found.</div>
        ) : followUps.map((followUp) => {
          const statusMeta = STATUS_META[followUp.status] || STATUS_META.pending
          const isPast = new Date(followUp.scheduled_at) < new Date() && followUp.status === 'pending'
          const name = followUp.applications?.candidates?.full_name
          const jobTitle = followUp.applications?.job_openings?.title

          return (
            <div key={followUp.id} className={`app-panel flex items-center gap-5 p-5 ${isPast ? 'ring-1 ring-error/30' : ''}`}>
              <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${followUp.follow_up_type === 'ai_call' ? 'bg-primary-fixed' : 'bg-tertiary-fixed'}`}>
                <Icon
                  name={followUp.follow_up_type === 'ai_call' ? 'smart_toy' : 'call'}
                  className={followUp.follow_up_type === 'ai_call' ? 'text-primary' : 'text-tertiary'}
                />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  {name && <p className="text-sm font-bold text-on-surface">{name}</p>}
                  {jobTitle && (
                    <>
                      <span className="text-xs text-outline">•</span>
                      <p className="text-xs text-outline">{jobTitle}</p>
                    </>
                  )}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <span className="text-xs font-medium capitalize text-on-surface-variant">
                    {followUp.follow_up_type?.replace('_', ' ')}
                  </span>
                  {followUp.vendor && (
                    <span className="rounded-full bg-surface-container px-2 py-0.5 text-[10px] font-bold uppercase text-outline">
                      {followUp.vendor}
                    </span>
                  )}
                  {followUp.notes && <span className="truncate text-xs text-outline">{followUp.notes}</span>}
                </div>
              </div>

              <div className="shrink-0 text-right">
                <p className={`text-xs font-semibold ${isPast ? 'text-error' : 'text-on-surface'}`}>
                  {new Date(followUp.scheduled_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                </p>
                <p className="text-[10px] text-outline">
                  {new Date(followUp.scheduled_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </p>
                {isPast && <span className="text-[10px] font-bold text-error">Overdue</span>}
              </div>

              <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${statusMeta.color}`}>
                {statusMeta.label}
              </span>

              {followUp.status === 'pending' && (
                <div className="flex shrink-0 gap-1">
                  <Tooltip label="Mark as completed">
                    <button
                      type="button"
                      aria-label="Mark as completed"
                      onClick={() => updateStatus(followUp.id, 'completed')}
                      className="app-icon-button hover:bg-green-100 hover:text-green-700"
                    >
                      <Icon name="check" className="text-sm" />
                    </button>
                  </Tooltip>
                  <Tooltip label="Cancel follow-up">
                    <button
                      type="button"
                      aria-label="Cancel follow-up"
                      onClick={() => updateStatus(followUp.id, 'cancelled')}
                      className="app-icon-button hover:bg-red-50 hover:text-error"
                    >
                      <Icon name="cancel" className="text-sm" />
                    </button>
                  </Tooltip>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
