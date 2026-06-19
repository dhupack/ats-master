'use strict';

const { Router } = require('express');
const supabase = require('../../config/supabase');
const { parseBolnaPayload } = require('../../services/vendorParsers');
const { getBolnaExecution } = require('../../services/callingService');
const { runCallingStateMachine } = require('../../services/callingStateMachine');
const { deriveAiDecision, evaluateHrFinalStatus } = require('../../services/aiDecision');
const {
  buildBolnaAttemptSnapshot,
  mergeAttemptHistory,
  mergeNonNullFields,
  pickFirstNonEmpty,
  pickPreferredOutcome,
  toPositiveInteger,
} = require('../../services/callAttemptHistory');

const router = Router();

function hasExtractionData(payload) {
  return payload?.extracted_data &&
    typeof payload.extracted_data === 'object' &&
    Object.keys(payload.extracted_data).length > 0;
}

function verifySecret(req, res, next) {
  const expectedSecret = process.env.BOLNA_WEBHOOK_SECRET;

  // If the env var is absent or contains a URL (common misconfiguration where
  // the webhook URL was stored here instead of a real secret), skip verification.
  // Bolna doesn't send a secret header by default; the URL itself is the secret.
  if (!expectedSecret || expectedSecret.startsWith('http')) {
    return next();
  }

  const suppliedSecret = pickFirstNonEmpty(
    req.headers['x-bolna-secret'],
    req.query.secret,
    req.query.token,
    req.query.webhook_secret
  );

  if (suppliedSecret !== expectedSecret) {
    return res.status(401).json({ error: 'Invalid secret' });
  }
  next();
}

