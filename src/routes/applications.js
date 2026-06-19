'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');
const { setStage } = require('../services/callingStateMachine');
const { requireRole } = require('../middleware/requireRole');
const { applyApplicationFilters, sanitizeSort } = require('../services/applicationQuery');
const { getDisplayStageKey } = require('../services/applicationStageDisplay');
const { listAuditLogsForEntity, logAuditEvent } = require('../services/auditLog');
const {
  getMissingMandatoryContextFields,
  normalizeKey,
  normalizeMandatoryContextFields,
} = require('../services/callContext');
const { getApplicableBotsForJob } = require('../services/botSelection');
const {
  evaluateHrFinalStatus,
  normalizeBooleanish,
  normalizeDecisionFieldKey,
} = require('../services/aiDecision');

// getFieldValue: normalised key lookup into an aiFields object
function getFieldValue(fields, key) {
  if (!fields || typeof fields !== 'object') return undefined;
  if (Object.prototype.hasOwnProperty.call(fields, key)) return fields[key];
  const nk = normalizeDecisionFieldKey(key);
  for (const [k, v] of Object.entries(fields)) {
    if (normalizeDecisionFieldKey(k) === nk) return v;
  }
  return undefined;
}

const router = Router();

const ALLOWED_STAGES = [
  'resume_screening', 'ai_call',
  'callback_requested', 'human_call', 'r1', 'r2', 'selected', 'rejected', 'on_hold',
];

function uniqueArray(values) {
  return Array.from(new Set(Array.isArray(values) ? values.filter(Boolean) : []));
}

function dbFilterShape(filters = {}) {
  return filters.current_stage ? { ...filters, current_stage: undefined } : filters;
}

// Batch-fetch the latest AI call log for a set of applications and attach it
// as _latest_call_log. Only fetches for the apps passed in (current page slice).
async function attachLatestCallLogs(supabaseClient, applications) {
  if (!applications || !applications.length) return applications;
  const appIds = applications.map((a) => a.id);
  const { data: cls } = await supabaseClient
    .from('call_logs')
    .select('id, application_id, outcome, called_at, duration_seconds, parsed_fields, call_type, summary')
    .in('application_id', appIds)
    .eq('call_type', 'ai')
    .order('called_at', { ascending: false });

  const latestByApp = new Map();
  for (const cl of (cls || [])) {
    if (!latestByApp.has(cl.application_id)) latestByApp.set(cl.application_id, cl);
  }
  return applications.map((app) => ({ ...app, _latest_call_log: latestByApp.get(app.id) || null }));
}

function applyDisplayStageFilter(applications, filters = {}) {
  if (!filters.current_stage) return applications;
  return applications.filter((application) => getDisplayStageKey(application) === filters.current_stage);
}

function sortApplicationsByLastCalled(applications, ascending) {
  return [...applications].sort((a, b) => {
    const left = a.last_called_at ? new Date(a.last_called_at).getTime() : null;
    const right = b.last_called_at ? new Date(b.last_called_at).getTime() : null;
    if (left === null && right === null) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return ascending ? left - right : right - left;
  });
}

const VALID_HR_STATUSES = new Set([
  'no_response', 'low_engagement', 'callback_requested',
  'incomplete_call', 'confirmation_pending', 'shortlisted', 'not_shortlisted',
  'r1', 'r2',
]);

const EXTRACTION_KEYS_FILTER = new Set([
  'is_completed', 'is_confirmation_pending', 'callback_requested',
  'salary_fit', 'location_fit', 'role_fit',
  'hr_screening_call_status', 'screening_result', // legacy Bolna bots
]);
const QUES_SUB_SUFFIXES_LIST = [
  '_objective', '_subjective', '_validation',
  '_confidence', '_confidence_label',
  '_reasoning_objective', '_reasoning_subjective',
];

function hasExtractionDataIn(fields) {
  if (!fields || typeof fields !== 'object') return false;
  return Object.keys(fields).some((k) => {
    const nk = normalizeDecisionFieldKey(k);
    return EXTRACTION_KEYS_FILTER.has(nk) ||
      (nk.startsWith('ques') && !QUES_SUB_SUFFIXES_LIST.some((s) => nk.endsWith(s)));
  });
}

