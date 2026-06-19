import { useCallback, useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import AlertBanner from '../components/AlertBanner'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const STATUS_META = {
  done: { label: 'Ready', color: 'bg-green-100 text-green-700', icon: 'check_circle' },
  processing: { label: 'Processing', color: 'bg-primary-fixed text-primary', icon: 'hourglass_empty' },
  failed: { label: 'Failed', color: 'bg-error-container text-on-error-container', icon: 'error' },
}

const DEFAULT_FORM = {
  type: 'applications',
  format: 'csv',
  stage: '',
  from: '',
  to: '',
  fields: '',
}

const EMPTY_STATS = {
  total: 0,
  processing: 0,
  failed: 0,
  completed_today: 0,
}

export default function Exports() {
  const { user } = useAuth()
  const canViewAllExports = ['admin', 'recruiter_lead'].includes(user?.role)

  const [form, setForm] = useState(DEFAULT_FORM)
  const [history, setHistory] = useState([])
  const [stats, setStats] = useState(EMPTY_STATS)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [scope, setScope] = useState('mine')
  const [historyType, setHistoryType] = useState('')
  const [historyStatus, setHistoryStatus] = useState('')

  const hasProcessingExport = history.some((item) => item.status === 'processing')
  const totalPages = Math.max(Math.ceil(total / 12), 1)

  const historyQuery = useMemo(() => {
    const params = new URLSearchParams({
      page: String(page),
      limit: '12',
    })
    if (scope) params.set('scope', scope)
    if (historyType) params.set('export_type', historyType)
    if (historyStatus) params.set('status', historyStatus)
    return params.toString()
  }, [historyStatus, historyType, page, scope])

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true)
    setHistoryError('')
    try {
      const response = await api.get(`/export?${historyQuery}`)
      setHistory(response.data || [])
      setStats(response.stats || EMPTY_STATS)
      setTotal(response.total || 0)
      setScope(response.scope || 'mine')
    } catch (err) {
      setHistoryError(err.message)
    } finally {
      setHistoryLoading(false)
    }
  }, [historyQuery])

  useEffect(() => {
    fetchHistory()
  }, [fetchHistory])

  useEffect(() => {
    if (!hasProcessingExport) return undefined

    const timer = window.setInterval(() => {
      fetchHistory()
    }, 5000)

    return () => window.clearInterval(timer)
  }, [fetchHistory, hasProcessingExport])

  async function handleExport(event) {
    event.preventDefault()
    setSubmitting(true)
    setSubmitError('')

    try {
      const params = new URLSearchParams({ format: form.format })
      if (form.stage) params.set('current_stage', form.stage)
      if (form.from) params.set('from', form.from)
      if (form.to) params.set('to', form.to)
      if (form.fields) params.set('fields', form.fields)

      const endpoint = form.type === 'applications'
        ? `/export/applications?${params}`
        : `/export/call-logs?${params}`

      await api.get(endpoint)
      setPage(1)
      fetchHistory()
    } catch (err) {
      setSubmitError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const statCards = [
    { key: 'total', label: 'Total Exports', value: stats.total, tone: 'text-slate-900' },
    { key: 'processing', label: 'Processing', value: stats.processing, tone: 'text-primary' },
    { key: 'failed', label: 'Failed', value: stats.failed, tone: 'text-red-600' },
    { key: 'completed_today', label: 'Completed Today', value: stats.completed_today, tone: 'text-emerald-600' },
  ]

  return (
    <div className="app-page space-y-6">
      <div className="app-page-header mb-0">
        <div>
          <p className="text-sm font-medium text-secondary">Generate reports and track delivery</p>
          <h1 className="app-page-title">Exports</h1>
          <p className="app-page-subtitle">History is persistent now, and admins can switch between personal and team-wide exports.</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        {statCards.map((card) => (
          <div key={card.key} className="app-panel p-5">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-outline">{card.label}</p>
            <p className={`font-headline text-3xl font-extrabold ${card.tone}`}>{card.value}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="xl:col-span-4">
          <form onSubmit={handleExport} className="app-panel space-y-5">
            <div>
              <h2 className="font-headline text-lg font-bold text-on-surface">Create Export</h2>
              <p className="mt-1 text-sm text-slate-500">Keep the form compact and use history on the right to monitor progress.</p>
            </div>

            <AlertBanner message={submitError} />

            <div>
              <label className="app-label">Export Type</label>
              <div className="grid grid-cols-2 gap-2">
                {[['applications', 'Applications'], ['call-logs', 'Call Logs']].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setForm((current) => ({ ...current, type: value }))}
                    className={`rounded-xl py-2 text-xs font-semibold transition-[background-color,color,box-shadow] duration-150 ${
                      form.type === value ? 'gradient-cta text-white' : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="app-label">Format</label>
              <div className="grid grid-cols-2 gap-2">
                {[['csv', 'CSV'], ['xlsx', 'Excel']].map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setForm((current) => ({ ...current, format: value }))}
                    className={`rounded-xl py-2 text-xs font-semibold transition-[background-color,color,box-shadow] duration-150 ${
                      form.format === value ? 'bg-primary-fixed text-primary' : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {form.type === 'applications' && (
              <div>
                <label className="app-label">Stage Filter</label>
                <select
                  value={form.stage}
                  onChange={(event) => setForm((current) => ({ ...current, stage: event.target.value }))}
                  className="app-select"
                >
                  <option value="">All Stages</option>
                  {['resume_screening', 'ai_call', 'callback_requested', 'human_call', 'r1', 'r2', 'selected', 'rejected', 'on_hold'].map((stage) => (
                    <option key={stage} value={stage}>{stage.replace(/_/g, ' ')}</option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="app-label">From</label>
                <input
                  type="date"
                  value={form.from}
                  onChange={(event) => setForm((current) => ({ ...current, from: event.target.value }))}
                  className="app-input"
                />
              </div>
              <div>
                <label className="app-label">To</label>
                <input
                  type="date"
                  value={form.to}
                  onChange={(event) => setForm((current) => ({ ...current, to: event.target.value }))}
                  className="app-input"
                />
              </div>
            </div>

            <div>
              <label className="app-label">
                Extra AI Fields <span className="font-normal text-slate-400">(comma-separated keys)</span>
              </label>
              <input
                type="text"
                value={form.fields}
                onChange={(event) => setForm((current) => ({ ...current, fields: event.target.value }))}
                placeholder="notice_period, salary, skills..."
                className="app-input"
              />
            </div>

            <button type="submit" disabled={submitting} className="app-button w-full">
              {submitting ? (
                <span className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" />
              ) : (
                <Icon name="ios_share" className="text-sm" />
              )}
              {submitting ? 'Generating...' : 'Generate Export'}
            </button>
          </form>
        </div>

        <div className="space-y-4 xl:col-span-8">
          <div className="app-panel p-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="font-headline text-lg font-bold text-on-surface">Export History</h2>
                <p className="mt-1 text-sm text-slate-500">Track export progress, download completed files, and monitor failures.</p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                {canViewAllExports && (
                  <div className="flex gap-1 rounded-xl bg-surface-container p-1">
                    {[['mine', 'Mine'], ['all', 'All Team Exports']].map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => {
                          setScope(value)
                          setPage(1)
                        }}
                        className={`app-chip-toggle px-3 py-1.5 text-xs ${scope === value ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-outline hover:text-on-surface'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                <select
                  value={historyType}
                  onChange={(event) => {
                    setHistoryType(event.target.value)
                    setPage(1)
                  }}
                  className="app-select min-w-[10rem] py-2"
                >
                  <option value="">All Types</option>
                  <option value="applications">Applications</option>
                  <option value="call_logs">Call Logs</option>
                </select>

                <select
                  value={historyStatus}
                  onChange={(event) => {
                    setHistoryStatus(event.target.value)
                    setPage(1)
                  }}
                  className="app-select min-w-[10rem] py-2"
                >
                  <option value="">All Statuses</option>
                  <option value="processing">Processing</option>
                  <option value="done">Ready</option>
                  <option value="failed">Failed</option>
                </select>
              </div>
            </div>
          </div>

          <AlertBanner message={historyError} />

          {historyLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="app-panel flex items-center gap-4 p-5 animate-pulse">
                  <div className="h-12 w-12 rounded-xl bg-surface-container" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-40 rounded bg-surface-container" />
                    <div className="h-2 w-64 rounded bg-surface-container" />
                  </div>
                </div>
              ))}
            </div>
          ) : history.length === 0 ? (
            <div className="app-panel py-16 text-center">
              <Icon name="folder_open" className="mx-auto mb-3 block text-5xl text-slate-200" />
              <p className="text-sm font-medium text-slate-600">No exports found for this view.</p>
              <p className="mt-1 text-sm text-outline">Create a new export on the left and it will stay visible here.</p>
            </div>
          ) : (
            <>
              <div className="space-y-3">
                {history.map((item) => {
                  const statusMeta = STATUS_META[item.status] || STATUS_META.processing
                  const exportTypeLabel = item.export_type === 'call_logs' ? 'Call Logs' : 'Applications'
                  return (
                    <div key={item.id} className="app-panel flex items-start gap-4 p-5">
                      <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${item.format === 'xlsx' ? 'bg-green-100' : 'bg-secondary-fixed/50'}`}>
                        <Icon name={item.format === 'xlsx' ? 'table_chart' : 'csv'} className={item.format === 'xlsx' ? 'text-green-700' : 'text-secondary'} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-on-surface">
                            {item.format.toUpperCase()} Export - {exportTypeLabel}
                          </p>
                          <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase ${statusMeta.color}`}>
                            {statusMeta.label}
                          </span>
                          {item.row_count !== null && item.row_count !== undefined && (
                            <span className="rounded-full bg-surface-container px-2 py-0.5 text-[10px] font-medium text-outline">
                              {item.row_count} rows
                            </span>
                          )}
                        </div>

                        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-outline">
                          <span>{new Date(item.created_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                          {item.requested_by_user && scope === 'all' && (
                            <span>Requested by {item.requested_by_user.name || item.requested_by_user.email}</span>
                          )}
                        </div>

                        <div className="mt-2 flex flex-wrap gap-2">
                          {item.filters?.current_stage && (
                            <span className="rounded-full bg-surface-container px-2 py-0.5 text-[10px] font-medium text-outline">
                              Stage: {String(item.filters.current_stage).replace(/_/g, ' ')}
                            </span>
                          )}
                          {item.filters?.from && (
                            <span className="rounded-full bg-surface-container px-2 py-0.5 text-[10px] font-medium text-outline">
                              From {item.filters.from}
                            </span>
                          )}
                          {item.filters?.to && (
                            <span className="rounded-full bg-surface-container px-2 py-0.5 text-[10px] font-medium text-outline">
                              To {item.filters.to}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {item.status === 'processing' && (
                          <div className="h-5 w-5 rounded-full border-2 border-primary border-t-transparent animate-spin" />
                        )}
                        {item.status === 'done' && item.download_url && (
                          <a href={item.download_url} className="app-button px-3 py-2 text-xs">
                            <Icon name="download" className="text-sm" />
                            Download
                          </a>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between rounded-2xl bg-white/70 px-4 py-3">
                  <p className="text-sm text-slate-500">
                    Showing {(page - 1) * 12 + 1}-{Math.min(page * 12, total)} of {total}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPage((current) => Math.max(current - 1, 1))}
                      disabled={page === 1}
                      className="app-button-secondary px-3 py-2 text-xs disabled:opacity-50"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      onClick={() => setPage((current) => Math.min(current + 1, totalPages))}
                      disabled={page >= totalPages}
                      className="app-button-secondary px-3 py-2 text-xs disabled:opacity-50"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