router.post('/', verifySecret, async (req, res) => {
  res.sendStatus(200);

  try {
    const body = req.body;
    // Bolna sends execution_id as the call identifier
    const vendorCallId = body.execution_id || body.id;
    const status = body.status || 'unknown';
    const applicationId = pickFirstNonEmpty(
      body.context_details?.applicationId,
      body.context_details?.application_id,
      body.context_details?.recipient_data?.applicationId,
      body.context_details?.recipient_data?.application_id,
      body.user_data?.applicationId,
      body.user_data?.application_id
    );

    console.log(`[bolna webhook] execution_id=${vendorCallId} status=${status}`);

    if (!vendorCallId) {
      console.error('[bolna webhook] No execution_id in payload');
      return;
    }

    // 1. Find call_log by vendor_call_id
    let callLog = null;
    const { data: exactMatch } = await supabase
      .from('call_logs')
      .select('*')
      .eq('vendor_call_id', vendorCallId)
      .eq('vendor', 'bolna')
      .maybeSingle();
    callLog = exactMatch;

    // 2. Fallback for vendor-managed retries that come back with a different execution id
    if (!callLog && applicationId) {
      const { data: recentLog } = await supabase
        .from('call_logs')
        .select('*')
        .eq('application_id', applicationId)
        .eq('vendor', 'bolna')
        .order('called_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      callLog = recentLog;
    }

    if (!callLog) {
      console.error(`[bolna webhook] No call_log for execution_id=${vendorCallId}`);
      return;
    }

    console.log(`[bolna webhook] Matched call_log id=${callLog.id} application_id=${callLog.application_id}`);

    // 2. Parse. Some Bolna webhooks arrive before post-call extractions are
    // populated; the execution API has the finalized extraction payload.
    let payloadForParsing = body;
    if (!hasExtractionData(body) && ['completed', 'call-disconnected'].includes(status) && vendorCallId) {
      try {
        const executionPayload = await getBolnaExecution(vendorCallId);
        if (hasExtractionData(executionPayload)) payloadForParsing = executionPayload;
      } catch (fetchError) {
        console.warn(`[bolna webhook] Failed to fetch finalized execution ${vendorCallId}: ${fetchError.message}`);
      }
    }

    const parsed = parseBolnaPayload(payloadForParsing);
    console.log(`[bolna webhook] outcome=${parsed.outcome} interested=${parsed.interested} summary=${parsed.summary?.slice(0,80)}`);

    const attemptSnapshot = buildBolnaAttemptSnapshot(payloadForParsing, parsed);
    const { attempts, latestAttempt, vendorCallIds } = mergeAttemptHistory(callLog.parsed_fields, attemptSnapshot);

    // 3. Update call_log
    const telephony = payloadForParsing.telephony_data || {};
    const mergedParsedFields = {
      ...mergeNonNullFields(callLog.parsed_fields, parsed.fields),
      attempts,
      vendor_call_ids: vendorCallIds,
      latest_attempt_key: latestAttempt?.attempt_key || null,
      latest_attempt_outcome: latestAttempt?.outcome || null,
    };
    const nextOutcome = pickPreferredOutcome(callLog.outcome, parsed.outcome);
    const nextSummary = parsed.summary || callLog.summary || null;
    const { error: logErr } = await supabase
      .from('call_logs')
      .update({
        vendor_call_id:   pickFirstNonEmpty(attemptSnapshot.vendor_call_id, vendorCallId, callLog.vendor_call_id),
        raw_payload:      payloadForParsing,
        parsed_fields:    mergedParsedFields,
        outcome:          nextOutcome,
        summary:          nextSummary,
        duration_seconds: toPositiveInteger(telephony.duration || payloadForParsing.conversation_duration || payloadForParsing.conversation_time) || null,
      })
      .eq('id', callLog.id);
    if (logErr) console.error('[bolna webhook] call_log update error:', logErr.message);

    // 4. Merge into aggregated_ai_fields
    const { data: app } = await supabase
      .from('applications')
      .select('aggregated_ai_fields, current_stage, ai_call_attempts, ai_call_attempt_limit, assigned_to')
      .eq('id', callLog.application_id)
      .single();

    const merged = {
      ...mergeNonNullFields(app.aggregated_ai_fields, parsed.fields),
      attempts,
      vendor_call_ids: vendorCallIds,
      latest_attempt_key: latestAttempt?.attempt_key || null,
      latest_attempt_outcome: latestAttempt?.outcome || null,
    };
    if (mergedParsedFields._decision_rules) merged._decision_rules = mergedParsedFields._decision_rules;
    const aiDecision = deriveAiDecision({ ...mergedParsedFields, interested: parsed.interested });
    if (aiDecision.ruleEvaluation) merged._decision_rule_evaluation = aiDecision.ruleEvaluation;
    if (parsed.summary)             merged._last_summary = parsed.summary;
    if (aiDecision.interested !== null) merged._interested = aiDecision.interested;
    else if (aiDecision.ruleEvaluation) delete merged._interested;

    const callDuration = toPositiveInteger(telephony.duration || payloadForParsing.conversation_duration || payloadForParsing.conversation_time);
    const hrFinalStatus = evaluateHrFinalStatus(mergedParsedFields, {
      durationSeconds: callDuration || null,
      outcome: parsed.outcome,
    });
    if (hrFinalStatus.status) merged._hr_final_status = hrFinalStatus;

    const { error: appErr } = await supabase
      .from('applications')
      .update({ aggregated_ai_fields: merged })
      .eq('id', callLog.application_id);
    if (appErr) console.error('[bolna webhook] application update error:', appErr.message);
    else console.log(`[bolna webhook] aggregated_ai_fields updated, keys=${Object.keys(merged).join(',')}`);

    // 5. Run state machine
    const enrichedCallLog = {
      ...callLog,
      outcome: nextOutcome,
      summary: nextSummary,
      parsed_fields: { ...mergedParsedFields, interested: parsed.interested },
    };
    const enrichedApp     = { ...app, id: callLog.application_id };
    await runCallingStateMachine(enrichedCallLog, enrichedApp);
  } catch (err) {
    console.error('[bolna webhook] Error:', err.message);
  }
});

module.exports = router;
