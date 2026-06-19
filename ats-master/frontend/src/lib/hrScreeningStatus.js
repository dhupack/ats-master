/**
 * HR Final Screening Status — display metadata and frontend evaluation.
 *
 * Priority order (exact spec):
 *  1. No Response        — unreachable / Is_Voicemail=Yes / duration=0
 *  2. Low Engagement     — duration < 15 s
 *  3. Callback Requested — Callback_Requested = Yes
 *  4. Incomplete Call    — Is_Completed = No
 *  5. Confirmation Pend. — Is_Confirmation_Pending = Yes
 *  6. Shortlisted        — all ques_* = Yes AND fit = Yes AND Is_Completed = Yes
 *                          AND Is_Confirmation_Pending = No AND Callback_Requested = No
 *  7. Not Shortlisted    — any ques_* or fit = No
 */

// Ordered exactly as specified — used for display and manual-edit dropdowns
export const HR_STATUS_OPTIONS = [
  'no_response',
  'low_engagement',
  'callback_requested',
  'incomplete_call',
  'confirmation_pending',
  'shortlisted',
  'not_shortlisted',
]

export const HR_STATUS_META = {
  no_response: {
    label: 'No Response',
    icon: 'phone_disabled',
    bg: 'bg-slate-50',
    border: 'border-slate-200',
    iconColor: 'text-slate-500',
    labelColor: 'text-slate-600',
    pill: 'bg-slate-100 text-slate-600',
  },
  low_engagement: {
    label: 'Low Engagement',
    icon: 'voice_over_off',
    bg: 'bg-amber-50',
    border: 'border-amber-200',
    iconColor: 'text-amber-600',
    labelColor: 'text-amber-700',
    pill: 'bg-amber-100 text-amber-700',
  },
  callback_requested: {
    label: 'Callback Requested',
    icon: 'call_made',
    bg: 'bg-cyan-50',
    border: 'border-cyan-200',
    iconColor: 'text-cyan-600',
    labelColor: 'text-cyan-700',
    pill: 'bg-cyan-100 text-cyan-700',
  },
  incomplete_call: {
    label: 'Incomplete Call',
    icon: 'phone_missed',
    bg: 'bg-amber-50',
    border: 'border-amber-200',
    iconColor: 'text-amber-600',
    labelColor: 'text-amber-700',
    pill: 'bg-amber-100 text-amber-700',
  },
  confirmation_pending: {
    label: 'Confirmation Pending',
    icon: 'schedule',
    bg: 'bg-blue-50',
    border: 'border-blue-200',
    iconColor: 'text-blue-600',
    labelColor: 'text-blue-700',
    pill: 'bg-blue-100 text-blue-700',
  },
  shortlisted: {
    label: 'Shortlisted',
    icon: 'check_circle',
    bg: 'bg-green-50',
    border: 'border-green-200',
    iconColor: 'text-green-600',
    labelColor: 'text-green-700',
    pill: 'bg-green-100 text-green-700',
  },
  not_shortlisted: {
    label: 'Not Shortlisted',
    icon: 'cancel',
    bg: 'bg-red-50',
    border: 'border-red-200',
    iconColor: 'text-red-500',
    labelColor: 'text-red-700',
    pill: 'bg-red-100 text-red-700',
  },
  // Manual-only override statuses (not computed by AI)
  r1: {
    label: 'R1 Interview',
    icon: 'groups',
    bg: 'bg-indigo-50',
    border: 'border-indigo-200',
    iconColor: 'text-indigo-600',
    labelColor: 'text-indigo-700',
    pill: 'bg-indigo-100 text-indigo-700',
  },
  r2: {
    label: 'R2 Interview',
    icon: 'groups',
    bg: 'bg-purple-50',
    border: 'border-purple-200',
    iconColor: 'text-purple-600',
    labelColor: 'text-purple-700',
    pill: 'bg-purple-100 text-purple-700',
  },
}

// Options shown in the manual-edit dropdown (AI statuses + R1/R2)
export const MANUAL_STATUS_OPTIONS = [
  ...HR_STATUS_OPTIONS,
  'r1',
  'r2',
]

// ─── helpers ────────────────────────────────────────────────────────────────

