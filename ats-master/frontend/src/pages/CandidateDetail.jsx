import { useParams, useNavigate } from 'react-router-dom'
import { useState, useEffect, useRef } from 'react'
import { api } from '../lib/api'
import { getDisplayStageKey, isContactFailureFollowUp } from '../lib/stageDisplay'
import { formatCallOutcome } from '../lib/callOutcome'
import { computeHrFinalStatus, getHrStatusMeta, HR_STATUS_META, MANUAL_STATUS_OPTIONS } from '../lib/hrScreeningStatus'
import { useAuth } from '../contexts/AuthContext'

function Icon({ name, className = '' }) {
  return <span className={`material-symbols-outlined ${className}`}>{name}</span>
}

const SOURCE_OPTIONS = ['manual', 'linkedin', 'naukri', 'referral', 'website', 'csv', 'strapi', 'other']
const NOTICE_OPTIONS = ['', 'Immediate', '15 Days', '1 Month', '2 Months', '3 Months', 'N.A.']
const SCREENING_OPTIONS = ['', 'pending', 'shortlisted', 'rejected']

function triggerFieldKey(field) {
  return field?.mappedKey || field?.mapped_key || field?.key || ''
}

function triggerFieldLabel(field) {
  return field?.label || triggerFieldKey(field).replace(/_/g, ' ') || 'Required field'
}

const STAGE_META = {
  resume_screening: { label: 'Resume Review', color: 'bg-secondary-fixed/60 text-secondary' },
  ai_call:          { label: 'AI Call',        color: 'bg-primary-fixed/60 text-primary'    },
  callback_requested: { label: 'Callback Requested', color: 'bg-cyan-50 text-cyan-700'      },
  // legacy support
  ai_call_1:        { label: 'AI Call',        color: 'bg-primary-fixed/60 text-primary'    },
  ai_call_2:        { label: 'AI Call',        color: 'bg-primary-fixed/60 text-primary'    },
  human_call:       { label: 'Human Call',     color: 'bg-tertiary-fixed/60 text-tertiary'  },
  could_not_reach:  { label: 'Could Not Reach', color: 'bg-amber-100 text-amber-700'        },
  r1:               { label: 'R1 Interview',   color: 'bg-secondary-fixed text-secondary'   },
  r2:               { label: 'R2 Interview',   color: 'bg-primary-fixed text-primary'       },
  selected:         { label: 'Selected',       color: 'bg-green-100 text-green-700'         },
  rejected:         { label: 'Rejected',       color: 'bg-error-container text-on-error-container' },
  on_hold:          { label: 'On Hold',        color: 'bg-surface-container text-outline'   },
}

function ScoreDots({ score }) {
  return (
    <div className="flex gap-1">
      {[1,2,3,4,5].map(i => (
        <span key={i} className={`w-2.5 h-2.5 rounded-full ${i <= score ? 'bg-primary' : 'bg-surface-container'}`} />
      ))}
    </div>
  )
}

