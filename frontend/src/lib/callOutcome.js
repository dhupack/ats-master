const OUTCOME_META = {
  answered: {
    label: 'Completed',
    rawLabel: 'Answered',
    tone: 'success',
    icon: 'call',
  },
  no_answer: {
    label: 'No Response',
    rawLabel: 'No answer',
    tone: 'warning',
    icon: 'phone_disabled',
  },
  busy: {
    label: 'No Response',
    rawLabel: 'Busy',
    tone: 'warning',
    icon: 'phone_disabled',
  },
  failed: {
    label: 'No Response',
    rawLabel: 'Failed',
    tone: 'danger',
    icon: 'phone_disabled',
  },
  triggered: {
    label: 'Calling',
    rawLabel: 'Triggered',
    tone: 'info',
    icon: 'schedule',
  },
  queued: {
    label: 'Calling',
    rawLabel: 'Queued',
    tone: 'info',
    icon: 'schedule',
  },
  placed: {
    label: 'Calling',
    rawLabel: 'Placed',
    tone: 'info',
    icon: 'call',
  },
  ringing: {
    label: 'Calling',
    rawLabel: 'Ringing',
    tone: 'info',
    icon: 'notifications_active',
  },
}

const TONE_STYLES = {
  text: {
    neutral: 'text-slate-400',
    success: 'text-green-600',
    warning: 'text-amber-600',
    danger: 'text-red-500',
    info: 'text-blue-600',
  },
  pill: {
    neutral: 'bg-surface-container-high text-outline',
    success: 'bg-green-100 text-green-700',
    warning: 'bg-amber-100 text-amber-700',
    danger: 'bg-error-container text-on-error-container',
    info: 'bg-blue-50 text-blue-700',
  },
}

function prettifyOutcome(value) {
  return String(value || '').replace(/_/g, ' ')
}

export function formatCallOutcome(outcome) {
  const key = String(outcome || '').toLowerCase()
  const base = key ? OUTCOME_META[key] : null
  const meta = base || {
    label: key ? prettifyOutcome(key) : 'No AI call yet',
    rawLabel: key ? prettifyOutcome(key) : '',
    tone: 'neutral',
    icon: 'schedule',
  }

  return {
    key,
    ...meta,
    color: TONE_STYLES.text[meta.tone] || TONE_STYLES.text.neutral,
    pill: TONE_STYLES.pill[meta.tone] || TONE_STYLES.pill.neutral,
  }
}

export function formatCallOutcomeLabel(outcome) {
  return formatCallOutcome(outcome).label
}