function evaluateFieldsWithLegacyFallback(fields) {
  const result = evaluateHrFinalStatus(fields, { durationSeconds: null, outcome: '' });
  if (result.status) return result.status;
  // Legacy: Hr_Screening_Call_Status / screening_result
  const legacyRaw = getFieldValue(fields, 'Hr_Screening_Call_Status') ??
                    getFieldValue(fields, 'hr_screening_call_status') ??
                    getFieldValue(fields, 'screening_result') ?? null;
  if (legacyRaw) {
    const s = String(legacyRaw).trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (s === 'shortlisted' || s === 'interested') return 'shortlisted';
    if (['not_shortlisted', 'rejected', 'not_interested'].includes(s)) return 'not_shortlisted';
    if (s === 'callback_requested' || s === 'call_back_requested') return 'callback_requested';
    if (s === 'confirmation_pending') return 'confirmation_pending';
    if (s === 'incomplete_call') return 'incomplete_call';
  }
  return null;
}

function computeHrStatusForApplication(aiFields, latestCallLog = null) {
  if (!aiFields || typeof aiFields !== 'object') return null;

  // 1. Manual override
  const manual = aiFields._manual_hr_status;
  if (manual && VALID_HR_STATUSES.has(manual)) return manual;

  // Callback_Requested wins over voicemail — check latest call first, then aggregated fields
  const cbFields = (latestCallLog?.parsed_fields && hasExtractionDataIn(latestCallLog.parsed_fields))
    ? latestCallLog.parsed_fields
    : aiFields;
  if (normalizeBooleanish(getFieldValue(cbFields, 'Callback_Requested')) === true) return 'callback_requested';

  // 2. Voicemail — always wins (unless overridden by Callback_Requested above)
  if (normalizeBooleanish(getFieldValue(aiFields, 'Is_Voicemail')) === true) return 'no_response';

  // 3. Duration — prefer latest call log, fall back to aggregated field
  const rawDur = latestCallLog
    ? (latestCallLog.duration_seconds ?? latestCallLog.parsed_fields?.duration ?? null)
    : (aiFields.duration ?? aiFields.Duration ?? null);
  const dur = (rawDur !== null && rawDur !== '') ? Number(rawDur) : NaN;
  // duration = 0 → No Response only when no screening data exists at all.
  if (Number.isFinite(dur) && dur === 0) {
    const hasAnyScreening = hasExtractionDataIn(latestCallLog?.parsed_fields) ||
                            hasExtractionDataIn(aiFields);
    if (!hasAnyScreening) return 'no_response';
  }
  if (Number.isFinite(dur) && dur < 15) return 'low_engagement';

  // 4. Use latest call's parsed_fields if it has extraction data (most accurate)
  //    otherwise fall back to aggregated aiFields
  const latestParsed = latestCallLog?.parsed_fields || null;
  const fieldsToEval = (latestParsed && hasExtractionDataIn(latestParsed))
    ? latestParsed
    : (hasExtractionDataIn(aiFields) ? aiFields : null);

  if (!fieldsToEval) {
    // No extraction data — outcome-based fallback
    const outcome = String(
      latestCallLog ? (latestCallLog.outcome || '') : (aiFields.latest_attempt_outcome || '')
    ).toLowerCase();
    if (['no_answer', 'busy', 'failed'].includes(outcome)) {
      const hasConversation = !!(aiFields.transcript || aiFields.Transcript ||
                                  aiFields.summary || aiFields.Summary ||
                                  latestCallLog?.summary);
      if (!hasConversation) return 'no_response';
    }
    return null;
  }

  return evaluateFieldsWithLegacyFallback(fieldsToEval);
}

// Batch-fetch latest call logs, attach them, then filter by HR status.
// Returns apps WITH _latest_call_log already attached so the caller needn't re-fetch.
async function applyHrStatusFilter(supabaseClient, applications, hrStatus) {
  if (!hrStatus || !applications.length) return applications;

  const withCallLogs = await attachLatestCallLogs(supabaseClient, applications);
  return withCallLogs.filter((app) =>
    computeHrStatusForApplication(app.aggregated_ai_fields, app._latest_call_log) === hrStatus
  );
}

