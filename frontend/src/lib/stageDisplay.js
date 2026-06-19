export function isUnreachableAiOutcome(outcome) {
  const key = String(outcome || '').toLowerCase()
  return ['no_answer', 'failed', 'busy'].includes(key)
}

function normalizeDecisionStatus(value) {
  return String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_')
}

export function isCallbackRequestedAiFields(fields = {}) {
  if (!fields || typeof fields !== 'object') return false

  const values = [
    fields.hr_screening_call_status,
    fields.hrScreeningCallStatus,
    fields.screening_result,
    fields.screeningResult,
    fields.callback_requested,
    fields.callbackRequested,
    fields.call_back_requested,
    fields.callBackRequested,
  ]

  return values.some((value) => {
    if (value === true) return true
    const normalized = normalizeDecisionStatus(value)
    return normalized === 'callback_requested' || normalized === 'call_back_requested'
  })
}

export function isAiCallStage({ stage = '', latestAiOutcome = '', aiCallAttempts = 0 } = {}) {
  const normalizedStage = String(stage || '').toLowerCase()
  const normalizedOutcome = String(latestAiOutcome || '').toLowerCase()

  return (
    ['resume_screening', 'ai_call'].includes(normalizedStage) &&
    (
      Number(aiCallAttempts || 0) > 0 ||
      ['triggered', 'queued', 'placed', 'ringing', 'answered', 'no_answer', 'failed', 'busy'].includes(normalizedOutcome)
    )
  )
}

export function isCouldNotReachStage({ stage = '', latestAiOutcome = '', aiCallAttempts = 0, aiCallAttemptLimit = 2, reason = '' } = {}) {
  const attempts = Number(aiCallAttempts || 0)
  const attemptLimit = Number(aiCallAttemptLimit || 2) || 2

  if (attempts < attemptLimit) {
    return stage === 'human_call' && isContactFailureFollowUp(stage, { reason, latestAiOutcome })
  }

  return (
    isUnreachableAiOutcome(latestAiOutcome) &&
    ['resume_screening', 'ai_call', 'human_call'].includes(String(stage || '').toLowerCase())
  ) || (stage === 'human_call' && isContactFailureFollowUp(stage, { reason, latestAiOutcome }))
}

export function getDisplayStageKey({ stage = '', latestAiOutcome = '', aiCallAttempts = 0, aiCallAttemptLimit = 2, reason = '', aiFields = {} } = {}) {
  if (isCouldNotReachStage({ stage, latestAiOutcome, aiCallAttempts, aiCallAttemptLimit, reason })) {
    return 'could_not_reach'
  }

  const normalizedStage = String(stage || '').toLowerCase()
  if (isCallbackRequestedAiFields(aiFields) && ['resume_screening', 'ai_call', 'human_call', 'callback_requested'].includes(normalizedStage)) {
    return 'callback_requested'
  }

  if (isAiCallStage({ stage, latestAiOutcome, aiCallAttempts })) {
    return 'ai_call'
  }

  return stage
}

export function isContactFailureFollowUp(stage, { reason = '', latestAiOutcome = '' } = {}) {
  if (stage !== 'human_call') return false
  if (isUnreachableAiOutcome(latestAiOutcome)) return true

  const normalizedReason = String(reason || '').toLowerCase()
  return [
    'no answer',
    'not reachable',
    'could not reach',
    "couldn't reach",
    'could not contact',
    "couldn't contact",
    'could not be contacted',
    "couldn't be contacted",
    'did not answer',
    "didn't answer",
    'busy after',
    'busy on ai call',
  ].some((fragment) => normalizedReason.includes(fragment))
}
