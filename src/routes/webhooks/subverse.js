'use strict';

const { Router } = require('express');
const supabase = require('../../config/supabase');
const { parseSubversePayload } = require('../../services/vendorParsers');
const { runCallingStateMachine } = require('../../services/callingStateMachine');
const { deriveAiDecision, evaluateHrFinalStatus } = require('../../services/aiDecision');
const {
  buildSubverseAttemptSnapshot,
  mergeAttemptHistory,
  mergeNonNullFields,
  pickFirstNonEmpty,
  pickPreferredOutcome,
  toPositiveInteger,
} = require('../../services/callAttemptHistory');

const router = Router();

// Optional secret validation — configure the header in Subverse dashboard:
// Key: x-subverse-secret  Value: <SUBVERSE_WEBHOOK_SECRET env var>
function verifySecret(req, res, next) {
  const secret = process.env.SUBVERSE_WEBHOOK_SECRET;
  if (secret && req.headers['x-subverse-secret'] !== secret) {
    return res.status(401).json({ error: 'Invalid secret' });
  }
  next();
}

router.post('/', verifySecret, async (req, res) => {
  // Respond immediately — Subverse requires < 5 s response time
  res.sendStatus(200);

  try {
    const body = req.body;
    // Real Subverse payload: { eventType, createdAt, data: { callId, customerNumber, ... } }
    const eventType = body.eventType || 'unknown';
    const eventData = body.data || {};
    const callId = eventData.callId || null;
    const customerNumber = eventData.customerNumber || null;
    const metadataApplicationId = pickFirstNonEmpty(
      eventData.metadata?.applicationId,
      eventData.metadata?.application_id
    );

    console.log(`[subverse webhook] eventType=${eventType} callId=${callId} customerNumber=${customerNumber}`);

    let callLog = null;

    // 1. Try to match by callId (current/latest attempt id)
    if (callId) {
      const { data } = await supabase
        .from('call_logs')
        .select('*')
        .eq('vendor_call_id', callId)
        .eq('vendor', 'subverse')
        .maybeSingle();
      callLog = data;
    }

    // 2. If metadata has applicationId, attach to that application's most recent Subverse call log.
    if (!callLog && metadataApplicationId) {
      const { data } = await supabase
        .from('call_logs')
        .select('*')
        .eq('application_id', metadataApplicationId)
        .eq('vendor', 'subverse')
        .order('called_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      callLog = data;
    }

    // 3. If no match yet, find by candidate phone number and attach to the most recent
    //    Subverse call log for any of the candidate's applications. This captures
    //    vendor-managed retries that come back with a different callId.
    if (!callLog && customerNumber) {
      const { data: candidate } = await supabase
        .from('candidates')
        .select('id')
        .eq('phone', customerNumber)
        .maybeSingle();

      if (candidate) {
        const { data: apps } = await supabase
          .from('applications')
          .select('id')
          .eq('candidate_id', candidate.id);

        const appIds = (apps || []).map(a => a.id);
        if (appIds.length > 0) {
          const { data: recentLog } = await supabase
            .from('call_logs')
            .select('*')
            .in('application_id', appIds)
            .eq('vendor', 'subverse')
            .order('called_at', { ascending: false })
            .limit(5);

          callLog = (recentLog || []).find((log) => {
            const ageMs = Date.now() - new Date(log.called_at).getTime();
            return ageMs <= 1000 * 60 * 60 * 48;
          }) || recentLog?.[0] || null;
        }
      }
    }

    if (!callLog) {
      console.error(`[subverse webhook] No call_log found for callId=${callId} customerNumber=${customerNumber}`);
      return;
    }

    console.log(`[subverse webhook] Matched call_log id=${callLog.id} application_id=${callLog.application_id}`);

    const parsed = parseSubversePayload(body);
    console.log(`[subverse webhook] parsed outcome=${parsed.outcome} summary=${parsed.summary?.slice(0,80)} interested=${parsed.interested}`);

    const attemptSnapshot = buildSubverseAttemptSnapshot(body, parsed);
    const { attempts, latestAttempt, vendorCallIds } = mergeAttemptHistory(callLog.parsed_fields, attemptSnapshot);

    const mergedParsedFields = {
      ...mergeNonNullFields(callLog.parsed_fields, parsed.fields),
      attempts,
      vendor_call_ids: vendorCallIds,
      latest_attempt_key: latestAttempt?.attempt_key || null,
      latest_attempt_outcome: latestAttempt?.outcome || null,
    };
    const nextOutcome = pickPreferredOutcome(callLog.outcome, parsed.outcome);
    const nextSummary = parsed.summary || callLog.summary || null;
    const nextDurationSeconds = toPositiveInteger(eventData.duration) ?? callLog.duration_seconds ?? null;

    // Update call log — also store callId so future webhooks for this call match directly
    const { error: logUpdateErr } = await supabase
      .from('call_logs')
      .update({
        vendor_call_id:   pickFirstNonEmpty(attemptSnapshot.vendor_call_id, callId, callLog.vendor_call_id),
        raw_payload:      body,
        parsed_fields:    mergedParsedFields,
        outcome:          nextOutcome,
        summary:          nextSummary,
        duration_seconds: nextDurationSeconds,
      })
      .eq('id', callLog.id);
    if (logUpdateErr) console.error('[subverse webhook] call_log update error:', logUpdateErr.message);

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

    const hrFinalStatus = evaluateHrFinalStatus(mergedParsedFields, {
      durationSeconds: nextDurationSeconds,
      outcome: parsed.outcome,
    });
    if (hrFinalStatus.status) merged._hr_final_status = hrFinalStatus;

    const { error: appUpdateErr } = await supabase
      .from('applications')
      .update({ aggregated_ai_fields: merged })
      .eq('id', callLog.application_id);
    if (appUpdateErr) console.error('[subverse webhook] application update error:', appUpdateErr.message);
    else console.log(`[subverse webhook] aggregated_ai_fields updated, keys=${Object.keys(merged).join(',')}`);

    const enrichedCallLog = {
      ...callLog,
      outcome: nextOutcome,
      summary: nextSummary,
      parsed_fields: { ...mergedParsedFields, interested: parsed.interested },
    };
    const enrichedApp     = { ...app, id: callLog.application_id };
    await runCallingStateMachine(enrichedCallLog, enrichedApp);
  } catch (err) {
    console.error('[subverse webhook] Error:', err.message);
  }
});

module.exports = router;