function buildChangedFieldMap(before, after, fields) {
  const changes = {};
  for (const field of fields) {
    if ((before?.[field] ?? null) !== (after?.[field] ?? null)) {
      changes[field] = {
        from: before?.[field] ?? null,
        to: after?.[field] ?? null,
      };
    }
  }
  return changes;
}

async function getInterviewerApplicationIds(userId) {
  const { data, error } = await supabase
    .from('interviews')
    .select('application_id')
    .eq('interviewer_user_id', userId);
  if (error) throw error;
  return Array.from(new Set((data || []).map((row) => row.application_id).filter(Boolean)));
}

async function ensureApplicationAccess(user, applicationId) {
  if (!user || ['admin', 'recruiter_lead', 'recruiter', 'ai_specialist'].includes(user.role)) {
    return true;
  }
  if (user.role !== 'interviewer') return false;
  const { data, error } = await supabase
    .from('interviews')
    .select('id')
    .eq('application_id', applicationId)
    .eq('interviewer_user_id', user.id)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

function isMissingContextFieldsColumn(error) {
  const message = String(error?.message || '');
  return message.includes('context_fields') || message.includes('default_bot_config_id');
}

function isMissingMandatoryContextColumn(error) {
  return String(error?.message || '').includes('mandatory_context_fields');
}

function buildMissingContextMessage(missingFields) {
  return `Missing mandatory call context: ${missingFields.map((field) => field.label).join(', ')}`;
}

async function loadApplicationContextRequirements(jobOpeningId) {
  let jobResult = await supabase
    .from('job_openings')
    .select('id, title, department, profile_code, location, context_fields, default_bot_config_id')
    .eq('id', jobOpeningId)
    .maybeSingle();

  if (isMissingContextFieldsColumn(jobResult.error)) {
    jobResult = await supabase
      .from('job_openings')
      .select('id, title, department, profile_code, location')
      .eq('id', jobOpeningId)
      .maybeSingle();
  }

  if (jobResult.error || !jobResult.data) {
    return {
      error: jobResult.error ? 'Failed to load job opening' : 'Job opening not found',
      status: jobResult.error ? 500 : 404,
    };
  }

  const { data: botConfigs, error: botError } = await supabase
    .from('bot_configurations')
    .select('id, agent_name, agent_id, job_opening_id, is_default, mandatory_context_fields');

  if (botError && !isMissingMandatoryContextColumn(botError)) {
    return { error: 'Failed to load bot context requirements', status: 500 };
  }

  const requiredFields = normalizeMandatoryContextFields(getApplicableBotsForJob(botConfigs, jobResult.data)
    .flatMap((bot) => Array.isArray(bot.mandatory_context_fields)
      ? bot.mandatory_context_fields
      : normalizeMandatoryContextFields(bot.mandatory_context_fields)));

  return {
    job: jobResult.data,
    requiredFields,
  };
}

async function handleBulkContext(req, res) {
  const { job_opening_id, context_updates, application_ids } = req.body;

  if (!job_opening_id) return res.status(400).json({ error: 'job_opening_id is required' });
  if (!context_updates || typeof context_updates !== 'object' || Array.isArray(context_updates)) {
    return res.status(400).json({ error: 'context_updates must be a key/value object' });
  }
  const updateKeys = Object.keys(context_updates).filter((k) => context_updates[k] !== undefined);
  if (!updateKeys.length) return res.status(400).json({ error: 'context_updates must have at least one field' });

  const sanitized = {};
  for (const key of updateKeys) {
    sanitized[key] = context_updates[key] === null ? null : String(context_updates[key]).trim() || null;
  }

  const requirements = await loadApplicationContextRequirements(job_opening_id);
  if (requirements.error) return res.status(requirements.status).json({ error: requirements.error });

  const missingJobFields = getMissingMandatoryContextFields({
    application: {
      job_opening_id,
      job_openings: requirements.job,
      upload_context: sanitized,
      candidates: {},
    },
    mandatoryFields: requirements.requiredFields,
  }).filter((field) => field.source === 'job');

  if (missingJobFields.length > 0) {
    return res.status(400).json({
      error: buildMissingContextMessage(missingJobFields),
      missing_fields: missingJobFields,
    });
  }

  const jobColumnUpdates = {};
  if ('job_location' in sanitized) jobColumnUpdates.location = sanitized.job_location;
  if ('job_department' in sanitized) jobColumnUpdates.department = sanitized.job_department;

  const customJobContextUpdates = {};
  for (const [key, value] of Object.entries(sanitized)) {
    if (!['job_location', 'job_department', 'job_title', 'job_profile_code'].includes(key)) {
      customJobContextUpdates[key] = value;
    }
  }

  if (Object.keys(customJobContextUpdates).length > 0) {
    jobColumnUpdates.context_fields = {
      ...(requirements.job.context_fields || {}),
      ...customJobContextUpdates,
    };
  }

  if (Object.keys(jobColumnUpdates).length > 0) {
    const { error: jobUpdateError } = await supabase
      .from('job_openings')
      .update(jobColumnUpdates)
      .eq('id', job_opening_id);

    if (jobUpdateError && !isMissingContextFieldsColumn(jobUpdateError)) {
      return res.status(500).json({ error: 'Failed to update job call fields' });
    }
  }

  let query = supabase
    .from('applications')
    .select('id, upload_context')
    .eq('job_opening_id', job_opening_id)
    .eq('is_archived', false);

  if (Array.isArray(application_ids) && application_ids.length > 0) {
    query = query.in('id', application_ids);
  }

  const { data: apps, error: fetchError } = await query;
  if (fetchError) return res.status(500).json({ error: fetchError.message });

  let updated = 0;
  await Promise.all(
    (apps || []).map(async (app) => {
      const merged = { ...(app.upload_context || {}), ...sanitized };
      const { error } = await supabase
        .from('applications')
        .update({ upload_context: merged })
        .eq('id', app.id);
      if (!error) updated++;
    })
  );

  await logAuditEvent({
    entityType: 'application',
    entityId: job_opening_id,
    actionType: 'bulk_context_updated',
    summary: `Bulk set call context for ${updated} application(s): ${updateKeys.join(', ')}`,
    metadata: { job_opening_id, context_updates: sanitized, count: updated },
    actorId: req.user?.id || null,
  });

  res.json({ updated });
}

// GET /applications
router.get('/', async (req, res) => {
  const {
    job_opening_id, assigned_to, current_stage, hr_status, screening_result, source,
    created_from, created_to, call_from, call_to, search,
    ai_field_key, ai_field_value, ai_field_operator,
    show_archived = 'false',
    page = 1, limit = 20, sort_by = 'created_at', sort_order = 'desc',
  } = req.query;

  const safePage = Math.max(parseInt(page, 10) || 1, 1);
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const offset = (safePage - 1) * safeLimit;
  const { sortBy, sortOrder } = sanitizeSort(sort_by, sort_order);
  const ascending = sortOrder === 'asc';
  const wantsDisplayStageFilter = !!current_stage;
  const wantsHrStatusFilter = !!(hr_status && VALID_HR_STATUSES.has(hr_status));
  const wantsLastCalledSort = sortBy === 'last_called_at';
  const needsFullFetch = wantsDisplayStageFilter || wantsHrStatusFilter || wantsLastCalledSort;

  let query = supabase
    .from('applications')
    .select(
      '*, candidates!inner(full_name, email, phone, source, uploaded_at_effective), job_openings(title, department, default_bot_config_id)',
      { count: needsFullFetch ? undefined : 'exact' }
    );

  if (!wantsLastCalledSort) {
    query = query.order(sortBy, { ascending });
  }

  if (!needsFullFetch) {
    query = query.range(offset, offset + safeLimit - 1);
  }

  if (req.user.role === 'interviewer') {
    const interviewerApplicationIds = await getInterviewerApplicationIds(req.user.id);
    if (!interviewerApplicationIds.length) {
      return res.json({ data: [], total: 0, page: safePage, limit: safeLimit });
    }
    query = query.in('id', interviewerApplicationIds);
  }

  // Call Trigger date range: filter by applications that had a call in the given window
  if (call_from || call_to) {
    let callQuery = supabase.from('call_logs').select('application_id');
    if (call_from) callQuery = callQuery.gte('called_at', call_from);
    if (call_to) callQuery = callQuery.lte('called_at', call_to);
    const { data: callLogRows, error: callLogErr } = await callQuery;
    if (callLogErr) return res.status(500).json({ error: 'Failed to filter by call date' });
    const callAppIds = [...new Set((callLogRows || []).map((r) => r.application_id).filter(Boolean))];
    if (!callAppIds.length) return res.json({ data: [], total: 0, page: safePage, limit: safeLimit });
    query = query.in('id', callAppIds);
  }

  query = applyApplicationFilters(query, {
    job_opening_id,
    assigned_to,
    current_stage: wantsDisplayStageFilter ? undefined : current_stage,
    screening_result,
    source,
    created_from,
    created_to,
    ai_field_key,
    ai_field_value,
    ai_field_operator,
    search,
  }, {
    includeArchived: show_archived === 'true',
    userRole: req.user.role,
  });

  const { data, error, count } = await query;
  if (error) return res.status(500).json({ error: error.message || 'Failed to fetch applications' });

  let applications = data || [];

  if (wantsLastCalledSort && applications.length > 0) {
    const applicationIds = applications.map((application) => application.id);
    const { data: callLogs, error: callLogError } = await supabase
      .from('call_logs')
      .select('application_id, called_at')
      .in('application_id', applicationIds)
      .order('called_at', { ascending: false });

    if (callLogError) return res.status(500).json({ error: callLogError.message || 'Failed to sort applications by last call' });

    const lastCalledByApplication = new Map();
    for (const callLog of callLogs || []) {
      if (!lastCalledByApplication.has(callLog.application_id)) {
        lastCalledByApplication.set(callLog.application_id, callLog.called_at);
      }
    }

    applications = applications.map((application) => ({
      ...application,
      last_called_at: lastCalledByApplication.get(application.id) || null,
    }));
  }

  // ─── compute final page slice ────────────────────────────────────────────────
  let finalSlice, finalTotal;

  if (wantsDisplayStageFilter) {
    let filtered = applications.filter((a) => getDisplayStageKey(a) === current_stage);
    if (wantsHrStatusFilter) filtered = await applyHrStatusFilter(supabase, filtered, hr_status);
    if (wantsLastCalledSort) filtered = sortApplicationsByLastCalled(filtered, ascending);
    finalSlice = filtered.slice(offset, offset + safeLimit);
    finalTotal = filtered.length;
  } else if (wantsHrStatusFilter) {
    let filtered = await applyHrStatusFilter(supabase, applications, hr_status);
    if (wantsLastCalledSort) filtered = sortApplicationsByLastCalled(filtered, ascending);
    finalSlice = filtered.slice(offset, offset + safeLimit);
    finalTotal = filtered.length;
  } else if (wantsLastCalledSort) {
    const sorted = sortApplicationsByLastCalled(applications, ascending);
    finalSlice = sorted.slice(offset, offset + safeLimit);
    finalTotal = sorted.length;
  } else {
    finalSlice = applications; // DB query already applied .range()
    finalTotal = count;
  }

  // Attach latest AI call log to each app on the current page so the frontend
  // badge uses the same data as the filter — no more mismatch.
  // Skip if applyHrStatusFilter already attached them.
  if (finalSlice.length > 0 && finalSlice[0]._latest_call_log === undefined) {
    finalSlice = await attachLatestCallLogs(supabase, finalSlice);
  }

  return res.json({ data: finalSlice, total: finalTotal, page: safePage, limit: safeLimit });
});

// POST /applications
router.post('/', async (req, res) => {
  const { candidate_id, job_opening_id, assigned_to, upload_context } = req.body;
  if (!candidate_id || !job_opening_id) {
    return res.status(400).json({ error: 'candidate_id and job_opening_id are required' });
  }
  const sanitizedUploadContext = upload_context && typeof upload_context === 'object' && !Array.isArray(upload_context)
    ? Object.fromEntries(Object.entries(upload_context).map(([key, value]) => [
        key,
        value === null ? null : String(value).trim() || null,
      ]))
    : {};

  const [candidateResult, requirements] = await Promise.all([
    supabase
      .from('candidates')
      .select('*')
      .eq('id', candidate_id)
      .maybeSingle(),
    loadApplicationContextRequirements(job_opening_id),
  ]);

  if (candidateResult.error) return res.status(500).json({ error: 'Failed to load candidate' });
  if (!candidateResult.data) return res.status(404).json({ error: 'Candidate not found' });
  if (requirements.error) return res.status(requirements.status).json({ error: requirements.error });

  const missingFields = getMissingMandatoryContextFields({
    application: {
      candidate_id,
      job_opening_id,
      candidates: candidateResult.data,
      job_openings: requirements.job,
      upload_context: sanitizedUploadContext,
    },
    mandatoryFields: requirements.requiredFields,
  });

  if (missingFields.length > 0) {
    return res.status(400).json({
      error: buildMissingContextMessage(missingFields),
      missing_fields: missingFields,
    });
  }

  const { data, error } = await supabase
    .from('applications')
    .insert({
      candidate_id,
      job_opening_id,
      assigned_to: assigned_to || null,
      ...(Object.keys(sanitizedUploadContext).length ? { upload_context: sanitizedUploadContext } : {}),
    })
    .select()
    .single();

  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'Application already exists' });
    return res.status(500).json({ error: 'Failed to create application' });
  }

  await supabase.from('stage_history').insert({
    application_id: data.id,
    from_stage: null,
    to_stage: 'resume_screening',
    changed_by: req.user.id,
  });

  await logAuditEvent({
    entityType: 'application',
    entityId: data.id,
    actionType: 'application_created',
    summary: 'Application created',
    metadata: {
      candidate_id,
      job_opening_id,
      assigned_to: assigned_to || null,
    },
    actorId: req.user.id,
  });

  res.status(201).json(data);
});

