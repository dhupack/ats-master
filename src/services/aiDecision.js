'use strict';

function normalizeBooleanish(value) {
  if (value === true || value === false) return value;
  if (value === null || value === undefined) return null;

  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
  }

  const normalized = String(value).trim().toLowerCase();
  if (!normalized) return null;

  if (['true', 'yes', 'y', '1', 'interested', 'shortlisted'].includes(normalized)) return true;
  if (['false', 'no', 'n', '0', 'not interested', 'rejected', 'not shortlisted', 'very low engagement'].includes(normalized)) return false;

  return null;
}

function normalizeDecisionFieldKey(value) {
  return String(value || '')
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeShortlistYesFields(value) {
  const rawValues = Array.isArray(value)
    ? value
    : String(value || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

  const normalized = [];
  const seen = new Set();
  for (const raw of rawValues) {
    const key = normalizeDecisionFieldKey(raw);
    if (key && !seen.has(key)) {
      seen.add(key);
      normalized.push(key);
    }
  }
  return normalized;
}

function normalizeShortlistYesThreshold(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.floor(parsed));
}

function normalizeDecisionRules(value = {}) {
  if (!value || typeof value !== 'object') {
    return { enabled: false, shortlistYesFields: [], shortlistYesThreshold: 0 };
  }

  const shortlistYesFields = normalizeShortlistYesFields(
    value.shortlist_yes_fields ?? value.shortlistYesFields ?? value.yes_fields ?? value.yesFields
  );
  const shortlistYesThreshold = normalizeShortlistYesThreshold(
    value.shortlist_yes_threshold ?? value.shortlistYesThreshold ?? value.yes_threshold ?? value.yesThreshold
  );

  return {
    enabled: shortlistYesFields.length > 0 && shortlistYesThreshold > 0,
    shortlistYesFields,
    shortlistYesThreshold,
  };
}

function buildDecisionRulesSnapshot(botConfig = {}) {
  const rules = normalizeDecisionRules(botConfig);
  if (!rules.enabled) return null;
  return {
    shortlist_yes_fields: rules.shortlistYesFields,
    shortlist_yes_threshold: rules.shortlistYesThreshold,
  };
}

function normalizeDecisionStatus(value) {
  return String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function getFieldValue(fields, key) {
  if (!fields || typeof fields !== 'object') return undefined;
  if (Object.prototype.hasOwnProperty.call(fields, key)) return fields[key];

  const normalizedKey = normalizeDecisionFieldKey(key);
  for (const [fieldKey, value] of Object.entries(fields)) {
    if (normalizeDecisionFieldKey(fieldKey) === normalizedKey) return value;
  }
  return undefined;
}

function isCallbackRequested(fields = {}) {
  if (!fields || typeof fields !== 'object') return false;

  const values = [
    getFieldValue(fields, 'hr_screening_call_status'),
    getFieldValue(fields, 'screening_result'),
    getFieldValue(fields, 'callback_requested'),
    getFieldValue(fields, 'call_back_requested'),
  ];

  return values.some((value) => {
    if (value === true) return true;
    const normalized = normalizeDecisionStatus(value);
    return normalized === 'callback_requested' || normalized === 'call_back_requested';
  });
}

function evaluateShortlistRules(fields = {}, rules = {}) {
  const normalizedRules = normalizeDecisionRules(rules);
  if (!normalizedRules.enabled) {
    return {
      enabled: false,
      yesCount: 0,
      yesThreshold: normalizedRules.shortlistYesThreshold,
      passed: false,
      fields: normalizedRules.shortlistYesFields,
    };
  }

  const fieldResults = normalizedRules.shortlistYesFields.map((key) => ({
    key,
    yes: normalizeBooleanish(getFieldValue(fields, key)) === true,
  }));
  const yesCount = fieldResults.filter((field) => field.yes).length;

  return {
    enabled: true,
    yesCount,
    yesThreshold: normalizedRules.shortlistYesThreshold,
    passed: yesCount >= normalizedRules.shortlistYesThreshold,
    fields: fieldResults,
  };
}

function derivePayloadDecision(fields = {}, { allowShortlisted = true, includeComputedInterested = true } = {}) {
  if (!fields || typeof fields !== 'object') {
    return { interested: null, screeningResult: null };
  }

  if (isCallbackRequested(fields)) {
    return { interested: null, screeningResult: 'callback_requested' };
  }

  if (includeComputedInterested) {
    const directInterested = normalizeBooleanish(getFieldValue(fields, 'interested'));
    if (directInterested !== null) {
      if (directInterested) {
        return allowShortlisted
          ? { interested: true, screeningResult: 'shortlisted' }
          : { interested: null, screeningResult: null };
      }
      return { interested: false, screeningResult: 'rejected' };
    }

    const storedInterested = normalizeBooleanish(getFieldValue(fields, '_interested'));
    if (storedInterested !== null) {
      if (storedInterested) {
        return allowShortlisted
          ? { interested: true, screeningResult: 'shortlisted' }
          : { interested: null, screeningResult: null };
      }
      return { interested: false, screeningResult: 'rejected' };
    }
  }

  const takeForward = normalizeBooleanish(getFieldValue(fields, 'status_to_take_forward'));
  if (takeForward !== null) {
    if (takeForward) {
      return allowShortlisted
        ? { interested: true, screeningResult: 'shortlisted' }
        : { interested: null, screeningResult: null };
    }
    return { interested: false, screeningResult: 'rejected' };
  }

  const rawStatus = getFieldValue(fields, 'hr_screening_call_status') ?? getFieldValue(fields, 'screening_result');
  const status = normalizeDecisionStatus(rawStatus);

  if (!status) return { interested: null, screeningResult: null };
  if (status === 'shortlisted') {
    return allowShortlisted
      ? { interested: true, screeningResult: 'shortlisted' }
      : { interested: null, screeningResult: null };
  }
  if (['rejected', 'not_interested', 'not_shortlisted', 'very_low_engagement', 'low_engagement'].includes(status)) {
    return { interested: false, screeningResult: 'rejected' };
  }

  return { interested: null, screeningResult: null };
}

function deriveAiDecision(fields = {}) {
  if (!fields || typeof fields !== 'object') {
    return { interested: null, screeningResult: null };
  }

  const rules = normalizeDecisionRules(fields._decision_rules);
  if (rules.enabled) {
    const ruleEvaluation = evaluateShortlistRules(fields, rules);
    if (ruleEvaluation.passed) {
      return {
        interested: true,
        screeningResult: 'shortlisted',
        ruleEvaluation,
      };
    }

    return {
      ...derivePayloadDecision(fields, { allowShortlisted: false, includeComputedInterested: false }),
      ruleEvaluation,
    };
  }

  return derivePayloadDecision(fields);
}

/**
 * Evaluate extracted call fields and produce the HR-facing screening status.
 *
 * Rules (from spec sheet):
 *  1. No Response       — outcome unreachable OR Is_Voicemail = yes OR duration = 0 s
 *  2. Low Engagement    — duration > 0 and < 15 s
 *  3. Not Shortlisted   — IMMEDIATE: any of Salary_Fit / Location_Fit / Role_Fit = No
 *  4. Shortlisted       — all ques_* = Yes AND fit fields = Yes AND Is_Completed = Yes
 *                         AND Is_Confirmation_Pending = No AND Callback_Requested = No
 *  5. Confirmation Pending — all ques_* = Yes AND fit fields = Yes AND Is_Completed = Yes
 *                            AND Is_Confirmation_Pending = Yes
 *  6. Callback Requested — Callback_Requested = Yes
 *  7. Incomplete Call   — Is_Completed = No
 */
function isIgnoredDateValue(value) {
  if (value === null || value === undefined) return true;
  const s = String(value).trim().toLowerCase();
  return !s || ['none', 'invalid', 'n/a', 'na', 'null', 'nil', 'not provided', 'no preference'].includes(s);
}

function evaluateHrFinalStatus(fields = {}, { durationSeconds = null, outcome = '' } = {}) {
  // Number(null) === 0 in JS — use NaN when duration is absent so neither the
  // "dur === 0 → no_response" nor the "dur < 15 → low_engagement" check fires.
  const dur = (durationSeconds !== null && durationSeconds !== undefined) ? Number(durationSeconds) : NaN;
  const outcomeNorm = String(outcome || '').toLowerCase();
  const isUnreachable = ['no_answer', 'busy', 'failed'].includes(outcomeNorm);
  const isVoicemail = normalizeBooleanish(getFieldValue(fields || {}, 'Is_Voicemail')) === true;

  // Callback_Requested wins over voicemail/unreachable — if the candidate explicitly
  // requested a callback the bot extracted that intent and it must take priority.
  const callbackReq = normalizeBooleanish(getFieldValue(fields || {}, 'Callback_Requested'));
  if (callbackReq === true) {
    const preferredDate = getFieldValue(fields || {}, 'call_preferred_date');
    return {
      status: 'callback_requested',
      preferredDate: !isIgnoredDateValue(preferredDate) ? String(preferredDate).trim() : null,
    };
  }

  // 1. No Response: unreachable outcome, voicemail, or duration = 0 s
  if (isUnreachable || isVoicemail || (Number.isFinite(dur) && dur === 0)) {
    return { status: 'no_response' };
  }

  // 2. Low Engagement: duration < 15 s
  if (Number.isFinite(dur) && dur < 15) {
    return { status: 'low_engagement' };
  }

  if (!fields || typeof fields !== 'object') return { status: null };

  const fitKeys = ['Salary_Fit', 'Location_Fit', 'Role_Fit'];

  // Bolna stores both the primary value (e.g. ques_2_role_fit) AND raw sub-fields
  // (ques_2_role_fit_objective, ques_2_role_fit_confidence, etc.).
  // Filter out known sub-field suffixes so they aren't counted as separate questions.
  const QUES_SUB_SUFFIXES = [
    '_objective', '_subjective', '_validation',
    '_confidence', '_confidence_label',
    '_reasoning_objective', '_reasoning_subjective',
  ];
  const quesKeys = Object.keys(fields).filter((k) => {
    const nk = normalizeDecisionFieldKey(k);
    return nk.startsWith('ques') && !QUES_SUB_SUFFIXES.some((s) => nk.endsWith(s));
  });

  const isCompleted      = normalizeBooleanish(getFieldValue(fields, 'Is_Completed'));
  const isConfirmPending = normalizeBooleanish(getFieldValue(fields, 'Is_Confirmation_Pending'));

  // Priority order: 4. Incomplete Call → 5. Confirmation Pending → 6. Shortlisted → 7. Not Shortlisted

  // 4. Incomplete Call
  if (isCompleted === false) {
    return { status: 'incomplete_call' };
  }

  // 5. Confirmation Pending
  if (isConfirmPending === true) {
    return { status: 'confirmation_pending' };
  }

  // allQuesYes is vacuously true when no ques_* fields (bot doesn't use them)
  const allQuesYes   = quesKeys.length === 0 || quesKeys.every((k) => normalizeBooleanish(getFieldValue(fields, k)) === true);
  const fitAllYes    = fitKeys.every((k) => normalizeBooleanish(getFieldValue(fields, k)) === true);
  const failedFields = [...quesKeys, ...fitKeys].filter((k) => normalizeBooleanish(getFieldValue(fields, k)) === false);

  // 6. Shortlisted — treat missing Is_Confirmation_Pending as false (bot didn't ask it)
  if (allQuesYes && fitAllYes && isCompleted === true && isConfirmPending !== true) {
    return { status: 'shortlisted' };
  }

  // 7. Not Shortlisted
  if (failedFields.length > 0) {
    return { status: 'not_shortlisted', failedFields };
  }

  return { status: null };
}

module.exports = {
  buildDecisionRulesSnapshot,
  deriveAiDecision,
  evaluateHrFinalStatus,
  evaluateShortlistRules,
  isCallbackRequested,
  normalizeBooleanish,
  normalizeDecisionFieldKey,
  normalizeDecisionRules,
  normalizeShortlistYesFields,
  normalizeShortlistYesThreshold,
};
