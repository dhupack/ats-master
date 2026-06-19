'use strict';

const CONTACT_FAILURE_OUTCOMES = new Set(['no_answer', 'failed', 'busy']);
const AI_CALL_ACTIVE_OUTCOMES = new Set(['triggered', 'queued', 'placed', 'ringing', 'answered', 'no_answer', 'failed', 'busy']);
const { isCallbackRequested } = require('./aiDecision');

function getLatestAiOutcome(application) {
  return String(application?.aggregated_ai_fields?.latest_attempt_outcome || '').toLowerCase();
}

function isCouldNotReachApplication(application) {
  if (!application) return false;

  const attempts = Number(application.ai_call_attempts || 0);
  const attemptLimit = Number(application.ai_call_attempt_limit || 2) || 2;
  const stage = String(application.current_stage || '').toLowerCase();
  const latestOutcome = getLatestAiOutcome(application);
  const isContactFailure = CONTACT_FAILURE_OUTCOMES.has(latestOutcome);

  if (!isContactFailure) return false;
  if (stage === 'human_call') return true;

  return attempts >= attemptLimit && ['resume_screening', 'ai_call'].includes(stage);
}

function getDisplayStageKey(application) {
  if (isCouldNotReachApplication(application)) {
    return 'could_not_reach';
  }

  const stage = String(application?.current_stage || '').toLowerCase();
  const attempts = Number(application?.ai_call_attempts || 0);
  const latestOutcome = getLatestAiOutcome(application);

  if (
    isCallbackRequested(application?.aggregated_ai_fields) &&
    ['resume_screening', 'ai_call', 'human_call', 'callback_requested'].includes(stage)
  ) {
    return 'callback_requested';
  }

  if (['resume_screening', 'ai_call'].includes(stage) && (attempts > 0 || AI_CALL_ACTIVE_OUTCOMES.has(latestOutcome))) {
    return 'ai_call';
  }

  return application?.current_stage || '';
}

module.exports = {
  AI_CALL_ACTIVE_OUTCOMES,
  CONTACT_FAILURE_OUTCOMES,
  getDisplayStageKey,
  isCouldNotReachApplication,
  getLatestAiOutcome,
};