// PATCH /applications/bulk-context
// Keep this before /applications/:id so Express does not treat "bulk-context" as an id.
router.patch('/bulk-context', requireRole('admin', 'recruiter_lead', 'recruiter'), handleBulkContext);

// GET /applications/:id
router.get('/:id', async (req, res) => {
  if (!(await ensureApplicationAccess(req.user, req.params.id))) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const { data, error } = await supabase
    .from('applications')
    .select(`
      *,
      candidates(*),
      job_openings(*),
      users!applications_assigned_to_fkey(name, email),
      stage_history(*),
      call_logs(*),
      interview_feedback(*),
      follow_ups(*),
      interviews(*),
      notification_events(*)
    `)
    .eq('id', req.params.id)
    .single();

  // sort nested arrays
  if (data) {
    data.stage_history  = (data.stage_history  || []).sort((a,b) => new Date(a.changed_at)  - new Date(b.changed_at));
    data.call_logs      = (data.call_logs      || []).sort((a,b) => new Date(b.called_at)   - new Date(a.called_at));
    data.interview_feedback = (data.interview_feedback || []).sort((a,b) => new Date(a.submitted_at) - new Date(b.submitted_at));
    data.follow_ups     = (data.follow_ups     || []).sort((a,b) => new Date(a.scheduled_at) - new Date(b.scheduled_at));
    data.audit_logs = await listAuditLogsForEntity('application', data.id);
    data.candidate_audit_logs = await listAuditLogsForEntity('candidate', data.candidate_id);
  }

  if (error || !data) return res.status(404).json({ error: 'Application not found' });
  res.json(data);
});