function normalizeKey(key) {
  return String(key || '')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

function normalizeBool(value) {
  if (value === true || value === false) return value
  if (value === null || value === undefined) return null
  const s = String(value).trim().toLowerCase()
  if (['true', 'yes', 'y', '1'].includes(s)) return true
  if (['false', 'no', 'n', '0'].includes(s)) return false
  return null
}

function getField(fields, key) {
  if (!fields || typeof fields !== 'object') return undefined
  if (Object.prototype.hasOwnProperty.call(fields, key)) return fields[key]
  const nk = normalizeKey(key)
  for (const [k, v] of Object.entries(fields)) {
    if (normalizeKey(k) === nk) return v
  }
  return undefined
}

function isIgnoredDateValue(value) {
  if (value === null || value === undefined) return true
  const s = String(value).trim().toLowerCase()
  return !s || ['none', 'invalid', 'n/a', 'na', 'null', 'nil', 'not provided', 'no preference'].includes(s)
}

const QUES_SUB_SUFFIXES = [
  '_objective', '_subjective', '_validation',
  '_confidence', '_confidence_label',
  '_reasoning_objective', '_reasoning_subjective',
]

function evaluateFromFields(fields = {}) {
  if (!fields || typeof fields !== 'object') return { status: null }

  const fitKeys  = ['Salary_Fit', 'Location_Fit', 'Role_Fit']
  const quesKeys = Object.keys(fields).filter((k) => {
    const nk = normalizeKey(k)
    return nk.startsWith('ques') && !QUES_SUB_SUFFIXES.some((s) => nk.endsWith(s))
  })

  const isCompleted      = normalizeBool(getField(fields, 'Is_Completed'))
  const isConfirmPending = normalizeBool(getField(fields, 'Is_Confirmation_Pending'))
  const callbackReq      = normalizeBool(getField(fields, 'Callback_Requested'))

  // 3. Callback Requested
  if (callbackReq === true) {
    const preferredDate = getField(fields, 'call_preferred_date')
    return {
      status: 'callback_requested',
      preferredDate: !isIgnoredDateValue(preferredDate) ? String(preferredDate).trim() : null,
    }
  }

  // 4. Incomplete Call
  if (isCompleted === false) return { status: 'incomplete_call' }

  // 5. Confirmation Pending
  if (isConfirmPending === true) return { status: 'confirmation_pending' }

  // allQuesYes is vacuously true when no ques_* fields exist (bot doesn't use them)
  const allQuesYes   = quesKeys.length === 0 || quesKeys.every((k) => normalizeBool(getField(fields, k)) === true)
  const fitAllYes    = fitKeys.every((k) => normalizeBool(getField(fields, k)) === true)
  const failedFields = [...quesKeys, ...fitKeys].filter((k) => normalizeBool(getField(fields, k)) === false)

  // 6. Shortlisted — treat missing Is_Confirmation_Pending as false (bot didn't ask it)
  if (allQuesYes && fitAllYes && isCompleted === true && isConfirmPending !== true) {
    return { status: 'shortlisted' }
  }

  // 7. Not Shortlisted
  if (failedFields.length > 0) return { status: 'not_shortlisted', failedFields }

  return { status: null }
}

// ─── public API ──────────────────────────────────────────────────────────────

/**
 * Compute the HR final status.
 * Manual override (_manual_hr_status) always takes precedence.
 * Otherwise compute from call logs and extracted fields.
 */
export function computeHrFinalStatus(aiFields = {}, callLogs = []) {
  // Manual override set by recruiter takes priority over everything
  const manual = aiFields?._manual_hr_status
  if (manual && HR_STATUS_META[manual]) return { status: manual, isManual: true }

  const aiCalls = (callLogs || []).filter((cl) => cl.call_type === 'ai')

  const durations = aiCalls
    .map((cl) => {
      // Mirror the same resolution order the UI uses to display duration:
      // 1. duration_seconds column  2. parsed_fields.duration  3. latest attempt with duration
      const attempts = Array.isArray(cl.parsed_fields?.attempts) ? cl.parsed_fields.attempts : []
      const latestAttemptDur = [...attempts].reverse().find((a) => a?.duration)?.duration ?? null
      const raw = cl.duration_seconds ?? cl.parsed_fields?.duration ?? latestAttemptDur ?? null
      // Guard: Number(null) === 0 in JS — never treat missing duration as 0.
      if (raw === null || raw === undefined || raw === '') return null
      const n = Number(raw)
      return Number.isFinite(n) && n >= 0 ? n : null
    })
    .filter((d) => d !== null)

  // aiCalls is sorted newest-first; use index 0 for the most recent outcome.
  // aiFields.latest_attempt_outcome is the authoritative stored value — always prefer it.
  const latestOutcome = String(
    aiFields?.latest_attempt_outcome || aiCalls[0]?.outcome || ''
  ).toLowerCase()

  // ─── extraction key set (used in multiple checks below) ─────────────────────
  const EXTRACTION_KEYS = new Set([
    'is_completed', 'is_confirmation_pending', 'callback_requested',
    'salary_fit', 'location_fit', 'role_fit',
    'hr_screening_call_status', 'screening_result',
  ])
  const hasExtractionIn = (fields) =>
    fields && typeof fields === 'object' &&
    Object.keys(fields).some((k) => {
      const nk = normalizeKey(k)
      return EXTRACTION_KEYS.has(nk) || (nk.startsWith('ques') && !QUES_SUB_SUFFIXES.some((s) => nk.endsWith(s)))
    })

  // Callback_Requested wins over voicemail — check aggregated fields before Is_Voicemail
  if (normalizeBool(getField(aiFields, 'Callback_Requested')) === true) {
    const preferredDate = getField(aiFields, 'call_preferred_date')
    return {
      status: 'callback_requested',
      preferredDate: !isIgnoredDateValue(preferredDate) ? String(preferredDate).trim() : null,
    }
  }

  // Is_Voicemail is an extracted field — always trust it
  const isVoicemail = normalizeBool(getField(aiFields, 'Is_Voicemail')) === true
  if (isVoicemail) return { status: 'no_response' }

  // Duration: use latest call log (most accurate); fall back to aggregated field
  let latestDuration = durations.length > 0 ? durations[0] : null
  if (latestDuration === null) {
    const raw = aiFields?.duration ?? aiFields?.Duration ?? null
    const n = (raw !== null && raw !== '') ? Number(raw) : NaN
    if (Number.isFinite(n) && n >= 0) latestDuration = n
  }

  // duration = 0 → No Response, BUT only when no screening data exists anywhere.
  // A subsequent 0-sec unanswered call must NOT erase a prior screening result.
  if (latestDuration !== null && latestDuration === 0) {
    const hasAnyScreeningData =
      aiCalls.some((cl) => hasExtractionIn(cl.parsed_fields)) ||
      hasExtractionIn(aiFields)
    if (!hasAnyScreeningData) return { status: 'no_response' }
  }
  // duration < 15 s → Low Engagement
  if (latestDuration !== null && latestDuration < 15) return { status: 'low_engagement' }

  // Use the most-recent call log with extraction data first (latest = aiCalls[0])
  const latestCallWithData = aiCalls.find((cl) => hasExtractionIn(cl.parsed_fields))
  const fieldsToEval = latestCallWithData?.parsed_fields ?? (hasExtractionIn(aiFields) ? aiFields : null)

  if (!fieldsToEval) {
    // No extraction data anywhere — fall back to outcome signals
    const isUnreachable = ['no_answer', 'busy', 'failed'].includes(latestOutcome)
    if (isUnreachable) {
      const hasConversationEvidence =
        !!(aiFields?.transcript || aiFields?.Transcript || aiFields?.summary || aiFields?.Summary) ||
        aiCalls.some((cl) => {
          const t = cl.parsed_fields?.transcript
          return cl.summary || (Array.isArray(t) && t.length > 0) ||
            (typeof t === 'string' && t.trim().length > 0)
        })
      if (!hasConversationEvidence) return { status: 'no_response' }
    }
    return { status: null }
  }

  // Evaluate extracted fields
  const fromFields = evaluateFromFields(fieldsToEval)
  if (fromFields.status) return fromFields

  // Legacy fallback: Hr_Screening_Call_Status / screening_result
  const legacyRaw = getField(fieldsToEval, 'Hr_Screening_Call_Status') ??
                    getField(fieldsToEval, 'hr_screening_call_status') ??
                    getField(fieldsToEval, 'screening_result') ?? null
  if (legacyRaw) {
    const s = String(legacyRaw).trim().toLowerCase().replace(/[\s-]+/g, '_')
    if (s === 'shortlisted' || s === 'interested') return { status: 'shortlisted' }
    if (s === 'not_shortlisted' || s === 'rejected' || s === 'not_interested') return { status: 'not_shortlisted' }
    if (s === 'callback_requested' || s === 'call_back_requested') return { status: 'callback_requested' }
    if (s === 'confirmation_pending') return { status: 'confirmation_pending' }
    if (s === 'incomplete_call') return { status: 'incomplete_call' }
  }

  return { status: null }
}

/** Return HR_STATUS_META for a given status key, or null if unknown. */
export function getHrStatusMeta(status) {
  return HR_STATUS_META[status] || null
}
