'use strict';

const { parseSubversePayload, parseBolnaPayload } = require('./vendorParsers');
const { getBolnaExecution } = require('./callingService');
const {
  buildBolnaAttemptSnapshot,
  buildSubverseAttemptSnapshot,
  mergeAttemptHistory,
  mergeNonNullFields,
  pickFirstNonEmpty,
  pickPreferredOutcome,
  toPositiveInteger,
} = require('./callAttemptHistory');
const { runCallingStateMachine } = require('./callingStateMachine');

function extractRepairFallbacks(aiFields) {
  if (!aiFields || typeof aiFields !== 'object') return {};

  const transcript = pickFirstNonEmpty(aiFields.transcript, aiFields.Transcript);
  const recordingUrl = pickFirstNonEmpty(
    aiFields.recordingUrl,
    aiFields.RecordingUrl,
    aiFields.recordingURL,
    aiFields.RecordingURL
  );
  const duration = pickFirstNonEmpty(aiFields.duration, aiFields.Duration);
  const callId = pickFirstNonEmpty(aiFields.callId, aiFields.CallId);

  return mergeNonNullFields({
    transcript,
    recordingUrl,
    duration: toPositiveInteger(duration),
    callId,
  });
}

function hasBolnaExtractionData(payload) {
  return payload?.extracted_data &&
    typeof payload.extracted_data === 'object' &&
    Object.keys(payload.extracted_data).length > 0;
}

async function repairCallLogById({ supabase, logId }) {
  const { data: callLog, error: callLogError } = await supabase
    .from('call_logs')
    .select('*')
    .eq('id', logId)
    .maybeSingle();

  if (callLogError) throw new Error('Failed to load call log');
  if (!callLog) {
    const err = new Error('Call log not found');
    err.code = 404;
    throw err;
  }

  if (!['subverse', 'bolna'].includes(callLog.vendor)) {
    const err = new Error('Repair route currently supports Subverse and Bolna call logs only');
    err.code = 400;
    throw err;
  }

  const { data: application, error: appError } = await supabase
    .from('applications')
    .select('id, aggregated_ai_fields, current_stage, ai_call_attempts, ai_call_attempt_limit, assigned_to')
    .eq('id', callLog.application_id)
    .maybeSingle();

  if (appError) throw new Error('Failed to load application');
  if (!application) {
    const err = new Error('Application not found for call log');
    err.code = 404;
    throw err;
  }

  let reparsed = null;
  let attemptSnapshot = null;
  let rawPayload = callLog.raw_payload && typeof callLog.raw_payload === 'object' ? callLog.raw_payload : null;

  if (callLog.vendor === 'bolna' && callLog.vendor_call_id && !hasBolnaExtractionData(rawPayload)) {
    try {
      const executionPayload = await getBolnaExecution(callLog.vendor_call_id);
      if (executionPayload) rawPayload = executionPayload;
    } catch (err) {
      console.warn(`[repair-call-log] Failed to fetch Bolna execution ${callLog.vendor_call_id}: ${err.message}`);
    }
  }

  if (rawPayload) {
    try {
      if (callLog.vendor === 'subverse') {
        const eventType = rawPayload.eventType || '';
        if (eventType.startsWith('call.') || eventType.startsWith('workflow.')) {
          reparsed = parseSubversePayload(rawPayload);
          attemptSnapshot = buildSubverseAttemptSnapshot(rawPayload, reparsed);
        }
      } else if (callLog.vendor === 'bolna') {
        reparsed = parseBolnaPayload(rawPayload);
        attemptSnapshot = buildBolnaAttemptSnapshot(rawPayload, reparsed);
      }
    } catch (err) {
      console.warn(`[repair-call-log] Failed to parse raw payload for ${callLog.id}: ${err.message}`);
    }
  }

  const fallbackFields = extractRepairFallbacks(application.aggregated_ai_fields);
  const existingAttempts = Array.isArray(callLog.parsed_fields?.attempts) ? callLog.parsed_fields.attempts : [];
  const fallbackAttempts = Array.isArray(application.aggregated_ai_fields?.attempts) ? application.aggregated_ai_fields.attempts : [];
  const { attempts, latestAttempt, vendorCallIds } = mergeAttemptHistory(
    { ...callLog.parsed_fields, attempts: [...existingAttempts, ...fallbackAttempts] },
    attemptSnapshot
  );

  const mergedParsedFields = {
    ...mergeNonNullFields(callLog.parsed_fields, reparsed?.fields, fallbackFields),
    attempts,
    vendor_call_ids: vendorCallIds,
    latest_attempt_key: latestAttempt?.attempt_key || null,
    latest_attempt_outcome: latestAttempt?.outcome || null,
  };

  const repairedOutcome = pickPreferredOutcome(callLog.outcome, reparsed?.outcome);
  const repairedSummary = pickFirstNonEmpty(
    reparsed?.summary,
    callLog.summary,
    application.aggregated_ai_fields?._last_summary,
    application.aggregated_ai_fields?.summary
  );
  const repairedDurationSeconds = toPositiveInteger(
    pickFirstNonEmpty(
      latestAttempt?.duration,
      mergedParsedFields.duration,
      reparsed?.fields?.duration,
      callLog.duration_seconds
    )
  );
  const repairedVendorCallId = pickFirstNonEmpty(
    latestAttempt?.vendor_call_id,
    reparsed?.callId,
    mergedParsedFields.callId,
    callLog.vendor_call_id
  );

  const { data: updated, error: updateError } = await supabase
    .from('call_logs')
    .update({
      vendor_call_id: repairedVendorCallId,
      raw_payload: rawPayload || callLog.raw_payload || null,
      parsed_fields: mergedParsedFields,
      summary: repairedSummary,
      outcome: repairedOutcome,
      duration_seconds: repairedDurationSeconds,
    })
    .eq('id', callLog.id)
    .select()
    .single();

  if (updateError) throw new Error('Failed to repair call log');

  const repairedAiFields = {
    ...mergeNonNullFields(application.aggregated_ai_fields, mergedParsedFields),
    attempts,
    vendor_call_ids: vendorCallIds,
    latest_attempt_key: latestAttempt?.attempt_key || null,
    latest_attempt_outcome: latestAttempt?.outcome || null,
  };
  if (repairedSummary) repairedAiFields._last_summary = repairedSummary;

  const { error: appRepairError } = await supabase
    .from('applications')
    .update({ aggregated_ai_fields: repairedAiFields })
    .eq('id', callLog.application_id);

  if (appRepairError) {
    console.warn(`[repair-call-log] Failed to sync repaired attempts to application ${callLog.application_id}: ${appRepairError.message}`);
  }

  await runCallingStateMachine(
    {
      ...updated,
      parsed_fields: {
        ...updated.parsed_fields,
        interested: reparsed?.interested ?? updated.parsed_fields?.interested ?? null,
      },
    },
    application,
    { allowScheduling: false, allowNotifications: false }
  );

  return {
    repaired: true,
    callLog: updated,
    applicationId: callLog.application_id,
    repairedFields: {
      has_transcript: !!updated.parsed_fields?.transcript,
      has_recording_url: !!updated.parsed_fields?.recordingUrl,
      duration: updated.parsed_fields?.duration || updated.duration_seconds || null,
      vendor_call_id: updated.vendor_call_id || null,
      attempts_count: Array.isArray(updated.parsed_fields?.attempts) ? updated.parsed_fields.attempts.length : 0,
      latest_attempt_outcome: updated.parsed_fields?.latest_attempt_outcome || null,
    },
  };
}

module.exports = {
  repairCallLogById,
};
