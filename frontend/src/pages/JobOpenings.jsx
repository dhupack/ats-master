import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../lib/api'
import AlertBanner from '../components/AlertBanner'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const STATUS_META = {
  open: { label: 'Open', color: 'bg-green-100 text-green-700' },
  draft: { label: 'Draft', color: 'bg-secondary-fixed text-secondary' },
  on_hold: { label: 'On Hold', color: 'bg-tertiary-fixed text-tertiary' },
  closed: { label: 'Closed', color: 'bg-surface-container-high text-outline' },
}

const EMPTY_FORM = { profile_code: '', profile_name: '', openings_count: 1, status: 'draft', description: '', location: '', context_fields: {}, default_bot_config_id: '' }
const EMPTY_JOB_FIELD = { label: '', value: '' }

function normalizeContextKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function labelFromKey(key) {
  return String(key || '').replace(/[_-]+/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase())
}

export default function JobOpenings() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [jobs, setJobs] = useState([])
  const [bots, setBots] = useState([])
  const [profiles, setProfiles] = useState([])
  const [loading, setLoading] = useState(true)
  const [filterStatus, setFilterStatus] = useState('')
  const [showCreate, setShowCreate] = useState(searchParams.get('create') === '1')
  const [editJob, setEditJob] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [profileMode, setProfileMode] = useState('select')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [jobFieldDraft, setJobFieldDraft] = useState(EMPTY_JOB_FIELD)

  const fetchJobs = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const params = filterStatus ? `?status=${filterStatus}` : ''
      const data = await api.get(`/job-openings${params}`)
      setJobs(data || [])
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [filterStatus])

  const fetchProfiles = useCallback(async () => {
    const data = await api.get('/job-openings/profiles')
    setProfiles(data || [])
  }, [])

  const fetchBots = useCallback(async () => {
    const data = await api.get('/bots')
    setBots(Array.isArray(data) ? data : [])
  }, [])

  useEffect(() => {
    fetchJobs()
  }, [fetchJobs])

  useEffect(() => {
    Promise.all([fetchProfiles(), fetchBots()])
      .catch(() => {})
  }, [fetchProfiles, fetchBots])

  function openCreate() {
    setForm(EMPTY_FORM)
    setJobFieldDraft(EMPTY_JOB_FIELD)
    setProfileMode('select')
    setEditJob(null)
    setShowCreate(true)
  }

  function closeCreate() {
    setShowCreate(false)
    setSearchParams({})
  }

  function openEdit(job) {
    const hasKnownProfile = profiles.some((profile) => profile.code === job.profile_code)
    setForm({
      profile_code: job.profile_code || '',
      profile_name: job.job_profiles?.name || job.title || '',
      openings_count: job.openings_count ?? 1,
      status: job.status,
      description: job.description || '',
      location: job.location || '',
      context_fields: job.context_fields && typeof job.context_fields === 'object' ? job.context_fields : {},
      default_bot_config_id: job.default_bot_config_id || '',
    })
    setJobFieldDraft(EMPTY_JOB_FIELD)
    setProfileMode(hasKnownProfile ? 'select' : 'manual')
    setEditJob(job)
    setShowCreate(true)
  }

  async function handleSave(event) {
    event.preventDefault()
    setSaving(true)
    setError('')

    try {
      const payload = {
        profile_code: form.profile_code.trim(),
        openings_count: form.openings_count,
        status: form.status,
        description: form.description,
        location: form.location.trim() || null,
        context_fields: form.context_fields,
        default_bot_config_id: form.default_bot_config_id || null,
      }

      if (profileMode === 'manual') {
        payload.profile_name = form.profile_name.trim()
      }

      if (editJob) {
        await api.patch(`/job-openings/${editJob.id}`, payload)
      } else {
        await api.post('/job-openings', payload)
      }
      closeCreate()
      await Promise.all([fetchJobs(), fetchProfiles(), fetchBots()])
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }

  const selectedProfile = profiles.find((profile) => profile.code === form.profile_code)
  const isManualProfile = profileMode === 'manual'
  const filtered = jobs.filter((job) => !filterStatus || job.status === filterStatus)
  const jobFields = Object.entries(form.context_fields || {})
  const botLabel = (bot) => bot ? `${bot.agent_name || bot.agent_id}${bot.is_default ? ' (global default)' : ''}` : 'No default bot'
  const botLabelById = (id) => botLabel(bots.find((bot) => bot.id === id))

  function addJobField() {
    const key = normalizeContextKey(jobFieldDraft.label)
    if (!key) return
    setForm((current) => ({
      ...current,
      context_fields: {
        ...(current.context_fields || {}),
        [key]: jobFieldDraft.value.trim(),
      },
    }))
    setJobFieldDraft(EMPTY_JOB_FIELD)
  }

  function removeJobField(key) {
    setForm((current) => {
      const next = { ...(current.context_fields || {}) }
      delete next[key]
      return { ...current, context_fields: next }
    })
  }

  return (
    <div className="app-page">
      <div className="app-page-header">
        <div>
          <p className="text-sm font-medium text-secondary">{filtered.length} positions</p>
          <h1 className="app-page-title">Job Openings</h1>
        </div>

        <div className="flex gap-3">
          <div className="flex gap-1 rounded-xl bg-surface-container p-1">
            {[['', 'All'], ['open', 'Open'], ['draft', 'Draft'], ['on_hold', 'On Hold'], ['closed', 'Closed']].map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilterStatus(value)}
                className={`app-chip-toggle text-xs ${filterStatus === value ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-outline hover:text-on-surface'}`}
              >
                {label}
              </button>
            ))}
          </div>

          <button type="button" onClick={openCreate} className="app-button">
            <Icon name="add" className="text-sm" />
            Post New Job
          </button>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        {Object.entries(STATUS_META).map(([key, meta]) => (
          <div key={key} className="app-panel p-5">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-outline">{meta.label}</p>
            <p className="font-headline text-3xl font-extrabold text-on-surface">
              {loading ? '-' : jobs.filter((job) => job.status === key).length}
            </p>
          </div>
        ))}
      </div>

      <div className="mb-6">
        <AlertBanner message={error} />
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((item) => (
            <div key={item} className="app-panel animate-pulse p-6">
              <div className="mb-4 flex items-start justify-between">
                <div className="h-10 w-10 rounded-xl bg-surface-container" />
                <div className="h-5 w-14 rounded-full bg-surface-container" />
              </div>
              <div className="mb-2 h-4 w-3/4 rounded bg-surface-container" />
              <div className="h-3 w-1/3 rounded bg-surface-container" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
          {filtered.map((job) => {
            const meta = STATUS_META[job.status] || STATUS_META.draft
            return (
              <div key={job.id} className="app-panel group p-6 transition-shadow hover:shadow-md">
                <div className="mb-4 flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-fixed">
                      <Icon name="work" className="text-sm text-primary" />
                    </div>
                    {job.profile_code && (
                      <span className="rounded-lg bg-surface-container px-2 py-1 text-[10px] font-bold text-secondary">
                        {job.profile_code}
                      </span>
                    )}
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${meta.color}`}>
                    {meta.label}
                  </span>
                </div>

                <h2 className="mb-1 font-headline text-base font-bold text-on-surface">{job.title}</h2>
                <div className="mb-4 flex flex-wrap items-center gap-3">
                  <p className="text-xs font-medium text-outline">
                    <Icon name="group" className="mr-0.5 text-xs align-middle" />
                    {job.openings_count} {job.openings_count === 1 ? 'opening' : 'openings'}
                  </p>
                  {job.location ? (
                    <>
                      <span className="text-outline/30">&middot;</span>
                      <p className="text-xs font-semibold text-primary">
                        <Icon name="location_on" className="mr-0.5 text-xs align-middle" />
                        {job.location}
                      </p>
                    </>
                  ) : (
                    <>
                      <span className="text-outline/30">&middot;</span>
                      <p className="text-xs font-medium text-amber-500">
                        <Icon name="location_off" className="mr-0.5 text-xs align-middle" />
                        No location
                      </p>
                    </>
                  )}
                  <span className="text-outline/30">&middot;</span>
                  <p className="text-xs text-outline">
                    {new Date(job.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </p>
                </div>

                {job.context_fields && Object.keys(job.context_fields).length > 0 && (
                  <div className="mb-4 flex flex-wrap gap-1.5">
                    {Object.entries(job.context_fields).slice(0, 4).map(([key, value]) => (
                      <span key={key} className="rounded-full bg-surface-container px-2 py-1 text-[10px] font-semibold text-outline">
                        {labelFromKey(key)}{value ? `: ${value}` : ''}
                      </span>
                    ))}
                  </div>
                )}

                {job.default_bot_config_id && (
                  <div className="mb-4 inline-flex max-w-full items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700">
                    <Icon name="smart_toy" className="text-[14px]" />
                    <span className="truncate">{botLabelById(job.default_bot_config_id)}</span>
                  </div>
                )}

                <div className="flex gap-2 border-t border-outline-variant/10 pt-4 opacity-0 transition-opacity group-hover:opacity-100">
                  <button type="button" className="flex-1 rounded-lg bg-primary-fixed/50 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary-fixed">
                    View Applications
                  </button>
                  <button type="button" onClick={() => openEdit(job)} className="rounded-lg bg-surface-container px-3 py-2 text-xs font-semibold text-outline transition-colors hover:bg-surface-container-high">
                    <Icon name="edit" className="text-xs" />
                  </button>
                </div>
              </div>
            )
          })}

          {filtered.length === 0 && !loading && (
            <div className="col-span-full py-16 text-center text-sm text-outline">No job openings found.</div>
          )}
        </div>
      )}

      {showCreate && (
        <div className="app-modal-shell" role="dialog" aria-modal="true" aria-labelledby="job-modal-title">
          <div className="app-modal-card max-w-md p-8">
            <h2 id="job-modal-title" className="mb-6 font-headline text-xl font-bold">
              {editJob ? 'Edit Job Opening' : 'Post New Job'}
            </h2>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="app-label">Job Profile</label>
                <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl bg-surface-container p-1">
                  {[
                    ['select', 'Select'],
                    ['manual', 'Manual'],
                  ].map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => {
                        setProfileMode(value)
                        setForm((current) => ({ ...current, profile_code: '', profile_name: '' }))
                      }}
                      className={`rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${profileMode === value ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-outline hover:text-on-surface'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {isManualProfile ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-[0.8fr_1.2fr]">
                    <input
                      required
                      value={form.profile_code}
                      onChange={(event) => setForm((current) => ({ ...current, profile_code: event.target.value }))}
                      className="app-input"
                      placeholder="Profile ID"
                    />
                    <input
                      required
                      value={form.profile_name}
                      onChange={(event) => setForm((current) => ({ ...current, profile_name: event.target.value }))}
                      className="app-input"
                      placeholder="Profile name"
                    />
                  </div>
                ) : (
                  <select
                    required
                    value={form.profile_code}
                    onChange={(event) => setForm((current) => ({ ...current, profile_code: event.target.value, profile_name: '' }))}
                    className="app-select"
                  >
                    <option value="">-- Select a profile --</option>
                    {profiles.map((profile) => (
                      <option key={profile.code} value={profile.code}>{profile.code} - {profile.name}</option>
                    ))}
                  </select>
                )}
              </div>

              {!isManualProfile && selectedProfile && (
                <div>
                  <label className="app-label">Role Title</label>
                  <div className="rounded-xl bg-surface-container-low/50 px-3 py-2.5 text-sm text-on-surface/60">
                    {selectedProfile.name}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="app-label">Number of Openings</label>
                  <input
                    required
                    type="number"
                    min={1}
                    value={form.openings_count}
                    onChange={(event) => setForm((current) => ({ ...current, openings_count: parseInt(event.target.value, 10) || 1 }))}
                    className="app-input"
                  />
                </div>
                <div>
                  <label className="app-label">
                    Hiring Location <span className="font-normal text-slate-400">for bot calls</span>
                  </label>
                  <input
                    value={form.location}
                    onChange={(event) => setForm((current) => ({ ...current, location: event.target.value }))}
                    className="app-input"
                    placeholder="e.g. Jaipur, Mumbai…"
                  />
                </div>
              </div>

              <div>
                <label className="app-label">Status</label>
                <select
                  value={form.status}
                  onChange={(event) => setForm((current) => ({ ...current, status: event.target.value }))}
                  className="app-select"
                >
                  {Object.entries(STATUS_META).map(([key, value]) => (
                    <option key={key} value={key}>{value.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="app-label">Default Bot</label>
                <select
                  value={form.default_bot_config_id}
                  onChange={(event) => setForm((current) => ({ ...current, default_bot_config_id: event.target.value }))}
                  className="app-select"
                >
                  <option value="">No job default</option>
                  {bots.map((bot) => (
                    <option key={bot.id} value={bot.id}>
                      {botLabel(bot)}
                    </option>
                  ))}
                </select>
                <p className="mt-1.5 text-[11px] text-slate-400">
                  Used first for this job's uploads and AI calls.
                </p>
              </div>

              <div>
                <label className="app-label">Description</label>
                <textarea
                  value={form.description}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                  rows={3}
                  className="app-textarea resize-none"
                  placeholder="Additional notes or job description..."
                />
              </div>

              <div>
                <label className="app-label">Job Call Fields</label>
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
                    <input
                      value={jobFieldDraft.label}
                      onChange={(event) => setJobFieldDraft((current) => ({ ...current, label: event.target.value }))}
                      className="app-input bg-white"
                      placeholder="Field, e.g. Language"
                    />
                    <input
                      value={jobFieldDraft.value}
                      onChange={(event) => setJobFieldDraft((current) => ({ ...current, value: event.target.value }))}
                      className="app-input bg-white"
                      placeholder="Value"
                    />
                    <button type="button" onClick={addJobField} className="app-button-secondary px-3 py-2 text-xs">
                      <Icon name="add" className="text-sm" />
                    </button>
                  </div>
                  {jobFields.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {jobFields.map(([key, value]) => (
                        <span key={key} className="inline-flex max-w-full items-center gap-1 rounded-full bg-white px-2 py-1 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                          <span className="truncate">{labelFromKey(key)}{value ? `: ${value}` : ''}</span>
                          <button type="button" aria-label={`Remove ${labelFromKey(key)}`} onClick={() => removeJobField(key)} className="text-slate-400 hover:text-red-500">
                            <Icon name="close" className="text-xs" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={closeCreate} className="app-button-secondary">
                  Cancel
                </button>
                <button type="submit" disabled={saving} className="app-button">
                  {saving && <span className="h-4 w-4 rounded-full border-2 border-white border-t-transparent animate-spin" />}
                  {editJob ? 'Save Changes' : 'Create Job'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
