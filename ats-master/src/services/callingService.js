'use strict';

const supabase = require('../config/supabase');
const { setStage } = require('./callingStateMachine');
const { buildDecisionRulesSnapshot } = require('./aiDecision');
const { buildCallContext, getMissingMandatoryContextFields } = require('./callContext');
const fetch = (...args) => import('node-fetch').then(({ default: f }) => f(...args));

// ─── Subverse helpers ───────────────────────────────────────────────────────

function subverseHeaders() {
  return {
    'Content-Type': 'application/json',
    'x-api-key': process.env.SUBVERSE_API_KEY,
  };
}

function bolnaHeaders() {
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${process.env.BOLNA_API_KEY}`,
  };
}

/**
 * Fetch all agent blueprints from Subverse.
 * Returns an array of blueprint objects.
 */
async function getSubverseAgents() {
  const url = `${process.env.SUBVERSE_API_URL}/api/agent/blueprints`;
  const resp = await fetch(url, { headers: subverseHeaders() });
  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`Subverse agents API ${resp.status}: ${body}`);
  }
  return resp.json();
}

async function getBolnaAgents() {
  const resp = await fetch('https://api.bolna.ai/v2/agent/all', {
    headers: bolnaHeaders(),
  });
  if (!resp.ok) {
    const body = await resp.text();
    throw new Error(`Bolna agents API ${resp.status}: ${body}`);
  }
  return resp.json();
}

/**
 * Trigger a direct Subverse call (POST /api/call/trigger).
 * Returns the Subverse response including data.callId.
 */
async function triggerSubverseCall({ candidate, application, botConfig, contextData }) {
  const url = `${process.env.SUBVERSE_API_URL}/api/call/trigger`;

  const greeting = (botConfig?.greeting_prefix || 'Hi {{name}}, this is a call from our recruitment team.')
    .replace('{{name}}', candidate.full_name);

  const body = {
    phoneNumber:      candidate.phone,
    callerNumber:     '+919228055509',
    agentName:        botConfig?.agent_name,
    metadata: {
      ...contextData,
      email:         candidate.email || '',
      name:          candidate.full_name,
      candidateId:   candidate.id,
      applicationId: application.id,
    },
    noOfRetries:      botConfig?.no_of_retries   ?? 1,
    retryAfterHours:  botConfig?.retry_delay_hrs  ?? 0.5,
    startWorkingHour: botConfig?.start_hour       || '09:00',
    endWorkingHour:   botConfig?.end_hour         || '20:00',
    timezone:         botConfig?.timezone         || 'Asia/Kolkata',
    callPriority:     botConfig?.call_priority    ?? 3,
    callOnDate:       new Date().toISOString().slice(0, 10),
    options: {
      communicationMethod: 'two_way',
      initialMessage:   greeting,
      additionalContext: JSON.stringify(contextData),
    },
  };

  console.log(`[subverse trigger] url=${url} phone=${body.phoneNumber} agent=${body.agentName} date=${body.callOnDate}`);

  const resp = await fetch(url, {
    method: 'POST',
    headers: subverseHeaders(),
    body: JSON.stringify(body),
  });

  const json = await resp.json();
  console.log(`[subverse trigger] response=${JSON.stringify(json)}`);

  // Success: { responseCode: 200, message: "Call triggered successfully", data: { callId: "1234" } }
  // Error:   { responseCode: 4xx, message: "...", data: null }
  if (!resp.ok || (json.responseCode && json.responseCode !== 200)) {
    throw new Error(`Subverse trigger API ${json.responseCode || resp.status}: ${json.message || resp.statusText}`);
  }

  return json;
}

// ─── Bolna helpers ──────────────────────────────────────────────────────────

// Bolna agents reference variables as ${variable_name} in their prompts.
// buildCallContext() produces camelCase keys; this adds the snake_case aliases
// that agent prompts actually use, without removing the originals.
function buildBolnaUserData(contextData, candidate) {
  return {
    ...contextData,
    candidate_name:   contextData.name          || candidate?.full_name || '',
    location:         contextData.candidateLocation || contextData.hiringCity || '',
    hiring_city:      contextData.hiringCity     || '',
    job_location:     contextData.hiringCity     || '',
    hiring_position:  contextData.jobTitle       || '',
    source:           contextData.candidateSource || candidate?.source || '',
    source_platform:  contextData.candidateSource || candidate?.source || '',
    candidate_source: contextData.candidateSource || candidate?.source || '',
    profile_code:     contextData.jobProfileCode || '',
    notice_period:    contextData.noticePeriod   || '',
    candidate_location: contextData.candidateLocation || '',
    current_city:     contextData.candidateLocation || '',
  };
}

async function triggerBolnaCall({ candidate, application, botConfig, contextData }) {
  const url = 'https://api.bolna.ai/call';

  const body = {
    agent_id:               botConfig?.agent_id,
    recipient_phone_number: candidate.phone,
    from_phone_number:      '+918031139161',
    user_data: buildBolnaUserData(contextData, candidate),
    retry_config: {
      max_retries: botConfig?.no_of_retries ?? 1,
    },
  };

  console.log(`[bolna trigger] url=${url} phone=${body.recipient_phone_number} agent=${body.agent_id}`);

  const resp = await fetch(url, {
    method: 'POST',
    headers: bolnaHeaders(),
    body: JSON.stringify(body),
  });

  const json = await resp.json();
  console.log(`[bolna trigger] response=${JSON.stringify(json)}`);

  // Success: { message, status: "queued", execution_id }
  if (!resp.ok) {
    throw new Error(`Bolna API ${resp.status}: ${json.message || resp.statusText}`);
  }

  return json;
}

/**
 * Fetch a Bolna execution by ID and return the raw data.
 * Used for polling / manual refresh.
 */
async function getBolnaExecution(executionId) {
  const resp = await fetch(`https://api.bolna.ai/executions/${executionId}`, {
    headers: { Authorization: `Bearer ${process.env.BOLNA_API_KEY}` },
  });
  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Bolna executions API ${resp.status}: ${text}`);
  }
  return resp.json();
}

// ─── Main exported function ─────────────────────────────────────────────────

/**
 * Trigger a vendor call, log it, and increment ai_call_attempts.
 */
async function triggerVendorCall({ application, vendor, callType, calledBy, botConfig }) {
  const candidate = application.candidates || application.candidate;
  const missingFields = getMissingMandatoryContextFields({ application, botConfig });
  if (missingFields.length > 0) {
    const err = new Error(`Missing mandatory call context: ${missingFields.map((field) => field.label).join(', ')}`);
    err.code = 'MISSING_MANDATORY_CONTEXT';
    err.missingFields = missingFields;
    throw err;
  }

  const contextData = buildCallContext({ application, botConfig });

  let vendorResponse;
  if (vendor === 'subverse') {
    vendorResponse = await triggerSubverseCall({ candidate, application, botConfig, contextData });
  } else if (vendor === 'bolna') {
    vendorResponse = await triggerBolnaCall({ candidate, application, botConfig, contextData });
  } else {
    throw new Error(`Unknown vendor: ${vendor}`);
  }

  // Subverse: { data: { callId } }  |  Bolna: { execution_id }
  const vendorCallId = vendorResponse?.execution_id
    || vendorResponse?.data?.callId
    || vendorResponse?.call_id
    || vendorResponse?.id
    || null;
  const jobOpening = application.job_openings || application.job_opening;
  const decisionRules = buildDecisionRulesSnapshot(botConfig);

  // Insert call_log
  const { data: callLog, error: logError } = await supabase
    .from('call_logs')
    .insert({
      application_id:  application.id,
      call_type:       callType,
      vendor,
      vendor_call_id:  vendorCallId,
      outcome:         'triggered',
      called_by:       calledBy || null,
      bot_name:        botConfig?.agent_name || null,
      candidate_phone: candidate?.phone || null,
      profile_name:    jobOpening?.job_profiles?.name || jobOpening?.title || null,
      parsed_fields:   decisionRules ? { _decision_rules: decisionRules } : {},
    })
    .select()
    .single();

  if (logError) throw logError;

  // Increment ai_call_attempts for AI calls
  if (callType === 'ai') {
    await supabase
      .from('applications')
      .update({ ai_call_attempts: (application.ai_call_attempts || 0) + 1 })
      .eq('id', application.id);

    if (application.current_stage === 'resume_screening') {
      try {
        await setStage(application.id, 'resume_screening', 'ai_call', calledBy || null, 'AI call started');
      } catch (err) {
        console.warn(`[calling] Failed to move application ${application.id} to ai_call: ${err.message}`);
      }
    }
  }

  return callLog;
}

module.exports = { triggerVendorCall, getBolnaExecution, getBolnaAgents, getSubverseAgents };
