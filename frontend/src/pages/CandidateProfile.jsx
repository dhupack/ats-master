import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { api } from '../lib/api'
import { getDisplayStageKey } from '../lib/stageDisplay'
import { formatCallOutcomeLabel } from '../lib/callOutcome'
import { useAuth } from '../contexts/AuthContext'
import AlertBanner from '../components/AlertBanner'
import Tooltip from '../components/Tooltip'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const SOURCE_OPTIONS = ['manual', 'linkedin', 'naukri', 'referral', 'website', 'csv', 'strapi', 'other']
const NOTICE_OPTIONS = ['', 'Immediate', '15 Days', '1 Month', '2 Months', '3 Months', 'N.A.']

const STAGE_META = {
  resume_screening: { label: 'Resume Review', color: 'bg-slate-100 text-slate-600' },
  ai_call: { label: 'AI Call', color: 'bg-blue-50 text-blue-600' },
  ai_call_1: { label: 'AI Call 1', color: 'bg-blue-50 text-blue-600' },
  ai_call_2: { label: 'AI Call 2', color: 'bg-blue-100 text-blue-700' },
  callback_requested: { label: 'Callback Requested', color: 'bg-cyan-50 text-cyan-700' },
  human_call: { label: 'Human Call', color: 'bg-purple-50 text-purple-600' },
  could_not_reach: { label: 'Could Not Reach', color: 'bg-amber-100 text-amber-700' },
  r1: { label: 'R1 Interview', color: 'bg-orange-50 text-orange-600' },
  r2: { label: 'R2 Interview', color: 'bg-orange-100 text-orange-700' },
  selected: { label: 'Selected', color: 'bg-green-100 text-green-700' },
  rejected: { label: 'Rejected', color: 'bg-red-100 text-red-600' },
  on_hold: { label: 'On Hold', color: 'bg-yellow-50 text-yellow-600' },
}

