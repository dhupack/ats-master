'use strict';

const supabase = require('../config/supabase');
const { deriveAiDecision } = require('./aiDecision');
const { AI_CALL_ACTIVE_OUTCOMES, CONTACT_FAILURE_OUTCOMES } = require('./applicationStageDisplay');
const { handleStageMilestoneNotification } = require('./notificationService');
// Dynamic require to break circular dependency (callingStateMachine ↔ queue)
function addJob(...args) {
  return require('../jobs/queue').addJob(...args);
}

/**
 * Run state machine transitions after a vendor webhook is processed.
 *
 * @param {object} callLog  - The call_log row (with application_id, outcome, parsed_fields)
 * @param {object} application - The current applications row
 */
async function runCallingStateMachine(callLog, application, options = {}) {
  const { outcome, parsed_fields } = callLog;
  const { id: applicationId, ai_call_attempts, assigned_to } = application;
  const attemptLimit = Number(application.ai_call_attempt_limit || 2) || 2;
  const allowScheduling = options.allowScheduling !== false;
  const allowNotifications = options.allowNotifications !== false;
  let currentStage = application.current_stage;

  const retryDelayMinutes = parseInt(process.env.AI_CALL_RETRY_DELAY_MINUTES || '30', 10);

  const shouldPromoteToAiCall =
    currentStage === 'resume_screening' &&
    AI_CALL_ACTIVE_OUTCOMES.has(outcome) &&
    !(CONTACT_FAILURE_OUTCOMES.has(outcome) && ai_call_attempts >= attemptLimit);

  if (shouldPromoteToAiCall) {
    await setStage(applicationId, currentStage, 'ai_call', null, 'AI call started');
    currentStage = 'ai_call';
  }

  if (CONTACT_FAILURE_OUTCOMES.has(outcome)) {
    if (ai_call_attempts < attemptLimit) {
      if (!allowScheduling) return;

      // Schedule the next AI retry until the configured limit is reached.
      const runAt = new Date(Date.now() + retryDelayMinutes * 60 * 1000);
      await addJob('schedule-ai-call-2', { applicationId }, { delay: retryDelayMinutes * 60 * 1000 });

      // Insert pending follow_up record
      await supabase.from('follow_ups').insert({
        application_id: applicationId,
        scheduled_at: runAt.toISOString(),
        follow_up_type: 'ai_call',
        status: 'pending',
      });
      return;
    }

    if (ai_call_attempts >= attemptLimit) {
      await setStage(
        applicationId,
        currentStage,
        'human_call',
        null,
        `Could not reach candidate after ${attemptLimit} AI call attempt${attemptLimit === 1 ? '' : 's'}`
      );
      if (allowNotifications) {
        await addJob('escalate-to-human', { applicationId, assignedTo: assigned_to });
      }
      return;
    }
  }

  if (outcome === 'answered') {
    const { interested, screeningResult } = deriveAiDecision(parsed_fields);

    if (screeningResult === 'shortlisted' || interested === true) {
      await setStage(
        applicationId,
        currentStage,
        'human_call',
        null,
        'Candidate shortlisted (AI call)',
        { screening_result: 'shortlisted' }
      );
      return;
    }

    if (screeningResult === 'callback_requested') {
      await setStage(
        applicationId,
        currentStage,
        'callback_requested',
        null,
        'Candidate requested callback (AI call)',
        { screening_result: 'pending' }
      );
      return;
    }

    if (screeningResult === 'rejected' || interested === false) {
      await setStage(
        applicationId,
        currentStage,
        'rejected',
        null,
        'Candidate rejected in AI screening',
        { screening_result: 'rejected' }
      );
      return;
    }

    // interested is null/unknown — leave stage, flag for HR review
    // No stage change; the call log itself serves as the flag.
  }
}

async function setStage(applicationId, fromStage, toStage, changedBy, reason, extraUpdates = {}) {
  const stageChanged = fromStage !== toStage;
  const updates = { ...extraUpdates };
  if (stageChanged) {
    updates.current_stage = toStage;
    updates.stage_updated_at = new Date().toISOString();
  }

  if (!Object.keys(updates).length) return;

  const { error: updateError } = await supabase
    .from('applications')
    .update(updates)
    .eq('id', applicationId);

  if (updateError) throw updateError;

  if (!stageChanged) return;

  const { error: historyError } = await supabase.from('stage_history').insert({
    application_id: applicationId,
    from_stage: fromStage,
    to_stage: toStage,
    changed_by: changedBy || null,
    reason: reason || null,
  });

  if (historyError) throw historyError;

  try {
    const { data: application } = await supabase
      .from('applications')
      .select('*, candidates(full_name, email), job_openings(title)')
      .eq('id', applicationId)
      .maybeSingle();
    if (application) {
      await handleStageMilestoneNotification(application);
    }
  } catch (notificationError) {
    console.warn(`[notifications] Failed to process stage notification for application ${applicationId}: ${notificationError.message}`);
  }
}

module.exports = { runCallingStateMachine, setStage };