// PATCH /applications/:id
router.patch('/:id', requireRole('admin', 'recruiter_lead', 'recruiter'), async (req, res) => {
  const allowed = ['assigned_to', 'screening_result', 'overall_feedback', 'current_stage', 'job_opening_id'];
  const updates = {};
  for (const key of allowed) {
    if (key in req.body) updates[key] = req.body[key] || null;
  }
  if (req.body.upload_context && typeof req.body.upload_context === 'object' && !Array.isArray(req.body.upload_context)) {
    updates.upload_context = Object.fromEntries(Object.entries(req.body.upload_context).map(([key, value]) => [
      normalizeKey(key),
      typeof value === 'string' ? value.trim() : value,
    ]));
  }

  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: 'No allowed fields provided' });
  }

  const { data: current, error: currentError } = await supabase
    .from('applications')
    .select('id, candidate_id, job_opening_id, assigned_to, screening_result, overall_feedback, current_stage, upload_context')
    .eq('id', req.params.id)
    .maybeSingle();

  if (currentError) return res.status(500).json({ error: 'Failed to load application' });
  if (!current) return res.status(404).json({ error: 'Application not found' });

  // Fetch current stage if we might be changing it
  if (updates.current_stage) {
    if (current && current.current_stage !== updates.current_stage) {
      updates.stage_updated_at = new Date().toISOString();
      await supabase.from('stage_history').insert({
        application_id: req.params.id,
        from_stage: current.current_stage,
        to_stage: updates.current_stage,
        changed_by: req.user.id,
      });
    }
  }
  if (updates.upload_context) {
    updates.upload_context = { ...(current.upload_context || {}), ...updates.upload_context };
  }

  const { data, error } = await supabase
    .from('applications')
    .update(updates)
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'Application already exists for this candidate and job opening' });
    return res.status(500).json({ error: 'Failed to update application' });
  }

  const changes = buildChangedFieldMap(current, data, [
    'assigned_to',
    'screening_result',
    'overall_feedback',
    'current_stage',
    'job_opening_id',
    'upload_context',
  ]);

  if (Object.keys(changes).length > 0) {
    await logAuditEvent({
      entityType: 'application',
      entityId: data.id,
      actionType: 'application_updated',
      summary: `Application details updated (${Object.keys(changes).length} field${Object.keys(changes).length === 1 ? '' : 's'})`,
      metadata: { changes },
      actorId: req.user.id,
    });
  }

  res.json(data);
});

