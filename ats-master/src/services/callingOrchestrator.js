'use strict';

const supabase = require('../config/supabase');
const { triggerVendorCall } = require('./callingService');

const LIVE_CALL_OUTCOMES = ['queued', 'placed', 'ringing'];

const ELIGIBILITY_REASON = {
  NOT_FOUND: 'not_found',
  ARCHIVED: 'archived',
  CANDIDATE_MISSING: 'candidate_missing',
  DO_NOT_CALL: 'do_not_call',
  MISSING_PHONE: 'missing_phone',
  AI_ATTEMPT_LIMIT: 'ai_attempt_limit_reached',
  CALL_IN_PROGRESS: 'call_in_progress',
};

const ELIGIBILITY_REASON_MESSAGES = {
  [ELIGIBILITY_REASON.ARCHIVED]: 'Application is archived',
  [ELIGIBILITY_REASON.CANDIDATE_MISSING]: 'Candidate data missing',
  [ELIGIBILITY_REASON.DO_NOT_CALL]: 'Candidate is marked do_not_call',
  [ELIGIBILITY_REASON.MISSING_PHONE]: 'Candidate phone number is missing',
  [ELIGIBILITY_REASON.AI_ATTEMPT_LIMIT]: 'Maximum AI call attempts reached',
  [ELIGIBILITY_REASON.CALL_IN_PROGRESS]: 'A call is already in progress for this application',
};

function isMissingJobContextColumn(error) {
  const message = String(error?.message || '');
  return message.includes('context_fields') || message.includes('default_bot_config_id');
}

async function resolveBotConfig(botConfigId, { jobOpeningId } = {}) {
  let resolvedBotConfigId = botConfigId;

  if (!resolvedBotConfigId && jobOpeningId) {
    const { data: job } = await supabase
      .from('job_openings')
      .select('default_bot_config_id')
      .eq('id', jobOpeningId)
      .maybeSingle();
    resolvedBotConfigId = job?.default_bot_config_id || null;
  }

  let query = supabase.from('bot_configurations').select('*');
  if (resolvedBotConfigId) query = query.eq('id', resolvedBotConfigId);
  else query = query.eq('is_default', true);

  const { data: botConfig, error } = await query.maybeSingle();
  if (error || !botConfig) {
    return { botConfig: null, error: 'No bot configuration found. Configure one in Bot Manager.' };
  }

  return { botConfig, error: null };
}

async function fetchApplicationsForCalling({ applicationIds, filtersQuery }) {
  const buildQuery = (selectClause) => {
    let query = supabase
      .from('applications')
      .select(selectClause);

    if (applicationIds) {
      query = query.in('id', applicationIds);
    } else if (filtersQuery) {
      query = filtersQuery(query);
    }

    return query;
  };

  let { data, error } = await buildQuery('*, candidates!inner(*), job_openings(id, title, department, profile_code, location, context_fields, default_bot_config_id)');
  if (isMissingJobContextColumn(error)) {
    ({ data, error } = await buildQuery('*, candidates!inner(*), job_openings(id, title, department, profile_code, location)'));
  }
  if (error) throw error;
  return data || [];
}

async function fetchInProgressApplicationIds(applicationIds, windowMinutes = 30) {
  if (!Array.isArray(applicationIds) || applicationIds.length === 0) return new Set();

  const since = new Date(Date.now() - windowMinutes * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from('call_logs')
    .select('application_id')
    .in('application_id', applicationIds)
    .in('outcome', LIVE_CALL_OUTCOMES)
    .gte('called_at', since);

  if (error) throw error;
  return new Set((data || []).map((r) => r.application_id));
}

function getEligibilityReason(application, callType = 'ai', inProgressIds = new Set()) {
  if (!application) return ELIGIBILITY_REASON.NOT_FOUND;
  if (application.is_archived) return ELIGIBILITY_REASON.ARCHIVED;

  const candidate = application.candidates;
  if (!candidate) return ELIGIBILITY_REASON.CANDIDATE_MISSING;
  if (candidate.do_not_call) return ELIGIBILITY_REASON.DO_NOT_CALL;
  if (!candidate.phone) return ELIGIBILITY_REASON.MISSING_PHONE;

  const attemptLimit = Number(application.ai_call_attempt_limit || 2) || 2;
  if (callType === 'ai' && (application.ai_call_attempts || 0) >= attemptLimit) {
    return ELIGIBILITY_REASON.AI_ATTEMPT_LIMIT;
  }

  if (inProgressIds.has(application.id)) return ELIGIBILITY_REASON.CALL_IN_PROGRESS;
  return null;
}

async function triggerApplicationCall({ application, botConfig, callType = 'ai', calledBy = null }) {
  return triggerVendorCall({
    application,
    vendor: botConfig.vendor || 'subverse',
    callType,
    calledBy,
    botConfig,
  });
}

module.exports = {
  ELIGIBILITY_REASON,
  ELIGIBILITY_REASON_MESSAGES,
  fetchApplicationsForCalling,
  fetchInProgressApplicationIds,
  getEligibilityReason,
  resolveBotConfig,
  triggerApplicationCall,
};