function formatDuration(value) {
  const seconds = Number(value)
  if (!Number.isFinite(seconds) || seconds <= 0) return null
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

function getStageMeta(stage, context = {}) {
  const displayStage = getDisplayStageKey({
    stage,
    latestAiOutcome: context.latestAiOutcome,
    aiCallAttempts: context.aiCallAttempts,
    aiCallAttemptLimit: context.aiCallAttemptLimit,
    reason: context.reason,
  })
  if (displayStage !== stage && STAGE_META[displayStage]) {
    return STAGE_META[displayStage]
  }

  const meta = STAGE_META[stage] || { label: stage, color: 'bg-surface-container text-outline' }
  if (isContactFailureFollowUp(stage, context)) {
    return { label: 'Could Not Reach', color: 'bg-amber-100 text-amber-700' }
  }
  return meta
}

function formatActivityTime(value) {
  if (!value) return '-'
  return new Date(value).toLocaleString()
}

function getActivityActor(entry) {
  return entry?.actor?.name || entry?.actor?.email || 'System'
}

function normalizeAiFieldKey(key) {
  return String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

function isPreferredCallDateKey(key) {
  const normalized = normalizeAiFieldKey(key)
  if (!normalized) return false

  return (
    normalized === 'preferredcalldate' ||
    normalized === 'preferredcallbackdate' ||
    normalized === 'preferredcalldatetime' ||
    normalized === 'preferredcallbackdatetime' ||
    normalized === 'callbackdate' ||
    normalized === 'callbackdatetime' ||
    (
      normalized.includes('preferred') &&
      (normalized.includes('call') || normalized.includes('callback')) &&
      (normalized.includes('date') || normalized.includes('time'))
    ) ||
    (
      normalized.includes('callback') &&
      (normalized.includes('date') || normalized.includes('time'))
    )
  )
}

function isIgnoredPreferredCallDateValue(value) {
  if (value === null || value === undefined) return true
  const normalized = String(value).trim().toLowerCase()
  return !normalized || ['none', 'invalid', 'n/a', 'na', 'null', 'nil', 'not provided', 'no preference'].includes(normalized)
}

function parseDateLikeValue(value) {
  if (value === null || value === undefined) return null

  const raw = String(value).trim()
  if (!raw) return null

  const direct = new Date(raw)
  if (!Number.isNaN(direct.getTime())) return direct

  const match = raw.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:[,\s]+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?$/i)
  if (!match) return null

  let [, day, month, year, hour = '0', minute = '0', meridiem = ''] = match
  let fullYear = Number(year)
  if (fullYear < 100) fullYear += 2000

  let parsedHour = Number(hour)
  const parsedMinute = Number(minute)
  const normalizedMeridiem = String(meridiem || '').toLowerCase()
  if (normalizedMeridiem === 'pm' && parsedHour < 12) parsedHour += 12
  if (normalizedMeridiem === 'am' && parsedHour === 12) parsedHour = 0

  const parsed = new Date(fullYear, Number(month) - 1, Number(day), parsedHour, parsedMinute)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function getPreferredCallFollowUp(aiFields = {}) {
  const entry = Object.entries(aiFields).find(([key, value]) => isPreferredCallDateKey(key) && !isIgnoredPreferredCallDateValue(value))
  if (!entry) return null

  const [fieldKey, rawValue] = entry
  const parsedDate = parseDateLikeValue(rawValue)

  return {
    fieldKey,
    rawValue: String(rawValue).trim(),
    parsedDate,
  }
}

const CALLING_OUTCOMES = new Set(['triggered', 'placed', 'queued', 'ringing'])

export default function CandidateDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const canRepairCalls = ['admin', 'recruiter_lead'].includes(user?.role)
  const canEditDetails = ['admin', 'recruiter_lead', 'recruiter'].includes(user?.role)
  const canAssignApplications = ['admin', 'recruiter_lead'].includes(user?.role)
  const canScheduleInterview = ['admin', 'recruiter_lead', 'recruiter'].includes(user?.role)
  const canManageEmails = ['admin', 'recruiter_lead', 'recruiter'].includes(user?.role)
  const [app, setApp] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [activeTab, setActiveTab] = useState('timeline')
  const [advanceModal, setAdvanceModal] = useState(false)
  const [newStage, setNewStage] = useState('')
  const [stageReason, setStageReason] = useState('')
  const [callModal, setCallModal] = useState(false)
  const [selectedBotId, setSelectedBotId] = useState('')
  const [bots, setBots] = useState([])
  const [botsLoading, setBotsLoading] = useState(false)
  const [callError, setCallError] = useState('')
  const [callMissingFields, setCallMissingFields] = useState([])
  const [callContextUpdates, setCallContextUpdates] = useState({})
  const [calling, setCalling] = useState(false)
  const [humanCallModal, setHumanCallModal] = useState(false)
  const [humanCallStatus, setHumanCallStatus] = useState('')
  const [humanCallRemarks, setHumanCallRemarks] = useState('')
  const [humanCallSaving, setHumanCallSaving] = useState(false)
  const [humanCallError, setHumanCallError] = useState('')
  const [fbModal, setFbModal] = useState(false)
  const [fbForm, setFbForm] = useState({ interviewer_name: '', designation: '', remarks: '', recommendation: '' })
  const [fbSaving, setFbSaving] = useState(false)
  const [fbError, setFbError] = useState('')
  const [repairingCallLogId, setRepairingCallLogId] = useState('')
  const [repairCallError, setRepairCallError] = useState('')
  const [candidateEditModal, setCandidateEditModal] = useState(false)
  const [candidateEditSaving, setCandidateEditSaving] = useState(false)
  const [candidateEditForm, setCandidateEditForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    source: 'manual',
    location: '',
    notice_period: '',
    resume_url: '',
  })
  const [applicationEditModal, setApplicationEditModal] = useState(false)
  const [applicationEditSaving, setApplicationEditSaving] = useState(false)
  const [applicationEditForm, setApplicationEditForm] = useState({
    job_opening_id: '',
    assigned_to: '',
    screening_result: '',
    overall_feedback: '',
  })
  const [applicationUsers, setApplicationUsers] = useState([])
  const [jobOptions, setJobOptions] = useState([])
  const [emails, setEmails] = useState([])
  const [emailsLoading, setEmailsLoading] = useState(false)
  const [emailSyncing, setEmailSyncing] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [emailForm, setEmailForm] = useState({ subject: '', text: '' })
  const [emailSending, setEmailSending] = useState(false)
  const [interviews, setInterviews] = useState([])
  const [interviewsLoading, setInterviewsLoading] = useState(false)
  const [interviewError, setInterviewError] = useState('')
  const [editingHrStatus, setEditingHrStatus] = useState(false)
  const [hrStatusSaving, setHrStatusSaving] = useState(false)
  const [scheduleModal, setScheduleModal] = useState(false)
  const [scheduleSaving, setScheduleSaving] = useState(false)
  const [scheduleForm, setScheduleForm] = useState({
    round: 'r1',
    interviewer_user_id: '',
    scheduled_at: '',
    duration_minutes: 30,
    notes: '',
  })
  const [interviewerOptions, setInterviewerOptions] = useState([])

  async function loadWorkspacePanels(applicationId = id) {
    setEmailsLoading(true)
    setInterviewsLoading(true)
    try {
      const [emailData, interviewData] = await Promise.all([
        api.get(`/applications/${applicationId}/emails`).catch(() => []),
        api.get(`/applications/${applicationId}/interviews`).catch(() => []),
      ])
      setEmails(Array.isArray(emailData) ? emailData : [])
      setInterviews(Array.isArray(interviewData) ? interviewData : [])
    } finally {
      setEmailsLoading(false)
      setInterviewsLoading(false)
    }
  }

  useEffect(() => {
    api.get(`/applications/${id}`)
      .then((data) => {
        setApp(data)
        loadWorkspacePanels(id)
      })
      .catch(err => setError(err.message))
      .finally(() => setLoading(false))
  }, [id])

  // Auto-refresh while any call log is in a calling state AND still fresh (< 5 min)
  // Stale calls (> 5 min) have a broken webhook — polling won't help; show repair prompt instead.
  const callPollingRef = useRef(null)
  useEffect(() => {
    const STALE_MS = 5 * 60 * 1000
    const now = Date.now()
    const logs = app?.call_logs || []
    const hasFreshInFlight = logs.some((cl) =>
      CALLING_OUTCOMES.has(String(cl.outcome || '').toLowerCase()) &&
      cl.called_at && (now - new Date(cl.called_at).getTime()) <= STALE_MS
    )
    if (callPollingRef.current) { clearInterval(callPollingRef.current); callPollingRef.current = null }
    if (hasFreshInFlight) {
      callPollingRef.current = setInterval(async () => {
        const updated = await api.get(`/applications/${id}`).catch(() => null)
        if (updated) setApp(updated)
      }, 15_000)
    }
    return () => { if (callPollingRef.current) clearInterval(callPollingRef.current) }
  }, [(app?.call_logs || []).map((cl) => `${cl.outcome}:${cl.called_at}`).join(',')])

  async function advanceStage() {
    try {
      await api.patch(`/applications/${id}/stage`, { to_stage: newStage, reason: stageReason })
      const updated = await api.get(`/applications/${id}`)
      setApp(updated)
      setAdvanceModal(false)
      setNewStage('')
      setStageReason('')
    } catch (err) { setError(err.message) }
  }

  async function openCallModal() {
    setCallError('')
    setCallMissingFields([])
    setCallContextUpdates({})
    setCallModal(true)
    setBotsLoading(true)
    try {
      const data = await api.get('/bots')
      const list = Array.isArray(data) ? data : []
      setBots(list)
      const jobDefaultBotId = app?.job_openings?.default_bot_config_id
      const def = (jobDefaultBotId && list.find(b => b.id === jobDefaultBotId)) || list.find(b => b.is_default) || list[0]
      setSelectedBotId(def?.id || '')
    } catch {
      setBots([])
    } finally {
      setBotsLoading(false)
    }
  }

  async function triggerCall() {
    setCallError('')
    setCalling(true)
    try {
      if (callMissingFields.length > 0) {
        const uploadContext = {}
        const stillMissing = []
        for (const field of callMissingFields) {
          const key = triggerFieldKey(field)
          const value = String(callContextUpdates[key] || '').trim()
          if (!value) {
            stillMissing.push(triggerFieldLabel(field))
          } else {
            uploadContext[key] = value
          }
        }

        if (stillMissing.length > 0) {
          setCallError(`Fill required call fields: ${stillMissing.join(', ')}.`)
          return
        }

        await api.patch(`/applications/${id}`, { upload_context: uploadContext })
      }

      await api.post(`/applications/${id}/trigger-call`, {
        bot_config_id: selectedBotId || undefined,
        call_type: 'ai',
      })
      const updated = await api.get(`/applications/${id}`)
      setApp(updated)
      setCallModal(false)
    } catch (err) {
      setCallError(err.message)
      const missingFields = Array.isArray(err.data?.missing_fields) ? err.data.missing_fields : []
      if (missingFields.length > 0) {
        setCallMissingFields(missingFields)
        setCallContextUpdates((prev) => {
          const next = { ...prev }
          for (const field of missingFields) {
            const key = triggerFieldKey(field)
            if (key && !(key in next)) next[key] = ''
          }
          return next
        })
      }
    } finally {
      setCalling(false)
    }
  }

  async function submitFeedback() {
    if (!fbForm.interviewer_name) { setFbError('Interviewer name is required'); return }
    if (!fbForm.recommendation)   { setFbError('Decision is required'); return }
    setFbSaving(true); setFbError('')
    const round = ['r1','ai_call'].includes(app.current_stage) ? 'r1' : 'r2'
    try {
      await api.post(`/applications/${id}/feedback`, { ...fbForm, round })
      const updated = await api.get(`/applications/${id}`)
      setApp(updated)
      setFbModal(false)
      setFbForm({ interviewer_name: '', designation: '', remarks: '', recommendation: '' })
    } catch (err) {
      setFbError(err.message)
    } finally {
      setFbSaving(false)
    }
  }

  async function submitHumanCall() {
    if (!humanCallStatus) { setHumanCallError('Please select a status'); return }
    setHumanCallSaving(true)
    setHumanCallError('')
    try {
      await api.post(`/calling/human-log/${id}`, {
        hr_screening_status: humanCallStatus,
        remarks: humanCallRemarks || null,
      })
      const updated = await api.get(`/applications/${id}`)
      setApp(updated)
      setHumanCallModal(false)
      setHumanCallStatus('')
      setHumanCallRemarks('')
    } catch (err) {
      setHumanCallError(err.message)
    } finally {
      setHumanCallSaving(false)
    }
  }

  async function repairCallLog(logId) {
    setRepairCallError('')
    setRepairingCallLogId(logId)
    try {
      await api.post(`/calling/repair-call-log/${logId}`, {})
      const updated = await api.get(`/applications/${id}`)
      setApp(updated)
    } catch (err) {
      setRepairCallError(err.message)
    } finally {
      setRepairingCallLogId('')
    }
  }

  async function saveHrStatus(status) {
    setHrStatusSaving(true)
    try {
      await api.patch(`/applications/${id}/hr-status`, { status: status || null })
      await refreshApplication()
      setEditingHrStatus(false)
    } catch (err) {
      console.error('Failed to save HR status:', err.message)
    } finally {
      setHrStatusSaving(false)
    }
  }

  async function refreshApplication() {
    const updated = await api.get(`/applications/${id}`)
    setApp(updated)
    await loadWorkspacePanels(id)
    return updated
  }

  async function syncEmails() {
    setEmailSyncing(true)
    setEmailError('')
    try {
      const response = await api.post(`/applications/${id}/emails/sync`, {})
      setEmails(response.emails || [])
    } catch (err) {
      setEmailError(err.message)
    } finally {
      setEmailSyncing(false)
    }
  }

  async function sendEmail() {
    if (!emailForm.subject || !emailForm.text) {
      setEmailError('Subject and message are required')
      return
    }
    setEmailSending(true)
    setEmailError('')
    try {
      await api.post(`/applications/${id}/emails`, {
        to: candidate.email ? [candidate.email] : [],
        subject: emailForm.subject,
        text: emailForm.text,
      })
      setEmailForm({ subject: '', text: '' })
      await syncEmails()
    } catch (err) {
      setEmailError(err.message)
    } finally {
      setEmailSending(false)
    }
  }

  async function openScheduleModal() {
    setScheduleModal(true)
    setInterviewError('')
    if (!interviewerOptions.length) {
      try {
        const users = await api.get('/users?status=active&can_interview=true')
        setInterviewerOptions((users || []).filter((item) => item.can_interview))
      } catch {
        setInterviewerOptions([])
      }
    }
  }

  async function scheduleInterview() {
    if (!scheduleForm.interviewer_user_id || !scheduleForm.scheduled_at) {
      setInterviewError('Interviewer and date/time are required')
      return
    }
    setScheduleSaving(true)
    setInterviewError('')
    try {
      await api.post(`/applications/${id}/interviews`, scheduleForm)
      setScheduleModal(false)
      setScheduleForm({
        round: 'r1',
        interviewer_user_id: '',
        scheduled_at: '',
        duration_minutes: 30,
        notes: '',
      })
      await refreshApplication()
    } catch (err) {
      setInterviewError(err.message)
    } finally {
      setScheduleSaving(false)
    }
  }

  function openCandidateEditModal() {
    setCandidateEditForm({
      full_name: candidate.full_name || '',
      email: candidate.email || '',
      phone: candidate.phone || '',
      source: candidate.source || 'manual',
      location: candidate.location || '',
      notice_period: candidate.notice_period || '',
      resume_url: candidate.resume_url || '',
    })
    setCandidateEditModal(true)
    setError('')
  }

  async function saveCandidateDetails() {
    setCandidateEditSaving(true)
    setError('')
    try {
      await api.patch(`/candidates/${candidate.id}`, candidateEditForm)
      await refreshApplication()
      setCandidateEditModal(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setCandidateEditSaving(false)
    }
  }

  async function openApplicationEditModal() {
    setApplicationEditForm({
      job_opening_id: app.job_opening_id || '',
      assigned_to: app.assigned_to || '',
      screening_result: app.screening_result || '',
      overall_feedback: app.overall_feedback || '',
    })
    setError('')
    try {
      const jobs = await api.get('/job-openings')
      setJobOptions(Array.isArray(jobs) ? jobs : [])
    } catch {
      setJobOptions([])
    }

    if (canAssignApplications) {
      try {
        const users = await api.get('/users')
        setApplicationUsers(Array.isArray(users) ? users : [])
      } catch {
        setApplicationUsers([])
      }
    } else {
      setApplicationUsers([])
    }

    setApplicationEditModal(true)
  }

  async function saveApplicationDetails() {
    setApplicationEditSaving(true)
    setError('')
    try {
      const payload = {
        job_opening_id: applicationEditForm.job_opening_id || null,
        screening_result: applicationEditForm.screening_result || null,
        overall_feedback: applicationEditForm.overall_feedback || null,
      }
      if (canAssignApplications) {
        payload.assigned_to = applicationEditForm.assigned_to || null
      }

      await api.patch(`/applications/${id}`, payload)
      await refreshApplication()
      setApplicationEditModal(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setApplicationEditSaving(false)
    }
  }

  if (loading) return (
    <div className="p-8 flex items-center justify-center min-h-64">
      <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  )

  if (error || !app) return (
    <div className="p-8">
      <button onClick={() => navigate(-1)} className="flex items-center gap-2 text-sm text-outline hover:text-on-surface mb-6">
        <Icon name="arrow_back" className="text-sm" />Back
      </button>
      <div className="bg-error-container text-on-error-container px-4 py-3 rounded-xl text-sm">
        {error || 'Application not found'}
      </div>
    </div>
  )

  const candidate = app.candidates || {}
  const assignedRecruiter = app.users || null
  const selectedInterviewer = interviewerOptions.find((option) => option.id === scheduleForm.interviewer_user_id) || null
  const inviteRecipients = Array.from(new Set([
    candidate.email,
    selectedInterviewer?.email,
    assignedRecruiter?.email || user?.email,
  ].filter(Boolean)))
  const stageHistory = app.stage_history || []
  const callLogs = app.call_logs || []
  const feedback = app.interview_feedback || []
  const followUps = app.follow_ups || []
  const notificationEvents = app.notification_events || []
  const aiFields = app.aggregated_ai_fields || {}
  const applicationAuditLogs = app.audit_logs || []
  const candidateAuditLogs = app.candidate_audit_logs || []
  const combinedAuditLogs = [...applicationAuditLogs, ...candidateAuditLogs]
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  const uploadedEvent = [...candidateAuditLogs].reverse().find((entry) => ['candidate_created', 'candidate_uploaded'].includes(entry.action_type))
  const latestAiStatus = formatCallOutcome(aiFields.latest_attempt_outcome || callLogs[0]?.outcome)
  const preferredCallFollowUp = getPreferredCallFollowUp(aiFields)
  const displayedFollowUps = [
    ...(preferredCallFollowUp ? [{
      id: `preferred-call-date-${preferredCallFollowUp.fieldKey}`,
      follow_up_type: 'preferred_callback',
      scheduled_at: preferredCallFollowUp.parsedDate?.toISOString() || null,
      status: 'pending',
      notes: `Candidate preferred callback time: ${preferredCallFollowUp.rawValue}`,
      isAiPreferredDate: true,
      rawDisplay: preferredCallFollowUp.rawValue,
    }] : []),
    ...followUps,
  ].sort((left, right) => {
    const leftTime = left?.scheduled_at ? new Date(left.scheduled_at).getTime() : Number.MAX_SAFE_INTEGER
    const rightTime = right?.scheduled_at ? new Date(right.scheduled_at).getTime() : Number.MAX_SAFE_INTEGER
    return leftTime - rightTime
  })

  return (
    <div className="p-8">
      <button onClick={() => navigate(-1)}
        className="flex items-center gap-2 text-sm font-medium text-outline hover:text-on-surface mb-6 transition-colors">
        <Icon name="arrow_back" className="text-sm" />Back to Applications
      </button>

      <div className="grid grid-cols-12 gap-8">
        {/* Left: profile */}
        <div className="col-span-12 lg:col-span-4 space-y-5">
          <div className="bg-surface-container-lowest rounded-2xl signature-glow p-6">
            <div className="flex items-start gap-4 mb-5">
              <div className="w-16 h-16 rounded-2xl gradient-cta flex items-center justify-center text-white text-xl font-bold font-headline shrink-0">
                {candidate.full_name?.split(' ').map(n => n[0]).join('') || '?'}
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="font-headline font-extrabold text-xl text-on-surface tracking-tight">{candidate.full_name}</h2>
                <p className="text-sm text-outline mt-0.5">{app.job_openings?.title}</p>
                <p className="text-xs text-secondary font-medium mt-1">{app.job_openings?.department}</p>
              </div>
            </div>

            <div className="flex items-center justify-between mb-5">
              {(() => {
                const hrStatus = computeHrFinalStatus(aiFields, callLogs)
                const meta = hrStatus?.status ? getHrStatusMeta(hrStatus.status) : null
                if (!meta) return <span className="text-xs text-outline italic">No screening status yet</span>
                return (
                  <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${meta.pill}`}>
                    <Icon name={meta.icon} className="text-xs" />{meta.label}
                    {hrStatus.isManual && <span className="opacity-60 text-[9px] normal-case">(manual)</span>}
                  </span>
                )
              })()}
              {(() => {
                const outcome = String(aiFields.latest_attempt_outcome || callLogs[0]?.outcome || '').toLowerCase()
                const rawC = aiFields.Is_Completed ?? aiFields.is_completed ?? null
                const isTrue = ['true','yes','y','1'].includes(String(rawC ?? '').toLowerCase())
                const isFalse = ['false','no','n','0'].includes(String(rawC ?? '').toLowerCase())
                if (outcome === 'answered' && isTrue) return (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-green-700 bg-green-100 px-2.5 py-1 rounded-full">
                    <Icon name="task_alt" className="text-xs" />Call Completed
                  </span>
                )
                if (outcome === 'answered' && isFalse) return (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-600 bg-red-100 px-2.5 py-1 rounded-full">
                    <Icon name="call_end" className="text-xs" />Call Disconnected
                  </span>
                )
                return null
              })()}
            </div>

            <div className="space-y-2.5 mb-5">
              {[
                { icon: 'mail',  value: candidate.email },
                { icon: 'phone', value: candidate.phone || '—' },
                { icon: 'label', value: `Source: ${candidate.source}` },
                { icon: 'badge', value: `Recruiter: ${app.users?.name || app.users?.email || 'Unassigned'}` },
              ].map(({ icon, value }) => (
                <div key={icon} className="flex items-center gap-3 text-sm text-on-surface-variant">
                  <Icon name={icon} className="text-sm text-outline" />
                  <span className="truncate">{value}</span>
                </div>
              ))}
            </div>

            {uploadedEvent && (
              <div className="mb-5 rounded-xl bg-surface-container px-4 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-outline">Uploaded By</p>
                <p className="mt-1 text-sm font-medium text-on-surface">{getActivityActor(uploadedEvent)}</p>
                <p className="mt-0.5 text-xs text-outline">{formatActivityTime(uploadedEvent.created_at)}</p>
              </div>
            )}

            <div className="space-y-2">
              {canEditDetails && (
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={openCandidateEditModal}
                    className="w-full bg-surface-container text-on-surface py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 hover:bg-surface-container-high transition-colors">
                    <Icon name="edit" className="text-sm" />Edit Candidate
                  </button>
                  <button onClick={openApplicationEditModal}
                    className="w-full bg-surface-container text-on-surface py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 hover:bg-surface-container-high transition-colors">
                    <Icon name="edit_note" className="text-sm" />Edit Application
                  </button>
                </div>
              )}
              {canEditDetails && (
                <button onClick={openCallModal}
                  className="w-full gradient-cta text-white py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2">
                  <Icon name="call" className="text-sm" />Trigger AI Call
                </button>
              )}
              <div className="flex items-center justify-between px-2 pt-1">
                <span className="text-[11px] font-medium text-outline">
                  Attempts used: {app.ai_call_attempts || 0}/{app.ai_call_attempt_limit || 2}
                </span>
                <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full ${latestAiStatus.pill}`}>
                  {latestAiStatus.label}
                </span>
              </div>
              {canEditDetails && (
                <>
                  <button onClick={() => setAdvanceModal(true)}
                    className="w-full bg-surface-container text-on-surface py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 hover:bg-surface-container-high transition-colors">
                    <Icon name="arrow_forward" className="text-sm" />Advance Stage
                  </button>
                  <button onClick={() => { setHumanCallModal(true); setHumanCallError('') }}
                    className="w-full bg-surface-container text-on-surface py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 hover:bg-surface-container-high transition-colors">
                    <Icon name="person_raised_hand" className="text-sm" />Log Human Call
                  </button>
                </>
              )}
              {canEditDetails && candidate.do_not_call ? (
                <span className="block text-center text-xs font-bold text-error py-1">DO NOT CALL</span>
              ) : canEditDetails ? (
                <button onClick={() => api.patch(`/candidates/${candidate.id}`, { do_not_call: true }).then(() => refreshApplication())}
                  className="w-full text-error py-2 rounded-xl text-xs font-medium hover:bg-error-container/20 transition-colors">
                  Mark Do Not Call
                </button>
              ) : null}
            </div>
          </div>

          {/* Recording link — from most recent answered call */}
          {(() => {
            const recUrl =
              callLogs.find(cl => cl.parsed_fields?.recordingUrl)?.parsed_fields?.recordingUrl ||
              callLogs.flatMap(cl => Array.isArray(cl.parsed_fields?.attempts) ? cl.parsed_fields.attempts : []).find(attempt => attempt.recordingUrl)?.recordingUrl ||
              aiFields.recordingUrl ||
              aiFields.RecordingUrl ||
              aiFields.recordingURL ||
              aiFields.RecordingURL
            if (!recUrl) return null
            return (
              <div className="bg-surface-container-lowest rounded-2xl signature-glow px-6 py-4">
                <h4 className="font-headline font-bold text-xs uppercase tracking-wider text-outline mb-3">Last Recording</h4>
                <a href={recUrl} target="_blank" rel="noreferrer"
                  className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:underline">
                  <Icon name="play_circle" className="text-base" />Listen to recording
                </a>
              </div>
            )
          })()}

          {/* HR Final Screening Status */}
          {(() => {
            const hrStatus = computeHrFinalStatus(aiFields, callLogs)
            const displayStatus = hrStatus?.status
            if (!displayStatus && !canEditDetails) return null
            const meta = displayStatus ? getHrStatusMeta(displayStatus) : null

            return (
              <div className={`rounded-2xl border p-5 ${meta ? `${meta.bg} ${meta.border}` : 'bg-surface-container-lowest border-outline-variant/20'}`}>
                <div className="flex items-center justify-between mb-3">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-outline">AI Screening Result</p>
                  {canEditDetails && !editingHrStatus && (
                    <button onClick={() => setEditingHrStatus(true)} className="text-outline hover:text-on-surface transition-colors">
                      <span className="material-symbols-outlined text-sm">edit</span>
                    </button>
                  )}
                  {editingHrStatus && (
                    <button onClick={() => setEditingHrStatus(false)} className="text-outline hover:text-on-surface transition-colors">
                      <span className="material-symbols-outlined text-sm">close</span>
                    </button>
                  )}
                </div>

                {editingHrStatus ? (
                  <div className="space-y-2">
                    <p className="text-[11px] text-outline mb-2">Select status to override:</p>
                    <div className="grid grid-cols-1 gap-1.5">
                      {MANUAL_STATUS_OPTIONS.map((s) => {
                        const m = HR_STATUS_META[s]
                        if (!m) return null
                        const isActive = displayStatus === s
                        return (
                          <button
                            key={s}
                            disabled={hrStatusSaving}
                            onClick={() => saveHrStatus(s)}
                            className={`flex items-center gap-2 px-3 py-2 rounded-xl text-left text-[12px] font-semibold transition-colors border ${
                              isActive
                                ? `${m.bg} ${m.border} ${m.labelColor}`
                                : 'bg-surface-container border-outline-variant/20 text-on-surface hover:bg-surface-container-high'
                            }`}
                          >
                            <span className={`material-symbols-outlined text-sm ${isActive ? m.iconColor : 'text-outline'}`}>{m.icon}</span>
                            {m.label}
                            {isActive && <span className="ml-auto text-[10px] opacity-60">current</span>}
                          </button>
                        )
                      })}
                      {hrStatus?.isManual && (
                        <button
                          disabled={hrStatusSaving}
                          onClick={() => saveHrStatus(null)}
                          className="flex items-center gap-2 px-3 py-2 rounded-xl text-left text-[12px] font-semibold text-error hover:bg-error-container/20 transition-colors border border-outline-variant/20"
                        >
                          <span className="material-symbols-outlined text-sm">refresh</span>
                          Reset to AI computed
                        </button>
                      )}
                    </div>
                  </div>
                ) : meta ? (
                  <>
                    <div className="flex items-center gap-2.5">
                      <span className={`material-symbols-outlined text-2xl ${meta.iconColor}`}>{meta.icon}</span>
                      <span className={`text-base font-bold ${meta.labelColor}`}>{meta.label}</span>
                      {hrStatus?.isManual && (
                        <span className="ml-auto text-[10px] font-semibold bg-surface-container text-outline px-2 py-0.5 rounded-full">manual</span>
                      )}
                    </div>
                    {displayStatus === 'not_shortlisted' && hrStatus.failedFields?.length > 0 && (
                      <div className="mt-3">
                        <p className="text-[11px] font-semibold text-outline mb-1.5">Failed criteria:</p>
                        <div className="flex flex-wrap gap-1.5">
                          {hrStatus.failedFields.map((f) => (
                            <span key={f} className="text-[10px] font-semibold bg-red-100 text-red-700 px-2 py-0.5 rounded-full">
                              {f.replace(/_/g, ' ')}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {displayStatus === 'callback_requested' && hrStatus.preferredDate && (
                      <div className="mt-3 flex items-start gap-2">
                        <span className="material-symbols-outlined text-sm text-cyan-600 mt-0.5">event</span>
                        <div>
                          <p className="text-[11px] font-semibold text-outline">Preferred callback time</p>
                          <p className="text-xs font-semibold text-cyan-700 mt-0.5">{hrStatus.preferredDate}</p>
                        </div>
                      </div>
                    )}
                    {displayStatus === 'low_engagement' && <p className="text-xs text-amber-700 mt-2">Call ended in under 15 seconds.</p>}
                    {displayStatus === 'no_response' && <p className="text-xs text-slate-500 mt-2">Candidate did not answer the call.</p>}
                    {displayStatus === 'incomplete_call' && <p className="text-xs text-amber-700 mt-2">The screening call did not complete fully.</p>}
                    {displayStatus === 'confirmation_pending' && <p className="text-xs text-blue-700 mt-2">Candidate&apos;s response is pending confirmation.</p>}
                  </>
                ) : (
                  <p className="text-[12px] text-outline italic">No result yet — set manually if needed.</p>
                )}
              </div>
            )
          })()}

          {/* AI fields */}
            {Object.keys(aiFields).length > 0 && (() => {
              const SKIP_KEYS = new Set([
              '_hr_final_status',
              'transcript', 'Transcript',
              'callDirection', 'CallDirection',
              'customerNumber', 'CustomerNumber',
              'botNumber', 'BotNumber',
              'agentName', 'AgentName',
              'attempts',
              'vendor_call_ids',
              'latest_attempt_key',
              'latest_attempt_outcome',
              'recordingUrl', 'RecordingUrl', 'recordingURL',
            ])
            const visibleEntries = Object.entries(aiFields).filter(([k, v]) =>
              !SKIP_KEYS.has(k) &&
              !k.startsWith('_') &&
              !isPreferredCallDateKey(k) &&
              v !== null &&
              v !== undefined &&
              v !== '' &&
              !Array.isArray(v) &&
              typeof v !== 'object'
            )
            if (!visibleEntries.length) return null
            return (
              <div className="bg-surface-container-lowest rounded-2xl signature-glow p-6">
                <h4 className="font-headline font-bold text-xs uppercase tracking-wider text-outline mb-4">AI Gathered Fields</h4>
                {visibleEntries.map(([k, v]) => {
                  const label = k.replace(/_/g, ' ').replace(/([A-Z])/g, ' $1').trim()
                  const isDuration = k === 'duration' || k === 'Duration'
                  const raw = String(v).trim().toLowerCase()
                  const isTruthy = ['true', 'yes', 'y'].includes(raw)
                  const isFalsy = ['false', 'no', 'n'].includes(raw)
                  let display
                  if (isDuration) {
                    const s = parseInt(v)
                    display = isNaN(s) ? String(v) : `${Math.floor(s/60)}m ${s%60}s`
                  } else {
                    display = String(v)
                  }
                  return (
                    <div key={k} className="flex justify-between items-start gap-3 py-2.5 border-b border-outline-variant/10 last:border-0">
                      <span className="text-xs font-medium text-outline capitalize shrink-0">{label}</span>
                      {(isTruthy || isFalsy) ? (
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${isTruthy ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                          {isTruthy ? 'Yes' : 'No'}
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-on-surface text-right">{display}</span>
                      )}
                    </div>
                  )
                })}
              </div>
            )
          })()}
        </div>

        {/* Right: tabs */}
        <div className="col-span-12 lg:col-span-8 space-y-5">
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {[
              { icon: 'call',         label: 'AI Calls',     value: `${app.ai_call_attempts || 0}/${app.ai_call_attempt_limit || 2}` },
              { icon: 'assignment',   label: 'Stage Changes', value: stageHistory.length  },
              { icon: 'event_repeat', label: 'Follow Ups',    value: displayedFollowUps.length },
              { icon: 'calendar_month', label: 'Interviews', value: interviews.length },
            ].map(({ icon, label, value, bg = 'bg-surface-container-lowest' }) => (
              <div key={label} className={`${bg} p-5 rounded-xl signature-glow`}>
                <Icon name={icon} className="text-primary text-sm" />
                <div className="text-3xl font-bold font-headline mt-3 text-on-surface">{value}</div>
                <div className="text-xs text-on-surface-variant uppercase tracking-widest mt-1">{label}</div>
              </div>
            ))}
          </div>

          <div className="bg-surface-container-lowest rounded-2xl signature-glow overflow-hidden">
            <div className="flex border-b border-outline-variant/10 overflow-x-auto no-scrollbar">
              {[
                { id: 'timeline',  label: 'Timeline',    icon: 'timeline'    },
                { id: 'calls',     label: 'Call Logs',   icon: 'call'        },
                { id: 'interviews', label: 'Interviews', icon: 'calendar_month' },
                { id: 'emails',    label: 'Emails',      icon: 'mail'        },
                { id: 'activity',  label: 'Activity',    icon: 'history'     },
                { id: 'feedback',  label: 'Feedback',    icon: 'rate_review' },
                { id: 'followups', label: 'Follow Ups',  icon: 'event_repeat'},
              ].map(({ id, label, icon }) => (
                <button key={id} onClick={() => setActiveTab(id)}
                  className={`flex items-center gap-2 px-5 py-4 text-sm font-semibold whitespace-nowrap transition-colors border-b-2 ${activeTab === id ? 'border-primary text-primary' : 'border-transparent text-outline hover:text-on-surface'}`}>
                  <Icon name={icon} className="text-sm" />{label}
                </button>
              ))}
            </div>

            <div className="p-6">
              {/* Timeline */}
              {activeTab === 'timeline' && (
                <div className="space-y-1">
                  {stageHistory.length === 0 && <p className="text-sm text-outline">No history yet.</p>}
                  {[...stageHistory].reverse().map((sh, i) => (
                    <div key={sh.id} className="flex gap-4">
                      <div className="flex flex-col items-center">
                        <div className="w-8 h-8 rounded-full bg-primary-fixed flex items-center justify-center shrink-0">
                          <Icon name="swap_horiz" className="text-primary text-sm" />
                        </div>
                        {i < stageHistory.length - 1 && <div className="w-0.5 flex-1 bg-outline-variant/30 my-1" />}
                      </div>
                      <div className="pb-6">
                        <p className="text-sm font-semibold text-on-surface">
                          {sh.from_stage ? `${STAGE_META[sh.from_stage]?.label || sh.from_stage} → ` : ''}
                          {getStageMeta(sh.to_stage, { reason: sh.reason }).label}
                        </p>
                        {sh.reason && <p className="text-xs text-outline mt-0.5">{sh.reason}</p>}
                        <p className="text-[10px] text-outline mt-1">{new Date(sh.changed_at).toLocaleString()}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Call logs */}
              {activeTab === 'calls' && (
                <div className="space-y-4">
                  {repairCallError && (
                    <div className="bg-red-50 text-red-600 text-[12.5px] font-medium px-3.5 py-2.5 rounded-xl border border-red-100">
                      {repairCallError}
                    </div>
                  )}
                  {(() => {
                    const now = Date.now()
                    const STALE_MS = 5 * 60 * 1000 // 5 minutes
                    const inFlight = callLogs.filter((cl) => CALLING_OUTCOMES.has(String(cl.outcome || '').toLowerCase()))
                    if (!inFlight.length) return null
                    const stale = inFlight.filter((cl) => cl.called_at && (now - new Date(cl.called_at).getTime()) > STALE_MS)
                    const fresh = inFlight.filter((cl) => !cl.called_at || (now - new Date(cl.called_at).getTime()) <= STALE_MS)
                    return (
                      <>
                        {fresh.length > 0 && (
                          <div className="flex items-center justify-between gap-3 bg-blue-50 border border-blue-100 rounded-xl px-4 py-2.5">
                            <div className="flex items-center gap-2 text-[12.5px] text-blue-800">
                              <div className="w-3 h-3 border-2 border-blue-400 border-t-blue-700 rounded-full animate-spin shrink-0" />
                              <span><strong>{fresh.length}</strong> call{fresh.length === 1 ? '' : 's'} in progress — auto-refreshing every 15 s</span>
                            </div>
                            <button onClick={refreshApplication} className="text-[11px] font-semibold text-blue-700 hover:text-blue-900 flex items-center gap-1 shrink-0">
                              <Icon name="refresh" className="text-sm" />Refresh now
                            </button>
                          </div>
                        )}
                        {stale.length > 0 && (
                          <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 space-y-1.5">
                            <div className="flex items-center gap-2 text-[12.5px] font-semibold text-amber-800">
                              <Icon name="warning" className="text-sm text-amber-600" />
                              {stale.length} call{stale.length === 1 ? '' : 's'} stuck — webhook did not deliver results
                            </div>
                            <p className="text-[12px] text-amber-700 leading-snug">
                              The call completed on the vendor side but the ATS never received the result. Use <strong>Repair log</strong> on each stuck entry below to fetch the data manually.
                            </p>
                          </div>
                        )}
                      </>
                    )
                  })()}
                  {(() => {
                    const hasTranscriptInLogs = callLogs.some((cl) => {
                      const transcript = cl.parsed_fields?.transcript
                      return (Array.isArray(transcript) && transcript.length > 0) || typeof transcript === 'string'
                    })
                    if (hasTranscriptInLogs) return null

                    const fallbackTranscript =
                      aiFields.transcript ||
                      aiFields.Transcript ||
                      null

                    const fallbackTurns = Array.isArray(fallbackTranscript) ? fallbackTranscript : null
                    const fallbackText = typeof fallbackTranscript === 'string' ? fallbackTranscript : null

                    if (!fallbackTurns && !fallbackText) return null

                    return (
                      <div className="bg-surface-container rounded-xl overflow-hidden">
                        <div className="p-4 flex items-start gap-4">
                          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-blue-50">
                            <Icon name="article" className="text-sm text-blue-600" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold text-on-surface">Latest Transcript</span>
                              <span className="text-[10px] font-bold uppercase bg-surface-container-high text-outline px-2 py-0.5 rounded-full">fallback</span>
                            </div>
                            <p className="text-xs text-outline mt-1">Recovered from application AI fields.</p>
                          </div>
                        </div>

                        {fallbackTurns && (
                          <details className="border-t border-outline-variant/10" open>
                            <summary className="px-4 py-2.5 text-xs font-semibold text-outline cursor-pointer hover:bg-surface-container-low select-none">
                              View transcript ({fallbackTurns.length} turns)
                            </summary>
                            <div className="px-4 pb-4 pt-2 space-y-2 max-h-72 overflow-y-auto">
                              {fallbackTurns.map((turn, i) => {
                                if (turn.assistant) return (
                                  <div key={i} className="flex gap-2">
                                    <span className="text-[10px] font-bold text-primary shrink-0 mt-0.5 w-14">Agent</span>
                                    <p className="text-xs text-on-surface leading-relaxed">{turn.assistant}</p>
                                  </div>
                                )
                                if (turn.user) return (
                                  <div key={i} className="flex gap-2">
                                    <span className="text-[10px] font-bold text-secondary shrink-0 mt-0.5 w-14">Candidate</span>
                                    <p className="text-xs text-on-surface-variant leading-relaxed">{turn.user}</p>
                                  </div>
                                )
                                return null
                              })}
                            </div>
                          </details>
                        )}

                        {!fallbackTurns && fallbackText && (
                          <details className="border-t border-outline-variant/10" open>
                            <summary className="px-4 py-2.5 text-xs font-semibold text-outline cursor-pointer hover:bg-surface-container-low select-none">
                              View transcript
                            </summary>
                            <div className="px-4 pb-4 pt-2 max-h-72 overflow-y-auto">
                              <p className="text-xs text-on-surface leading-relaxed whitespace-pre-wrap">{fallbackText}</p>
                            </div>
                          </details>
                        )}
                      </div>
                    )
                  })()}
                  {callLogs.length === 0 && <p className="text-sm text-outline py-4">No calls recorded.</p>}
                  {callLogs.map(cl => {
                    const transcript = cl.parsed_fields?.transcript
                    const turns = Array.isArray(transcript) ? transcript : null          // Subverse
                    const transcriptText = typeof transcript === 'string' ? transcript : null  // Bolna
                    const attempts = Array.isArray(cl.parsed_fields?.attempts) ? cl.parsed_fields.attempts : []
                    const latestAttemptWithDuration = [...attempts].reverse().find((attempt) => attempt?.duration)
                    const duration = cl.parsed_fields?.duration || latestAttemptWithDuration?.duration || attempts[attempts.length - 1]?.duration
                    const isNotPickedOutcome = ['no_answer', 'busy', 'failed'].includes(String(cl.outcome || '').toLowerCase())
                    const hasConversationData = !!(cl.summary || turns?.length || transcriptText?.trim())
                    // Bolna sometimes reports no_answer even when the candidate spoke.
                    // Detect this conflict: outcome says unreachable but transcript/summary exists.
                    const isOutcomeConflict = isNotPickedOutcome && hasConversationData
                    const statusMeta = formatCallOutcome(cl.outcome)
                    const isPositive = cl.outcome === 'answered' || isOutcomeConflict
                    const isProgress = ['triggered', 'placed', 'queued', 'ringing'].includes(cl.outcome)
                    const isStale = isProgress && cl.called_at && (Date.now() - new Date(cl.called_at).getTime()) > 5 * 60 * 1000
                    const iconBg = isStale ? 'bg-amber-100' : isOutcomeConflict ? 'bg-violet-50' : isPositive ? 'bg-green-100' : isProgress ? 'bg-blue-50' : isNotPickedOutcome ? 'bg-amber-100' : 'bg-error-container'
                    const iconColor = isStale ? 'text-amber-700' : isOutcomeConflict ? 'text-violet-600' : isPositive ? 'text-green-700' : isProgress ? 'text-blue-700' : isNotPickedOutcome ? 'text-amber-700' : 'text-on-error-container'
                    return (
                    <div key={cl.id} className={`rounded-xl overflow-hidden ${isStale ? 'bg-amber-50 border border-amber-200' : 'bg-surface-container'}`}>
                      <div className="p-4 flex items-start gap-4">
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}>
                          <Icon name={statusMeta.icon} className={`text-sm ${iconColor}`} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-on-surface capitalize">{cl.call_type === 'human' ? 'Human Call' : (cl.vendor || 'AI')}</span>
                            <span className="text-[10px] font-bold uppercase bg-surface-container-high text-outline px-2 py-0.5 rounded-full">{cl.call_type}</span>
                            {formatDuration(duration) && <span className="text-[10px] text-outline">{formatDuration(duration)}</span>}
                            {attempts.length > 1 && (
                              <span className="text-[10px] font-semibold bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">
                                {attempts.length} vendor tries
                              </span>
                            )}
                            {(() => {
                              if (cl.outcome !== 'answered') return null
                              const pf = cl.parsed_fields || {}
                              const rawC = pf.Is_Completed ?? pf.is_completed ?? null
                              const isTrue = ['true','yes','y','1'].includes(String(rawC ?? '').toLowerCase())
                              const isFalse = ['false','no','n','0'].includes(String(rawC ?? '').toLowerCase())
                              if (isTrue) return (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-green-700 bg-green-100 px-2 py-0.5 rounded-full">
                                  <Icon name="task_alt" className="text-xs" />Call Completed
                                </span>
                              )
                              if (isFalse) return (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-600 bg-red-100 px-2 py-0.5 rounded-full">
                                  <Icon name="call_end" className="text-xs" />Call Disconnected
                                </span>
                              )
                              return null
                            })()}
                          </div>
                          <p className="text-xs text-outline mt-1">{new Date(cl.called_at).toLocaleString()}</p>
                          {cl.hr_screening_status && (
                            <span className="inline-block mt-1.5 text-[10px] font-semibold bg-tertiary-fixed/60 text-tertiary px-2 py-0.5 rounded-full capitalize">
                              {cl.hr_screening_status.replace(/_/g, ' ')}
                            </span>
                          )}
                          {(() => {
                            const text = cl.remarks || cl.summary
                            if (!text) return null
                            const isLong = text.length > 160
                            if (isLong) return (
                              <details className="mt-2">
                                <summary className="text-xs font-semibold text-outline cursor-pointer hover:text-on-surface select-none">View summary</summary>
                                <p className="text-xs text-on-surface mt-1.5 leading-relaxed">{text}</p>
                              </details>
                            )
                            return <p className="text-xs text-on-surface mt-1.5 leading-relaxed">{text}</p>
                          })()}
                          {(() => {
                            const pf = cl.parsed_fields || {}
                            const SKIP = new Set(['transcript','Transcript','recordingUrl','RecordingUrl','recordingURL','duration','Duration','attempts','callDirection','customerNumber','botNumber','agentName','vendor_call_ids','latest_attempt_key','latest_attempt_outcome'])
                            const QUES_SUFFIXES = ['_objective','_subjective','_validation','_confidence','_confidence_label','_reasoning_objective','_reasoning_subjective']
                            const assessKeys = Object.keys(pf).filter((k) => {
                              if (SKIP.has(k)) return false
                              if (k.startsWith('_')) return false
                              const nk = k.toLowerCase().replace(/[^a-z0-9]+/g,'_')
                              return typeof pf[k] !== 'object' && pf[k] !== null && pf[k] !== '' && !QUES_SUFFIXES.some((s) => nk.endsWith(s))
                            })
                            if (!assessKeys.length) return null
                            return (
                              <details className="mt-2">
                                <summary className="text-[11px] font-semibold text-outline cursor-pointer hover:text-on-surface select-none">
                                  Call assessment ({assessKeys.length} fields)
                                </summary>
                                <div className="mt-1.5 rounded-lg overflow-hidden border border-outline-variant/15">
                                  {assessKeys.map((k, i) => {
                                    const raw = String(pf[k] ?? '').trim().toLowerCase()
                                    const isTrue = ['true','yes','y','1'].includes(raw)
                                    const isFalse = ['false','no','n','0'].includes(raw)
                                    return (
                                      <div key={k} className={`flex items-start justify-between gap-3 px-3 py-1.5 text-[11px] ${i % 2 === 0 ? 'bg-surface-container/40' : ''}`}>
                                        <span className="text-outline capitalize shrink-0 w-[45%] leading-snug">{k.replace(/_/g,' ')}</span>
                                        {(isTrue || isFalse) ? (
                                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${isTrue ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                                            {isTrue ? 'Yes' : 'No'}
                                          </span>
                                        ) : (
                                          <span className="font-medium text-on-surface text-right break-words min-w-0 w-[55%] leading-snug">{String(pf[k])}</span>
                                        )}
                                      </div>
                                    )
                                  })}
                                </div>
                              </details>
                            )
                          })()}
                        </div>
                        <div className="flex flex-col items-end gap-2 shrink-0">
                          {statusMeta.label && (
                            <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full ${
                              isStale ? 'bg-amber-100 text-amber-700'
                              : isOutcomeConflict ? 'bg-violet-100 text-violet-700'
                              : statusMeta.pill
                            }`}>
                              {isStale ? 'Stuck' : isOutcomeConflict ? 'Partial Call' : statusMeta.label}
                            </span>
                          )}
                          {isOutcomeConflict && (
                            <span className="text-[10px] text-violet-600 font-medium text-right leading-snug max-w-[120px]">
                              Vendor reported not picked but transcript exists
                            </span>
                          )}
                          {canRepairCalls && ['subverse', 'bolna'].includes(cl.vendor) && (
                            isStale ? (
                              <button
                                onClick={() => repairCallLog(cl.id)}
                                disabled={repairingCallLogId === cl.id}
                                className="flex items-center gap-1 text-[11px] font-semibold bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1.5 rounded-lg disabled:opacity-50 transition-colors"
                              >
                                <Icon name="build_circle" className="text-sm" />
                                {repairingCallLogId === cl.id ? 'Repairing...' : 'Repair log'}
                              </button>
                            ) : (
                              <button
                                onClick={() => repairCallLog(cl.id)}
                                disabled={repairingCallLogId === cl.id}
                                className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 disabled:opacity-50"
                              >
                                {repairingCallLogId === cl.id ? 'Repairing...' : 'Repair log'}
                              </button>
                            )
                          )}
                        </div>
                      </div>
                      {/* Subverse: array of {assistant, user} turns */}
                      {turns && turns.length > 0 && (
                        <details className="border-t border-outline-variant/10">
                          <summary className="px-4 py-2.5 text-xs font-semibold text-outline cursor-pointer hover:bg-surface-container-low select-none">
                            View transcript ({turns.length} turns)
                          </summary>
                          <div className="px-4 pb-4 pt-2 space-y-2 max-h-72 overflow-y-auto">
                            {turns.map((turn, i) => {
                              if (turn.assistant) return (
                                <div key={i} className="flex gap-2">
                                  <span className="text-[10px] font-bold text-primary shrink-0 mt-0.5 w-14">Agent</span>
                                  <p className="text-xs text-on-surface leading-relaxed">{turn.assistant}</p>
                                </div>
                              )
                              if (turn.user) return (
                                <div key={i} className="flex gap-2">
                                  <span className="text-[10px] font-bold text-secondary shrink-0 mt-0.5 w-14">Candidate</span>
                                  <p className="text-xs text-on-surface-variant leading-relaxed">{turn.user}</p>
                                </div>
                              )
                              return null
                            })}
                          </div>
                        </details>
                      )}
                      {/* Bolna: plain string transcript */}
                      {!turns && transcriptText && (
                        <details className="border-t border-outline-variant/10">
                          <summary className="px-4 py-2.5 text-xs font-semibold text-outline cursor-pointer hover:bg-surface-container-low select-none">
                            View transcript
                          </summary>
                          <div className="px-4 pb-4 pt-2 max-h-72 overflow-y-auto">
                            <p className="text-xs text-on-surface leading-relaxed whitespace-pre-wrap">{transcriptText}</p>
                          </div>
                        </details>
                      )}
                      {attempts.length > 0 && (
                        <details className="border-t border-outline-variant/10">
                          <summary className="px-4 py-2.5 text-xs font-semibold text-outline cursor-pointer hover:bg-surface-container-low select-none">
                            Vendor retry attempts ({attempts.length})
                          </summary>
                          <div className="px-4 pb-4 pt-2 space-y-3">
                            {attempts.map((attempt, index) => {
                              const attemptStatus = formatCallOutcome(attempt.outcome)
                              const attemptDuration = formatDuration(attempt.duration)
                              const attemptTranscript = attempt.transcript
                              const attemptTurns = Array.isArray(attemptTranscript) ? attemptTranscript : null
                              const attemptText = typeof attemptTranscript === 'string' ? attemptTranscript : null
                              return (
                                <div key={attempt.attempt_key || `${cl.id}-${index}`} className="rounded-xl bg-surface-container-low px-3.5 py-3">
                                  <div className="flex items-start justify-between gap-3">
                                    <div>
                                      <p className="text-xs font-semibold text-on-surface">
                                        Attempt {attempt.attempt_number || index + 1}
                                      </p>
                                      <p className="text-[11px] text-outline mt-0.5">
                                        {attempt.timestamp ? new Date(attempt.timestamp).toLocaleString() : 'Timestamp unavailable'}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-2 flex-wrap justify-end">
                                      {attemptDuration && (
                                        <span className="text-[10px] text-outline">{attemptDuration}</span>
                                      )}
                                      <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full ${attemptStatus.pill}`}>
                                        {attemptStatus.label}
                                      </span>
                                    </div>
                                  </div>

                                  {attempt.summary && (
                                    <p className="text-xs text-on-surface mt-2 leading-relaxed">{attempt.summary}</p>
                                  )}

                                  {attempt.recordingUrl && (
                                    <a
                                      href={attempt.recordingUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary hover:underline mt-2"
                                    >
                                      <Icon name="play_circle" className="text-sm" />Recording
                                    </a>
                                  )}

                                  {attemptTurns && attemptTurns.length > 0 && (
                                    <details className="mt-2">
                                      <summary className="text-[11px] font-semibold text-outline cursor-pointer hover:text-on-surface">
                                        View transcript ({attemptTurns.length} turns)
                                      </summary>
                                      <div className="mt-2 space-y-2 max-h-56 overflow-y-auto">
                                        {attemptTurns.map((turn, turnIndex) => {
                                          if (turn.assistant) return (
                                            <div key={turnIndex} className="flex gap-2">
                                              <span className="text-[10px] font-bold text-primary shrink-0 mt-0.5 w-14">Agent</span>
                                              <p className="text-xs text-on-surface leading-relaxed">{turn.assistant}</p>
                                            </div>
                                          )
                                          if (turn.user) return (
                                            <div key={turnIndex} className="flex gap-2">
                                              <span className="text-[10px] font-bold text-secondary shrink-0 mt-0.5 w-14">Candidate</span>
                                              <p className="text-xs text-on-surface-variant leading-relaxed">{turn.user}</p>
                                            </div>
                                          )
                                          return null
                                        })}
                                      </div>
                                    </details>
                                  )}

                                  {!attemptTurns && attemptText && (
                                    <details className="mt-2">
                                      <summary className="text-[11px] font-semibold text-outline cursor-pointer hover:text-on-surface">
                                        View transcript
                                      </summary>
                                      <div className="mt-2 max-h-56 overflow-y-auto">
                                        <p className="text-xs text-on-surface leading-relaxed whitespace-pre-wrap">{attemptText}</p>
                                      </div>
                                    </details>
                                  )}

                                  {Array.isArray(attempt.events) && attempt.events.length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                      {attempt.events.map((event, eventIndex) => (
                                        <span key={`${attempt.attempt_key || index}-${eventIndex}`} className="text-[10px] font-medium bg-white text-outline px-2 py-1 rounded-full border border-outline-variant/10">
                                          {event.name || 'event'}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        </details>
                      )}
                    </div>
                    )
                  })}
                </div>
              )}

              {activeTab === 'interviews' && (
                <div className="space-y-4">
                  {interviewError && <div className="text-xs text-error bg-error-container/30 px-3 py-2 rounded-lg">{interviewError}</div>}
                  {canScheduleInterview && (
                    <button
                      onClick={openScheduleModal}
                      className="w-full flex items-center justify-center gap-2 py-2.5 border-2 border-dashed border-outline-variant/40 rounded-xl text-sm font-semibold text-outline hover:border-primary hover:text-primary transition-colors"
                    >
                      <Icon name="add" className="text-sm" />Schedule Interview
                    </button>
                  )}

                  {interviewsLoading ? (
                    <p className="text-sm text-outline">Loading interviews...</p>
                  ) : interviews.length === 0 ? (
                    <div className="py-8 text-center">
                      <Icon name="calendar_month" className="text-4xl text-outline mb-3" />
                      <p className="text-sm text-outline">No interviews scheduled yet.</p>
                    </div>
                  ) : (
                    interviews.map((interview) => (
                      <div key={interview.id} className="p-5 bg-surface-container rounded-xl">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-bold text-on-surface">{String(interview.round || '').toUpperCase()} Interview</p>
                            <p className="text-xs text-outline mt-1">
                              {new Date(interview.scheduled_at).toLocaleString()} · {interview.duration_minutes} mins
                            </p>
                            <p className="text-xs text-outline mt-1">Interviewer: {interview.interviewer?.name || interview.interviewer_email}</p>
                            {interview.google_meet_url && (
                              <a href={interview.google_meet_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:underline mt-2">
                                <Icon name="videocam" className="text-sm" />Open Google Meet
                              </a>
                            )}
                          </div>
                          <span className="text-[10px] font-bold uppercase px-2 py-1 rounded-full bg-primary-fixed text-primary">
                            {interview.status}
                          </span>
                        </div>
                        {interview.notes && <p className="text-xs text-on-surface mt-3 whitespace-pre-wrap">{interview.notes}</p>}
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'emails' && (
                <div className="space-y-4">
                  {emailError && <div className="text-xs text-error bg-error-container/30 px-3 py-2 rounded-lg">{emailError}</div>}

                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-on-surface">Candidate Email Timeline</p>
                      <p className="text-xs text-outline mt-1">Sync Gmail replies and send candidate-facing updates from here.</p>
                    </div>
                    {canManageEmails && (
                      <button onClick={syncEmails} disabled={emailSyncing} className="app-button-secondary px-3 py-2 text-xs">
                        <Icon name="sync" className="text-sm" />
                        {emailSyncing ? 'Syncing...' : 'Sync Gmail'}
                      </button>
                    )}
                  </div>

                  {notificationEvents.length > 0 && (
                    <div className="rounded-xl bg-surface-container p-4 space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-outline">Milestone Notifications</p>
                      {notificationEvents.slice().reverse().slice(0, 5).map((event) => (
                        <div key={event.id} className="flex items-center justify-between gap-3 text-xs">
                          <div>
                            <p className="font-semibold text-on-surface">{String(event.notification_type || '').replace(/_/g, ' ')}</p>
                            <p className="text-outline">{event.recipient_email || 'No recipient'}</p>
                          </div>
                          <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full ${
                            event.status === 'sent'
                              ? 'bg-green-100 text-green-700'
                              : event.status === 'failed'
                                ? 'bg-error-container text-on-error-container'
                                : 'bg-surface-container-high text-outline'
                          }`}>
                            {event.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {canManageEmails && (
                    <div className="rounded-xl bg-surface-container p-4 space-y-3">
                      <input
                        value={emailForm.subject}
                        onChange={(event) => setEmailForm((current) => ({ ...current, subject: event.target.value }))}
                        placeholder="Email subject"
                        className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none"
                      />
                      <textarea
                        value={emailForm.text}
                        onChange={(event) => setEmailForm((current) => ({ ...current, text: event.target.value }))}
                        rows={4}
                        placeholder="Write your email to the candidate..."
                        className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none resize-none"
                      />
                      <div className="flex justify-end">
                        <button onClick={sendEmail} disabled={emailSending || !candidate.email} className="app-button">
                          <Icon name="send" className="text-sm" />
                          {emailSending ? 'Sending...' : 'Send Email'}
                        </button>
                      </div>
                    </div>
                  )}

                  {emailsLoading ? (
                    <p className="text-sm text-outline">Loading emails...</p>
                  ) : emails.length === 0 ? (
                    <div className="py-8 text-center">
                      <Icon name="mail" className="text-4xl text-outline mb-3" />
                      <p className="text-sm text-outline">No emails synced yet.</p>
                    </div>
                  ) : (
                    emails.map((item) => (
                      <div key={item.id} className="p-4 bg-surface-container rounded-xl">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-sm font-semibold text-on-surface">{item.subject || '(No subject)'}</p>
                            <p className="text-xs text-outline mt-1">
                              {item.direction === 'outbound' ? 'Sent' : 'Received'} · {item.from_address || 'Unknown sender'}
                            </p>
                          </div>
                          <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full ${item.direction === 'outbound' ? 'bg-primary-fixed text-primary' : 'bg-secondary-fixed text-secondary'}`}>
                            {item.direction}
                          </span>
                        </div>
                        <p className="text-xs text-outline mt-1">
                          {new Date(item.received_at || item.sent_at || item.created_at).toLocaleString()}
                        </p>
                        <p className="text-sm text-on-surface mt-3 whitespace-pre-wrap">
                          {item.body_text || item.snippet || 'No preview available.'}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'activity' && (
                <div className="space-y-4">
                  {combinedAuditLogs.length === 0 && (
                    <div className="py-8 text-center">
                      <Icon name="history" className="text-4xl text-outline mb-3" />
                      <p className="text-sm text-outline">No activity logged yet.</p>
                    </div>
                  )}
                  {combinedAuditLogs.map((entry) => (
                    <div key={entry.id} className="p-4 bg-surface-container rounded-xl">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="text-sm font-semibold text-on-surface">{entry.summary}</p>
                            <span className="text-[10px] font-bold uppercase bg-surface-container-high text-outline px-2 py-0.5 rounded-full">
                              {entry.entity_type}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-outline">{getActivityActor(entry)}</p>
                        </div>
                        <p className="text-xs text-outline">{formatActivityTime(entry.created_at)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Feedback */}
              {activeTab === 'feedback' && (
                <div className="space-y-4">
                  {['r1','r2'].includes(app.current_stage) && (
                    <button onClick={() => { setFbModal(true); setFbError('') }}
                      className="w-full flex items-center justify-center gap-2 py-2.5 border-2 border-dashed border-outline-variant/40 rounded-xl text-sm font-semibold text-outline hover:border-primary hover:text-primary transition-colors">
                      <Icon name="add" className="text-sm" />Add {app.current_stage.toUpperCase()} Feedback
                    </button>
                  )}
                  {feedback.length === 0 && (
                    <div className="py-8 text-center">
                      <Icon name="rate_review" className="text-4xl text-outline mb-3" />
                      <p className="text-sm text-outline">No interview feedback yet.</p>
                    </div>
                  )}
                  {feedback.map(fb => {
                    const decisionColor = fb.recommendation === 'proceed'
                      ? 'bg-green-100 text-green-700'
                      : fb.recommendation === 'not_proceed'
                        ? 'bg-error-container text-on-error-container'
                        : 'bg-amber-100 text-amber-700'
                    const decisionLabel = fb.recommendation === 'proceed' ? 'Proceed'
                      : fb.recommendation === 'not_proceed' ? 'Not Proceed'
                      : fb.recommendation === 'on_hold' ? 'On Hold'
                      : fb.recommendation?.replace(/_/g, ' ') || '—'
                    return (
                      <div key={fb.id} className="p-5 bg-surface-container rounded-xl">
                        <div className="flex items-start justify-between gap-3 mb-3">
                          <div>
                            <p className="text-sm font-bold text-on-surface">{fb.interviewer_name}</p>
                            {fb.designation && <p className="text-xs text-outline mt-0.5">{fb.designation}</p>}
                            <p className="text-[10px] font-semibold text-outline uppercase tracking-wider mt-1">
                              {fb.round?.toUpperCase()} · {new Date(fb.submitted_at).toLocaleDateString()}
                            </p>
                          </div>
                          {fb.recommendation && (
                            <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full shrink-0 ${decisionColor}`}>
                              {decisionLabel}
                            </span>
                          )}
                        </div>
                        {fb.remarks && (
                          <details className="mt-2">
                            <summary className="text-xs font-semibold text-outline cursor-pointer hover:text-on-surface select-none">
                              View remarks
                            </summary>
                            <p className="text-xs text-on-surface mt-2 leading-relaxed whitespace-pre-wrap">{fb.remarks}</p>
                          </details>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}

              {/* Follow ups */}
              {activeTab === 'followups' && (
                <div className="space-y-4">
                  {displayedFollowUps.map(fu => (
                    <div key={fu.id} className="p-4 bg-surface-container rounded-xl flex items-center gap-4">
                      <div className="w-10 h-10 rounded-xl bg-tertiary-fixed flex items-center justify-center shrink-0">
                        <Icon name="event_repeat" className="text-tertiary text-sm" />
                      </div>
                      <div className="flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-on-surface capitalize">
                            {fu.isAiPreferredDate ? 'Preferred Callback' : fu.follow_up_type.replace('_', ' ')}
                          </p>
                          {fu.isAiPreferredDate && (
                            <span className="text-[10px] font-bold uppercase px-2 py-1 rounded-full bg-primary-fixed text-primary">
                              AI field
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-outline">
                          {fu.scheduled_at ? new Date(fu.scheduled_at).toLocaleString() : fu.rawDisplay}
                        </p>
                        {fu.notes && <p className="text-xs text-on-surface-variant mt-1">{fu.notes}</p>}
                      </div>
                      <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full ${fu.status === 'pending' ? 'bg-secondary-fixed text-secondary' : 'bg-surface-container-high text-outline'}`}>
                        {fu.status}
                      </span>
                    </div>
                  ))}
                  {displayedFollowUps.length === 0 && <p className="text-sm text-outline">No follow-ups scheduled.</p>}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {candidateEditModal && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-surface-container-lowest rounded-2xl p-8 w-full max-w-2xl signature-glow">
            <h3 className="font-headline font-bold text-xl mb-5">Edit Candidate Details</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-outline mb-1.5">Full Name</label>
                <input value={candidateEditForm.full_name} onChange={e => setCandidateEditForm((f) => ({ ...f, full_name: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Email</label>
                <input type="email" value={candidateEditForm.email} onChange={e => setCandidateEditForm((f) => ({ ...f, email: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Phone</label>
                <input value={candidateEditForm.phone} onChange={e => setCandidateEditForm((f) => ({ ...f, phone: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Source</label>
                <select value={candidateEditForm.source} onChange={e => setCandidateEditForm((f) => ({ ...f, source: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none">
                  {SOURCE_OPTIONS.map((source) => <option key={source} value={source}>{source}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Location</label>
                <input value={candidateEditForm.location} onChange={e => setCandidateEditForm((f) => ({ ...f, location: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Notice Period</label>
                <select value={candidateEditForm.notice_period} onChange={e => setCandidateEditForm((f) => ({ ...f, notice_period: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none">
                  {NOTICE_OPTIONS.map((option) => <option key={option || 'empty'} value={option}>{option || 'Not set'}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Resume URL</label>
                <input value={candidateEditForm.resume_url} onChange={e => setCandidateEditForm((f) => ({ ...f, resume_url: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none" />
              </div>
            </div>
            <div className="flex gap-3 justify-end mt-6">
              <button onClick={() => setCandidateEditModal(false)} className="px-4 py-2 text-sm font-semibold text-outline hover:bg-surface-container rounded-xl transition-colors">
                Cancel
              </button>
              <button onClick={saveCandidateDetails} disabled={candidateEditSaving} className="px-4 py-2 gradient-cta text-white text-sm font-semibold rounded-xl disabled:opacity-50">
                {candidateEditSaving ? 'Saving...' : 'Save Candidate'}
              </button>
            </div>
          </div>
        </div>
      )}

      {applicationEditModal && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-surface-container-lowest rounded-2xl p-8 w-full max-w-2xl signature-glow">
            <h3 className="font-headline font-bold text-xl mb-5">Edit Application Details</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Job Opening</label>
                <select value={applicationEditForm.job_opening_id} onChange={e => setApplicationEditForm((f) => ({ ...f, job_opening_id: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none">
                  <option value="">Select a job</option>
                  {jobOptions.map((job) => (
                    <option key={job.id} value={job.id}>{job.title}{job.department ? ` - ${job.department}` : ''}</option>
                  ))}
                </select>
              </div>
              {canAssignApplications && (
                <div>
                  <label className="block text-xs font-semibold text-outline mb-1.5">Assigned To</label>
                  <select value={applicationEditForm.assigned_to} onChange={e => setApplicationEditForm((f) => ({ ...f, assigned_to: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none">
                    <option value="">Unassigned</option>
                    {applicationUsers.map((person) => (
                      <option key={person.id} value={person.id}>{person.name} ({person.role})</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Screening Result</label>
                <select value={applicationEditForm.screening_result} onChange={e => setApplicationEditForm((f) => ({ ...f, screening_result: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none">
                  {SCREENING_OPTIONS.map((option) => <option key={option || 'empty'} value={option}>{option || 'Not set'}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-outline mb-1.5">Overall Feedback</label>
                <textarea value={applicationEditForm.overall_feedback} onChange={e => setApplicationEditForm((f) => ({ ...f, overall_feedback: e.target.value }))} rows={4} className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none resize-none" />
              </div>
            </div>
            <div className="flex gap-3 justify-end mt-6">
              <button onClick={() => setApplicationEditModal(false)} className="px-4 py-2 text-sm font-semibold text-outline hover:bg-surface-container rounded-xl transition-colors">
                Cancel
              </button>
              <button onClick={saveApplicationDetails} disabled={applicationEditSaving} className="px-4 py-2 gradient-cta text-white text-sm font-semibold rounded-xl disabled:opacity-50">
                {applicationEditSaving ? 'Saving...' : 'Save Application'}
              </button>
            </div>
          </div>
        </div>
      )}

      {scheduleModal && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-surface-container-lowest rounded-3xl p-8 w-full max-w-2xl signature-glow">
            <div className="flex items-center justify-between mb-6">
              <h3 className="font-headline font-bold text-xl">Schedule Interview</h3>
              <button onClick={() => setScheduleModal(false)} className="p-1.5 text-outline hover:text-on-surface rounded-lg transition-colors">
                <Icon name="close" className="text-sm" />
              </button>
            </div>

            <div className="space-y-5">
              <div className="rounded-3xl bg-gradient-to-br from-slate-900 via-slate-800 to-blue-800 p-5 text-white">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-white/65">Interview Pack</p>
                    <h4 className="mt-2 text-xl font-bold">{candidate.full_name || 'Candidate'}</h4>
                    <p className="mt-1 text-sm text-white/80">{app.job_openings?.title || 'Open role'}</p>
                  </div>
                  {candidate.resume_url && (
                    <a
                      href={candidate.resume_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 rounded-full bg-white/14 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20"
                    >
                      <Icon name="description" className="text-sm" />
                      Open CV
                    </a>
                  )}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {candidate.email && <span className="rounded-full bg-white/12 px-3 py-1 text-[11px] font-semibold text-white/85">{candidate.email}</span>}
                  {candidate.source && <span className="rounded-full bg-white/12 px-3 py-1 text-[11px] font-semibold text-white/85">Source: {candidate.source}</span>}
                  {candidate.notice_period && <span className="rounded-full bg-white/12 px-3 py-1 text-[11px] font-semibold text-white/85">Notice: {candidate.notice_period}</span>}
                  {candidate.location && <span className="rounded-full bg-white/12 px-3 py-1 text-[11px] font-semibold text-white/85">Location: {candidate.location}</span>}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-outline mb-1.5">Round</label>
                  <select value={scheduleForm.round} onChange={(e) => setScheduleForm((current) => ({ ...current, round: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-2xl text-sm py-3 px-3.5 outline-none">
                    <option value="r1">R1</option>
                    <option value="r2">R2</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-outline mb-1.5">Interviewer</label>
                  <select value={scheduleForm.interviewer_user_id} onChange={(e) => setScheduleForm((current) => ({ ...current, interviewer_user_id: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-2xl text-sm py-3 px-3.5 outline-none">
                    <option value="">Select interviewer...</option>
                    {interviewerOptions.map((option) => (
                      <option key={option.id} value={option.id}>{option.name} ({option.email})</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-outline mb-1.5">Date & Time</label>
                  <input type="datetime-local" value={scheduleForm.scheduled_at} onChange={(e) => setScheduleForm((current) => ({ ...current, scheduled_at: e.target.value }))} className="w-full bg-surface-container-low border-none rounded-2xl text-sm py-3 px-3.5 outline-none" />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-outline mb-1.5">Duration (minutes)</label>
                  <input type="number" min="15" step="15" value={scheduleForm.duration_minutes} onChange={(e) => setScheduleForm((current) => ({ ...current, duration_minutes: Number(e.target.value) || 30 }))} className="w-full bg-surface-container-low border-none rounded-2xl text-sm py-3 px-3.5 outline-none" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Notes</label>
                <textarea value={scheduleForm.notes} onChange={(e) => setScheduleForm((current) => ({ ...current, notes: e.target.value }))} rows={4} className="w-full bg-surface-container-low border-none rounded-2xl text-sm py-3 px-3.5 outline-none resize-none" placeholder="Agenda, focus areas, or interviewer notes..." />
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-400">Distribution</p>
                    <p className="mt-1 text-sm font-semibold text-slate-800">Invite and brief recipients</p>
                  </div>
                  <div className="rounded-full bg-blue-50 px-3 py-1 text-[11px] font-bold uppercase text-blue-700">
                    Auto synced
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {inviteRecipients.map((recipient) => (
                    <span key={recipient} className="rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm">
                      {recipient}
                    </span>
                  ))}
                  {!inviteRecipients.length && (
                    <span className="text-xs text-slate-500">Pick an interviewer to preview the full invite list.</span>
                  )}
                </div>

                <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="rounded-2xl bg-white p-3.5 shadow-sm">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">Calendar Invite</p>
                    <p className="mt-2 text-sm text-slate-700">Candidate, interviewer, and HR owner will all receive the Google Meet invite.</p>
                  </div>
                  <div className="rounded-2xl bg-white p-3.5 shadow-sm">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-400">Interviewer Brief</p>
                    <p className="mt-2 text-sm text-slate-700">Interviewer gets a clean summary with candidate overview, CV link, round, and meeting details.</p>
                  </div>
                </div>
              </div>

              {interviewError && <p className="text-xs text-error bg-error-container/30 px-3 py-2 rounded-lg">{interviewError}</p>}

              <div className="flex justify-end gap-3">
                <button onClick={() => setScheduleModal(false)} className="px-4 py-2 text-sm font-semibold text-outline hover:bg-surface-container rounded-xl transition-colors">
                  Cancel
                </button>
                <button onClick={scheduleInterview} disabled={scheduleSaving} className="px-4 py-2 gradient-cta text-white text-sm font-semibold rounded-xl disabled:opacity-40 flex items-center gap-2">
                  {scheduleSaving && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                  Schedule
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Trigger call modal */}
      {callModal && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-white rounded-2xl shadow-xl p-8 w-[460px]">
            <h3 className="font-headline font-bold text-lg mb-1">Trigger AI Call</h3>
            <p className="text-sm text-slate-500 mb-6">
              Calling <strong>{app.candidates?.full_name}</strong> · {app.candidates?.phone}
            </p>

            <div className="mb-6">
              <label className="block text-xs font-semibold text-slate-500 mb-1.5">AI Call Preset</label>
              {botsLoading ? (
                <div className="flex items-center gap-2 text-sm text-slate-400 py-2">
                  <span className="w-4 h-4 border-2 border-slate-300 border-t-primary rounded-full animate-spin" />
                  Loading presets…
                </div>
              ) : bots.length === 0 ? (
                <div className="bg-amber-50 text-amber-700 text-xs px-3 py-2.5 rounded-xl">
                  No presets configured. Ask an admin to add one in <strong>Bot Manager</strong>.
                </div>
              ) : (
                <select value={selectedBotId} onChange={e => setSelectedBotId(e.target.value)}
                  className="w-full bg-slate-50 border-none rounded-xl text-sm py-2.5 px-3 outline-none">
                  {bots.map(b => {
                    const labels = []
                    if (b.id === app?.job_openings?.default_bot_config_id) labels.push('job default')
                    if (b.is_default) labels.push('global default')
                    return (
                    <option key={b.id} value={b.id}>
                      {b.agent_name}{labels.length ? ` (${labels.join(', ')})` : ''}
                    </option>
                    )
                  })}
                </select>
              )}
            </div>

            {callError && (
              <div className="bg-red-50 text-red-700 text-xs font-medium px-4 py-3 rounded-xl mb-4">
                {callError}
              </div>
            )}

            {callMissingFields.length > 0 && (
              <div className="mb-5 space-y-3">
                <div className="text-xs font-semibold text-slate-600">Missing bot fields</div>
                {callMissingFields.map((field) => {
                  const key = triggerFieldKey(field)
                  return (
                    <div key={field.key || key} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="flex items-center justify-between gap-3 mb-2">
                        <label className="text-xs font-semibold text-slate-700" htmlFor={`call-field-${key}`}>
                          {triggerFieldLabel(field)}
                        </label>
                        <span className="text-[10.5px] font-medium text-slate-400">{field.key}</span>
                      </div>
                      <input
                        id={`call-field-${key}`}
                        value={callContextUpdates[key] || ''}
                        onChange={(e) => setCallContextUpdates((prev) => ({ ...prev, [key]: e.target.value }))}
                        placeholder="Enter value for this application"
                        className="w-full bg-white border border-slate-200 rounded-lg text-sm px-3 py-2 outline-none focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
                      />
                    </div>
                  )
                })}
              </div>
            )}

            <div className="flex gap-3 justify-end">
              <button onClick={() => setCallModal(false)}
                className="px-4 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors">
                Cancel
              </button>
              <button onClick={triggerCall} disabled={calling || bots.length === 0}
                className="px-5 py-2 gradient-cta text-white text-sm font-semibold rounded-xl disabled:opacity-50 flex items-center gap-2">
                {calling && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                {calling ? 'Calling...' : callMissingFields.length > 0 ? 'Save Fields & Call' : 'Trigger Call'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Advance stage modal */}
      {advanceModal && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-surface-container-lowest rounded-2xl p-8 w-96 signature-glow">
            <h3 className="font-headline font-bold text-lg mb-5">Advance Stage</h3>
            <div className="space-y-4 mb-6">
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">New Stage</label>
                <select value={newStage} onChange={e => setNewStage(e.target.value)}
                  className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none">
                  <option value="">Select stage…</option>
                  {Object.entries(STAGE_META).filter(([k]) => !['ai_call_1','ai_call_2'].includes(k)).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Reason (optional)</label>
                <input type="text" value={stageReason} onChange={e => setStageReason(e.target.value)}
                  placeholder="e.g. Passed resume screening"
                  className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 outline-none" />
              </div>
            </div>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setAdvanceModal(false)}
                className="px-4 py-2 text-sm font-semibold text-outline hover:bg-surface-container rounded-xl transition-colors">
                Cancel
              </button>
              <button disabled={!newStage} onClick={advanceStage}
                className="px-4 py-2 gradient-cta text-white text-sm font-semibold rounded-xl disabled:opacity-40">
                Update Stage
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interview Feedback Modal */}
      {fbModal && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-surface-container-lowest rounded-2xl p-8 w-full max-w-md signature-glow">
            <div className="flex items-center justify-between mb-6">
              <h3 className="font-headline font-bold text-xl">
                {app.current_stage === 'r1' ? 'R1' : 'R2'} Interview Feedback
              </h3>
              <button onClick={() => setFbModal(false)} className="p-1.5 text-outline hover:text-on-surface rounded-lg transition-colors">
                <Icon name="close" className="text-sm" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Interviewer Name *</label>
                <input value={fbForm.interviewer_name} onChange={e => setFbForm(f => ({ ...f, interviewer_name: e.target.value }))}
                  placeholder="Full name"
                  className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 focus:ring-2 focus:ring-primary/20 outline-none" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Designation</label>
                <input value={fbForm.designation} onChange={e => setFbForm(f => ({ ...f, designation: e.target.value }))}
                  placeholder="e.g. Engineering Manager"
                  className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 focus:ring-2 focus:ring-primary/20 outline-none" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Remarks</label>
                <textarea value={fbForm.remarks} onChange={e => setFbForm(f => ({ ...f, remarks: e.target.value }))}
                  rows={3} placeholder="Notes from the interview…"
                  className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 focus:ring-2 focus:ring-primary/20 outline-none resize-none" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Decision *</label>
                <select value={fbForm.recommendation} onChange={e => setFbForm(f => ({ ...f, recommendation: e.target.value }))}
                  className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 focus:ring-2 focus:ring-primary/20 outline-none">
                  <option value="">Select decision…</option>
                  <option value="proceed">Proceed — advance to next round</option>
                  <option value="not_proceed">Not Proceed — reject candidate</option>
                  <option value="on_hold">On Hold — hold for now</option>
                </select>
              </div>
              {fbError && <p className="text-xs text-error bg-error-container/30 px-3 py-2 rounded-lg">{fbError}</p>}
              <div className="flex gap-3 justify-end pt-1">
                <button onClick={() => setFbModal(false)}
                  className="px-4 py-2 text-sm font-semibold text-outline hover:bg-surface-container rounded-xl transition-colors">
                  Cancel
                </button>
                <button onClick={submitFeedback} disabled={fbSaving}
                  className="px-4 py-2 gradient-cta text-white text-sm font-semibold rounded-xl disabled:opacity-40 flex items-center gap-2">
                  {fbSaving && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                  Save Feedback
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Human Call Modal */}
      {humanCallModal && (
        <div className="fixed inset-0 bg-black/30 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-surface-container-lowest rounded-2xl p-8 w-full max-w-md signature-glow">
            <div className="flex items-center justify-between mb-6">
              <h3 className="font-headline font-bold text-xl">Log Human Call</h3>
              <button onClick={() => setHumanCallModal(false)} className="p-1.5 text-outline hover:text-on-surface rounded-lg transition-colors">
                <Icon name="close" className="text-sm" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">HR Screening Status *</label>
                <select value={humanCallStatus} onChange={e => setHumanCallStatus(e.target.value)}
                  className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 focus:ring-2 focus:ring-primary/20 outline-none">
                  <option value="">Select status…</option>
                  <option value="shortlisted">Shortlisted — meets criteria, can proceed</option>
                  <option value="not_shortlisted">Not Shortlisted — does not meet requirements</option>
                  <option value="not_interested">Not Interested — candidate declined</option>
                  <option value="no_response">No Response — did not answer</option>
                  <option value="callback_requested">Callback Requested — connect later</option>
                  <option value="confirmation_pending">Confirmation Pending — waiting on JD/other</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-outline mb-1.5">Remarks</label>
                <textarea value={humanCallRemarks} onChange={e => setHumanCallRemarks(e.target.value)}
                  rows={3} placeholder="Notes from the call…"
                  className="w-full bg-surface-container-low border-none rounded-xl text-sm py-2.5 px-3 focus:ring-2 focus:ring-primary/20 outline-none resize-none" />
              </div>
              {humanCallError && <p className="text-xs text-error bg-error-container/30 px-3 py-2 rounded-lg">{humanCallError}</p>}
              <div className="flex gap-3 justify-end pt-1">
                <button onClick={() => setHumanCallModal(false)}
                  className="px-4 py-2 text-sm font-semibold text-outline hover:bg-surface-container rounded-xl transition-colors">
                  Cancel
                </button>
                <button onClick={submitHumanCall} disabled={humanCallSaving || !humanCallStatus}
                  className="px-4 py-2 gradient-cta text-white text-sm font-semibold rounded-xl disabled:opacity-40 flex items-center gap-2">
                  {humanCallSaving && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
                  Save Call Log
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