// PATCH /applications/:id/stage
router.patch('/:id/stage', async (req, res) => {
  const { to_stage, reason } = req.body;

  if (!to_stage || !ALLOWED_STAGES.includes(to_stage)) {
    return res.status(400).json({ error: `Invalid stage. Allowed: ${ALLOWED_STAGES.join(', ')}` });
  }

  const { data: current, error: fetchErr } = await supabase
    .from('applications')
    .select('current_stage')
    .eq('id', req.params.id)
    .single();

  if (fetchErr || !current) return res.status(404).json({ error: 'Application not found' });

  await setStage(req.params.id, current.current_stage, to_stage, req.user.id, reason || null);

  const { data: updated } = await supabase
    .from('applications')
    .select('*')
    .eq('id', req.params.id)
    .single();

  res.json(updated);
});

// PATCH /applications/:id/archive  — admin only: toggle archive
router.patch('/:id/archive', requireRole('admin', 'recruiter_lead'), async (req, res) => {
  const { data: current, error: fetchErr } = await supabase
    .from('applications')
    .select('is_archived')
    .eq('id', req.params.id)
    .single();

  if (fetchErr || !current) return res.status(404).json({ error: 'Application not found' });

  const { data, error } = await supabase
    .from('applications')
    .update({ is_archived: !current.is_archived })
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: 'Failed to update application' });
  res.json(data);
});