function StagePill({ stage }) {
  const meta = STAGE_META[stage] || { label: stage, color: 'bg-slate-100 text-slate-600' }
  return (
    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${meta.color}`}>
      {meta.label}
    </span>
  )
}

function ApplicationStagePill({ app }) {
  return (
    <StagePill
      stage={getDisplayStageKey({
        stage: app.current_stage,
        latestAiOutcome: app.aggregated_ai_fields?.latest_attempt_outcome,
        aiCallAttempts: app.ai_call_attempts,
        aiCallAttemptLimit: app.ai_call_attempt_limit,
        aiFields: app.aggregated_ai_fields,
      })}
    />
  )
}

function timeAgo(iso) {
  if (!iso) return '—'
  const hours = Math.floor((Date.now() - new Date(iso)) / 3600000)
  if (hours < 1) return '< 1h ago'
  if (hours < 24) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

function formatActivityTime(value) {
  if (!value) return '-'
  return new Date(value).toLocaleString()
}

function getActivityActor(entry) {
  return entry?.actor?.name || entry?.actor?.email || 'System'
}

export default function CandidateProfile() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const canDelete = ['admin', 'recruiter_lead'].includes(user?.role)
  const canEdit = ['admin', 'recruiter_lead', 'recruiter'].includes(user?.role)
  const [candidate, setCandidate] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [savingDnc, setSavingDnc] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [editSaving, setEditSaving] = useState(false)
  const [editForm, setEditForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    source: 'manual',
    location: '',
    notice_period: '',
    resume_url: '',
  })

  useEffect(() => {
    api.get(`/candidates/${id}`)
      .then(setCandidate)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }, [id])

  async function toggleDnc() {
    setSavingDnc(true)
    setError('')

    try {
      const updated = await api.patch(`/candidates/${id}`, { do_not_call: !candidate.do_not_call })
      setCandidate((current) => ({ ...current, do_not_call: updated.do_not_call }))
    } catch (err) {
      setError(err.message)
    } finally {
      setSavingDnc(false)
    }
  }

  async function handleDelete() {
    setDeleting(true)
    setError('')

    try {
      await api.del(`/candidates/${id}`)
      navigate('/candidates')
    } catch (err) {
      setError(err.message)
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  function openEditModal() {
    setEditForm({
      full_name: candidate.full_name || '',
      email: candidate.email || '',
      phone: candidate.phone || '',
      source: candidate.source || 'manual',
      location: candidate.location || '',
      notice_period: candidate.notice_period || '',
      resume_url: candidate.resume_url || '',
    })
    setEditModalOpen(true)
    setError('')
  }

  async function handleSaveEdit() {
    setEditSaving(true)
    setError('')

    try {
      await api.patch(`/candidates/${id}`, editForm)
      const refreshed = await api.get(`/candidates/${id}`)
      setCandidate(refreshed)
      setEditModalOpen(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setEditSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="app-page space-y-4 animate-pulse">
        <div className="h-8 w-48 rounded bg-surface-container" />
        <div className="h-4 w-64 rounded bg-surface-container" />
        <div className="mt-6 h-40 rounded-2xl bg-surface-container" />
      </div>
    )
  }

  if (error || !candidate) {
    return (
      <div className="app-page">
        <AlertBanner message={error || 'Candidate not found.'} />
      </div>
    )
  }

  const applications = candidate.applications || []
  const auditLogs = candidate.audit_logs || []
  const uploadedEvent = [...auditLogs].reverse().find((entry) => ['candidate_created', 'candidate_uploaded'].includes(entry.action_type))
  const dncLabel = candidate.do_not_call ? 'Remove do-not-call flag' : 'Mark as do not call'

  return (
    <div className="app-page max-w-4xl space-y-6">
      <button
        type="button"
        onClick={() => navigate('/candidates')}
        className="mb-2 flex items-center gap-1.5 text-sm text-slate-500 transition-colors hover:text-primary"
      >
        <Icon name="arrow_back" className="text-base" />
        Back to Candidates
      </button>

      <AlertBanner message={error} className="mb-0" />

      <div className="app-panel flex items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-primary-fixed/60 text-xl font-bold text-primary">
            {candidate.full_name?.split(' ').map((name) => name[0]).join('').slice(0, 2) || '?'}
          </div>
          <div>
            <h1 className="font-headline text-2xl font-extrabold text-on-surface">{candidate.full_name}</h1>
            <p className="mt-0.5 text-sm text-outline">{candidate.email}</p>
            {candidate.phone && <p className="text-sm text-outline">{candidate.phone}</p>}
            <div className="mt-2 flex items-center gap-2">
              {candidate.source && (
                <span className="rounded-full bg-surface-container px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-outline">
                  {candidate.source}
                </span>
              )}
              <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                candidate.do_not_call ? 'bg-error-container text-on-error-container' : 'bg-green-100 text-green-700'
              }`}>
                {candidate.do_not_call ? 'Do Not Call' : 'Active'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={openEditModal}
              className="flex items-center gap-2 rounded-xl border-2 border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50"
            >
              <Icon name="edit" className="text-sm" />
              Edit Details
            </button>
          )}

          <Tooltip label={dncLabel}>
            <button
              type="button"
              aria-label={dncLabel}
              onClick={toggleDnc}
              disabled={savingDnc}
              className={`flex items-center gap-2 rounded-xl border-2 px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                candidate.do_not_call
                  ? 'border-green-200 text-green-700 hover:bg-green-50'
                  : 'border-red-200 text-red-600 hover:bg-red-50'
              }`}
            >
              <Icon name={candidate.do_not_call ? 'phone_enabled' : 'do_not_disturb_on'} className="text-sm" />
              {candidate.do_not_call ? 'Remove DNC' : 'Mark DNC'}
            </button>
          </Tooltip>

          {canDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="flex items-center gap-2 rounded-xl border-2 border-red-200 px-3 py-2 text-xs font-semibold text-red-600 transition-colors hover:bg-red-50"
            >
              <Icon name="delete" className="text-sm" />
              Delete Candidate
            </button>
          )}
        </div>
      </div>

      {uploadedEvent && (
        <div className="app-panel py-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-outline">Upload Record</p>
          <p className="mt-2 text-sm text-on-surface">{uploadedEvent.summary}</p>
          <p className="mt-1 text-xs text-outline">
            {getActivityActor(uploadedEvent)} on {formatActivityTime(uploadedEvent.created_at)}
          </p>
        </div>
      )}

      <div>
        <h2 className="mb-3 text-base font-bold text-on-surface">
          Applications
          <span className="ml-2 rounded-full bg-surface-container px-2 py-0.5 text-xs font-semibold text-outline">
            {applications.length}
          </span>
        </h2>

        {applications.length === 0 ? (
          <div className="app-panel py-12 text-center">
            <Icon name="description" className="mx-auto mb-2 block text-4xl text-slate-200" />
            <p className="text-sm text-outline">No applications yet.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {applications.map((app) => (
              <div
                key={app.id}
                onClick={() => navigate(`/applications/${app.id}`)}
                className="app-panel flex cursor-pointer items-center justify-between gap-4 p-5 transition-colors hover:bg-surface-container-low"
              >
                <div>
                  <p className="text-sm font-semibold text-on-surface">{app.job_openings?.title || 'Unknown role'}</p>
                  {app.job_openings?.department && (
                    <p className="mt-0.5 text-xs text-outline">{app.job_openings.department}</p>
                  )}
                  <div className="mt-2 flex items-center gap-3">
                    <ApplicationStagePill app={app} />
                    <span className="text-xs text-outline">{timeAgo(app.stage_updated_at)}</span>
                    {app.ai_call_attempts > 0 && (
                      <span className="flex items-center gap-1 text-xs text-outline">
                        <Icon name="smart_toy" className="text-xs" />
                        {app.ai_call_attempts}/{app.ai_call_attempt_limit || 2} AI attempts
                      </span>
                    )}
                    <span className="text-xs text-outline">{formatCallOutcomeLabel(app.aggregated_ai_fields?.latest_attempt_outcome)}</span>
                  </div>
                </div>
                <Icon name="chevron_right" className="text-slate-300" />
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <h2 className="mb-3 text-base font-bold text-on-surface">Activity</h2>
        {auditLogs.length === 0 ? (
          <div className="app-panel py-12 text-center">
            <Icon name="history" className="mx-auto mb-2 block text-4xl text-slate-200" />
            <p className="text-sm text-outline">No activity logged yet.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {auditLogs.map((entry) => (
              <div key={entry.id} className="app-panel p-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-on-surface">{entry.summary}</p>
                    <p className="mt-1 text-xs text-outline">{getActivityActor(entry)}</p>
                  </div>
                  <p className="text-xs text-outline">{formatActivityTime(entry.created_at)}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {confirmDelete && (
        <div className="app-modal-shell" role="dialog" aria-modal="true" aria-labelledby="delete-candidate-title">
          <div className="app-modal-card max-w-[380px] p-7">
            <h2 id="delete-candidate-title" className="mb-2 font-headline text-[17px] font-bold text-slate-900">Delete Candidate?</h2>
            <p className="mb-6 text-[13.5px] leading-relaxed text-slate-500">
              This permanently removes the candidate and all linked applications, call logs, stage history, and follow-up data.
            </p>
            <div className="flex justify-end gap-2.5">
              <button type="button" onClick={() => setConfirmDelete(false)} disabled={deleting} className="app-button-secondary disabled:opacity-50">
                Cancel
              </button>
              <button type="button" onClick={handleDelete} disabled={deleting} className="app-button-danger disabled:opacity-50">
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {editModalOpen && (
        <div className="app-modal-shell" role="dialog" aria-modal="true" aria-labelledby="edit-candidate-title">
          <div className="app-modal-card max-w-[560px] p-7">
            <h2 id="edit-candidate-title" className="mb-5 font-headline text-[18px] font-bold text-slate-900">Edit Candidate Details</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="app-label">Full Name</label>
                <input value={editForm.full_name} onChange={(event) => setEditForm((current) => ({ ...current, full_name: event.target.value }))} className="app-input" />
              </div>
              <div>
                <label className="app-label">Email</label>
                <input type="email" value={editForm.email} onChange={(event) => setEditForm((current) => ({ ...current, email: event.target.value }))} className="app-input" />
              </div>
              <div>
                <label className="app-label">Phone</label>
                <input value={editForm.phone} onChange={(event) => setEditForm((current) => ({ ...current, phone: event.target.value }))} className="app-input" />
              </div>
              <div>
                <label className="app-label">Source</label>
                <select value={editForm.source} onChange={(event) => setEditForm((current) => ({ ...current, source: event.target.value }))} className="app-select">
                  {SOURCE_OPTIONS.map((source) => <option key={source} value={source}>{source}</option>)}
                </select>
              </div>
              <div>
                <label className="app-label">Location</label>
                <input value={editForm.location} onChange={(event) => setEditForm((current) => ({ ...current, location: event.target.value }))} className="app-input" />
              </div>
              <div>
                <label className="app-label">Notice Period</label>
                <select value={editForm.notice_period} onChange={(event) => setEditForm((current) => ({ ...current, notice_period: event.target.value }))} className="app-select">
                  {NOTICE_OPTIONS.map((option) => <option key={option || 'empty'} value={option}>{option || 'Not set'}</option>)}
                </select>
              </div>
              <div>
                <label className="app-label">Resume URL</label>
                <input value={editForm.resume_url} onChange={(event) => setEditForm((current) => ({ ...current, resume_url: event.target.value }))} className="app-input" />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2.5">
              <button type="button" onClick={() => setEditModalOpen(false)} className="app-button-secondary">
                Cancel
              </button>
              <button type="button" onClick={handleSaveEdit} disabled={editSaving} className="app-button disabled:opacity-50">
                {editSaving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