// PATCH /applications/:id/hr-status  — set manual HR screening status override
router.patch('/:id/hr-status', requireRole('admin', 'recruiter_lead', 'recruiter'), async (req, res) => {
  const { status } = req.body;
  const VALID = ['no_response', 'low_engagement', 'callback_requested', 'incomplete_call',
                 'confirmation_pending', 'shortlisted', 'not_shortlisted', 'r1', 'r2', null];
  if (!VALID.includes(status)) return res.status(400).json({ error: 'Invalid status value' });

  const { data: app } = await supabase
    .from('applications')
    .select('aggregated_ai_fields')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!app) return res.status(404).json({ error: 'Application not found' });

  const updated = { ...(app.aggregated_ai_fields || {}) };
  if (status === null) {
    delete updated._manual_hr_status;
  } else {
    updated._manual_hr_status = status;
  }

  const { error } = await supabase
    .from('applications')
    .update({ aggregated_ai_fields: updated })
    .eq('id', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ status });
});

// DELETE /applications/:id  — admin only: hard delete
router.delete('/:id', requireRole('admin', 'recruiter_lead'), async (req, res) => {
  const { data: existing, error: fetchError } = await supabase
    .from('applications')
    .select('id')
    .eq('id', req.params.id)
    .maybeSingle();

  if (fetchError) return res.status(500).json({ error: 'Failed to load application' });
  if (!existing) return res.status(404).json({ error: 'Application not found' });

  const { error } = await supabase
    .from('applications')
    .delete()
    .eq('id', req.params.id);

  if (error) {
    console.error('[delete application] Supabase error:', error.message, error.details, error.hint);
    return res.status(500).json({ error: error.message || 'Failed to delete application' });
  }
  res.sendStatus(204);
});

// PATCH /applications/:id/reset-ai-attempts  — admin only: reset AI call counter
router.patch('/:id/reset-ai-attempts', requireRole('admin', 'recruiter_lead'), async (req, res) => {
  const { data, error } = await supabase
    .from('applications')
    .update({ ai_call_attempts: 0 })
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: 'Failed to reset AI attempts' });
  res.json(data);
});


// POST /applications/bulk-ai-limit - admin / hr_head only
router.post('/bulk-ai-limit', requireRole('admin', 'recruiter_lead'), async (req, res) => {
  const {
    target_mode,
    application_ids,
    excluded_application_ids,
    filters = {},
    increment_by = 1,
    dry_run = false,
  } = req.body || {};

  if (!['explicit', 'filtered'].includes(target_mode)) {
    return res.status(400).json({ error: 'target_mode must be explicit or filtered' });
  }

  const incrementBy = parseInt(increment_by, 10);
  if (!Number.isFinite(incrementBy) || incrementBy < 1 || incrementBy > 10) {
    return res.status(400).json({ error: 'increment_by must be an integer between 1 and 10' });
  }

  let targetedApps = [];
  if (target_mode === 'explicit') {
    const ids = uniqueArray(application_ids);
    if (!ids.length) {
      return res.status(400).json({ error: 'application_ids is required for explicit target_mode' });
    }

    const { data, error } = await supabase
      .from('applications')
      .select('id, ai_call_attempts, ai_call_attempt_limit, is_archived')
      .in('id', ids)
      .eq('is_archived', false);

    if (error) return res.status(500).json({ error: 'Failed to load applications' });
    targetedApps = data || [];
  } else {
    const excludedIds = new Set(uniqueArray(excluded_application_ids));
    let query = supabase
      .from('applications')
      .select('id, current_stage, ai_call_attempts, ai_call_attempt_limit, aggregated_ai_fields, is_archived, candidates!inner(id, source, full_name, email, phone)');

    query = applyApplicationFilters(query, dbFilterShape(filters), {
      forceExcludeArchived: true,
      userRole: req.user.role,
    });

    const { data, error } = await query;
    if (error) return res.status(500).json({ error: 'Failed to load applications' });
    targetedApps = applyDisplayStageFilter(data || [], filters).filter((app) => !excludedIds.has(app.id));
  }

  const targeted = targetedApps.length;
  if (!targeted) {
    return res.json({
      dry_run: !!dry_run,
      target_mode,
      increment_by: incrementBy,
      targeted: 0,
      updated: 0,
      sample: [],
    });
  }

  const sample = targetedApps.slice(0, 5).map((app) => ({
    id: app.id,
    from_limit: app.ai_call_attempt_limit || 2,
    to_limit: (app.ai_call_attempt_limit || 2) + incrementBy,
    attempts_made: app.ai_call_attempts || 0,
  }));

  if (dry_run) {
    return res.json({
      dry_run: true,
      target_mode,
      increment_by: incrementBy,
      targeted,
      updated: 0,
      sample,
    });
  }

  for (const app of targetedApps) {
    const nextLimit = (app.ai_call_attempt_limit || 2) + incrementBy;
    const { error } = await supabase
      .from('applications')
      .update({ ai_call_attempt_limit: nextLimit })
      .eq('id', app.id);

    if (error) return res.status(500).json({ error: `Failed to update AI call limit for application ${app.id}` });
  }

  return res.json({
    dry_run: false,
    target_mode,
    increment_by: incrementBy,
    targeted,
    updated: targeted,
    sample,
  });
});

module.exports = router;
