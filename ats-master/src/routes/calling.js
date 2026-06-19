'use strict';

const { Router } = require('express');
const multer = require('multer');
const supabase = require('../config/supabase');
const { addJob } = require('../jobs/queue');
const { requireRole } = require('../middleware/requireRole');
const { applyApplicationFilters } = require('../services/applicationQuery');
const { runCsvCallRecovery } = require('../services/csvCallRecovery');
const { repairCallLogById } = require('../services/callLogRepair');
const { getMissingMandatoryContextFields, normalizeKey } = require('../services/callContext');
const { getDisplayStageKey } = require('../services/applicationStageDisplay');
const {
  ELIGIBILITY_REASON,
  ELIGIBILITY_REASON_MESSAGES,
  fetchApplicationsForCalling,
  fetchInProgressApplicationIds,
  getEligibilityReason,
  resolveBotConfig,
  triggerApplicationCall,
} = require('../services/callingOrchestrator');

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
const bulkCallRoles = requireRole('admin', 'recruiter_lead', 'recruiter');
const repairCallRoles = requireRole('admin', 'recruiter_lead');

function addSkip(summary, reason) {
  summary[reason] = (summary[reason] || 0) + 1;
}

function uniqueArray(values) {
  return Array.from(new Set(Array.isArray(values) ? values.filter(Boolean) : []));
}

function dbFilterShape(filters = {}) {
  return filters.current_stage ? { ...filters, current_stage: undefined } : filters;
}

function applyDisplayStageFilter(apps, filters = {}) {
  if (!filters.current_stage) return apps;
  return apps.filter((app) => getDisplayStageKey(app) === filters.current_stage);
}

function sanitizeContextUpdates(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value)
    .map(([key, rawValue]) => [normalizeKey(key), typeof rawValue === 'string' ? rawValue.trim() : rawValue])
    .filter(([key, rawValue]) => key && rawValue !== undefined && rawValue !== null && String(rawValue).trim() !== ''));
}

function summarizeMissingContext(apps, botConfig) {
  const fieldMap = new Map();
  let applications = 0;

  for (const app of apps) {
    const missingFields = getMissingMandatoryContextFields({ application: app, botConfig });
    if (!missingFields.length) continue;
    applications += 1;

    for (const field of missingFields) {
      const key = field.mappedKey || field.key;
      const current = fieldMap.get(key) || {
        key,
        bot_key: field.key,
        label: field.label,
        source: field.source,
        mappedKey: field.mappedKey || null,
        count: 0,
        sample_application_ids: [],
      };
      current.count += 1;
      if (current.sample_application_ids.length < 5) current.sample_application_ids.push(app.id);
      fieldMap.set(key, current);
    }
  }

  return {
    applications,
    fields: Array.from(fieldMap.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
  };
}

function eligibilityStatusCode(reason) {
  if (reason === ELIGIBILITY_REASON.DO_NOT_CALL) return 403;
  if (reason === ELIGIBILITY_REASON.CALL_IN_PROGRESS) return 409;
  if (reason === ELIGIBILITY_REASON.NOT_FOUND) return 404;
  return 400;
}

// POST /applications/:id/trigger-call
router.post('/:id/trigger-call', async (req, res) => {
  const { bot_config_id, call_type = 'ai' } = req.body;

  if (!['ai', 'human'].includes(call_type)) {
    return res.status(400).json({ error: 'call_type must be ai or human' });
  }

  const [application] = await fetchApplicationsForCalling({
    applicationIds: [req.params.id],
  });
  if (!application) return res.status(404).json({ error: 'Application not found' });

  const { botConfig, error: botError } = await resolveBotConfig(bot_config_id, { jobOpeningId: application.job_opening_id });
  if (botError || !botConfig) {
    return res.status(400).json({ error: botError || 'No bot configuration found. Configure one in Bot Manager.' });
  }

  const inProgressIds = await fetchInProgressApplicationIds([application.id]);
  const reason = getEligibilityReason(application, call_type, inProgressIds);
  if (reason) {
    return res.status(eligibilityStatusCode(reason)).json({
      error: ELIGIBILITY_REASON_MESSAGES[reason] || 'Application is not eligible for calling',
      reason,
    });
  }

  try {
    const callLog = await triggerApplicationCall({
      application,
      botConfig,
      callType: call_type,
      calledBy: req.user.id,
    });
    res.status(201).json({ call_log_id: callLog.id });
  } catch (err) {
    if (err.code === 'MISSING_MANDATORY_CONTEXT') {
      return res.status(400).json({ error: err.message, missing_fields: err.missingFields || [] });
    }
    return res.status(502).json({ error: `Vendor call failed: ${err.message}` });
  }
});

// POST /calling/bulk-trigger
router.post('/bulk-trigger', bulkCallRoles, async (req, res) => {
  const {
    bot_config_id,
    target_mode,
    application_ids,
    excluded_application_ids,
    filters = {},
    dry_run = false,
    context_updates,
  } = req.body || {};

  if (!bot_config_id) {
    return res.status(400).json({ error: 'bot_config_id is required' });
  }

  if (!['explicit', 'filtered'].includes(target_mode)) {
    return res.status(400).json({ error: 'target_mode must be explicit or filtered' });
  }

  const { botConfig, error: botError } = await resolveBotConfig(bot_config_id);
  if (botError || !botConfig) {
    return res.status(400).json({ error: botError || 'No bot configuration found. Configure one in Bot Manager.' });
  }

  let targetedApps = [];
  if (target_mode === 'explicit') {
    const ids = uniqueArray(application_ids);
    if (!ids.length) {
      return res.status(400).json({ error: 'application_ids is required for explicit target_mode' });
    }
    targetedApps = await fetchApplicationsForCalling({ applicationIds: ids });
  } else {
    const excludedIds = new Set(uniqueArray(excluded_application_ids));
    const allFiltered = await fetchApplicationsForCalling({
      filtersQuery: (query) => applyApplicationFilters(query, dbFilterShape(filters), {
        forceExcludeArchived: true,
        userRole: req.user.role,
      }),
    });
    targetedApps = applyDisplayStageFilter(allFiltered, filters).filter((app) => !excludedIds.has(app.id));
  }

  const skippedByReason = {};
  const targeted = targetedApps.length;

  if (!targeted) {
    return res.json({
      dry_run: !!dry_run,
      target_mode,
      bot_config_id: botConfig.id,
      targeted: 0,
      eligible: 0,
      queued: 0,
      skipped_by_reason: skippedByReason,
    });
  }

  const inProgressIds = await fetchInProgressApplicationIds(targetedApps.map((app) => app.id));
  const sanitizedContextUpdates = sanitizeContextUpdates(context_updates);

  const eligibleApps = [];
  for (const app of targetedApps) {
    const reason = getEligibilityReason(app, 'ai', inProgressIds);
    if (reason) addSkip(skippedByReason, reason);
    else eligibleApps.push(app);
  }

  const appsForContextCheck = eligibleApps.map((app) => ({
    ...app,
    upload_context: { ...(app.upload_context || {}), ...sanitizedContextUpdates },
  }));
  const missingContext = summarizeMissingContext(appsForContextCheck, botConfig);

  const eligible = eligibleApps.length;

  if (dry_run) {
    if (missingContext.applications > 0) {
      skippedByReason.missing_mandatory_context = (skippedByReason.missing_mandatory_context || 0) + missingContext.applications;
    }
    return res.json({
      dry_run: true,
      target_mode,
      bot_config_id: botConfig.id,
      targeted,
      eligible,
      queued: 0,
      skipped_by_reason: skippedByReason,
      missing_context: missingContext,
    });
  }

  if (missingContext.applications > 0) {
    skippedByReason.missing_mandatory_context = (skippedByReason.missing_mandatory_context || 0) + missingContext.applications;
    return res.json({
      dry_run: false,
      target_mode,
      bot_config_id: botConfig.id,
      targeted,
      eligible,
      queued: 0,
      skipped_by_reason: skippedByReason,
      missing_context: missingContext,
    });
  }

  if (Object.keys(sanitizedContextUpdates).length > 0 && eligibleApps.length > 0) {
    await Promise.all(eligibleApps.map(async (app) => {
      const merged = { ...(app.upload_context || {}), ...sanitizedContextUpdates };
      const { error } = await supabase
        .from('applications')
        .update({ upload_context: merged })
        .eq('id', app.id);
      if (!error) app.upload_context = merged;
    }));
  }

  let queued = 0;
  for (const app of eligibleApps) {
    const missingFields = getMissingMandatoryContextFields({ application: app, botConfig });
    if (missingFields.length > 0) {
      addSkip(skippedByReason, 'missing_mandatory_context');
      continue;
    }

    const job = await addJob('trigger-call', {
      applicationId: app.id,
      botConfigId: botConfig.id,
      callType: 'ai',
      calledBy: req.user.id,
    });
    if (job) {
      queued += 1;
      continue;
    }

    try {
      await triggerApplicationCall({
        application: app,
        botConfig,
        callType: 'ai',
        calledBy: req.user.id,
      });
      queued += 1;
    } catch (err) {
      addSkip(skippedByReason, 'queue_unavailable');
      console.error(`[bulk-trigger] Direct call fallback failed for application=${app.id}:`, err.message);
    }
  }

  res.json({
    dry_run: false,
    target_mode,
    bot_config_id: botConfig.id,
    targeted,
    eligible,
    queued,
    skipped_by_reason: skippedByReason,
    missing_context: summarizeMissingContext(eligibleApps, botConfig),
  });
});

router.post('/repair-from-csv', repairCallRoles, upload.single('file'), async (req, res) => {
  if (!req.file?.buffer) {
    return res.status(400).json({ error: 'CSV file is required' });
  }

  const dryRun = String(req.body?.dry_run || '').toLowerCase() === 'true';
  const onlyResumeReview = req.body?.only_resume_review !== 'false';

  try {
    const result = await runCsvCallRecovery({
      supabase,
      csvText: req.file.buffer.toString('utf8'),
      csvFilename: req.file.originalname || 'uploaded.csv',
      apply: !dryRun,
      onlyResumeReview,
    });

    return res.json({
      dry_run: dryRun,
      only_resume_review: onlyResumeReview,
      filename: req.file.originalname || 'uploaded.csv',
      ...result,
    });
  } catch (err) {
    console.error('[repair-from-csv] Failed to process CSV repair:', err);
    return res.status(500).json({ error: err.message || 'Failed to repair from CSV' });
  }
});

// POST /calling/bulk-auto-repair - admin / hr_head only
router.post('/bulk-auto-repair', repairCallRoles, async (req, res) => {
  const {
    target_mode,
    application_ids,
    excluded_application_ids,
    filters = {},
    dry_run = false,
  } = req.body || {};

  if (!['explicit', 'filtered'].includes(target_mode)) {
    return res.status(400).json({ error: 'target_mode must be explicit or filtered' });
  }

  let targetedApps = [];
  if (target_mode === 'explicit') {
    const ids = uniqueArray(application_ids);
    if (!ids.length) {
      return res.status(400).json({ error: 'application_ids is required for explicit target_mode' });
    }

    const { data, error } = await supabase
      .from('applications')
      .select('id, current_stage, ai_call_attempts, ai_call_attempt_limit, aggregated_ai_fields, is_archived')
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
      targeted: 0,
      repairable: 0,
      repaired: 0,
      skipped_by_reason: {},
      sample: [],
    });
  }

  const targetedIds = targetedApps.map((app) => app.id);
  const { data: callLogs, error: callLogsError } = await supabase
    .from('call_logs')
    .select('id, application_id, vendor, call_type, called_at')
    .eq('call_type', 'ai')
    .in('application_id', targetedIds)
    .in('vendor', ['subverse', 'bolna'])
    .order('called_at', { ascending: false });

  if (callLogsError) return res.status(500).json({ error: 'Failed to load call logs for repair' });

  const latestLogByApplication = new Map();
  for (const log of callLogs || []) {
    if (!latestLogByApplication.has(log.application_id)) {
      latestLogByApplication.set(log.application_id, log);
    }
  }

  const skippedByReason = {};
  const repairableItems = [];
  for (const app of targetedApps) {
    const latestLog = latestLogByApplication.get(app.id);
    if (!latestLog) {
      addSkip(skippedByReason, 'no_supported_ai_call_log');
      continue;
    }
    repairableItems.push({
      applicationId: app.id,
      callLogId: latestLog.id,
      vendor: latestLog.vendor,
      calledAt: latestLog.called_at,
      currentStage: app.current_stage,
      aiCallAttempts: app.ai_call_attempts || 0,
      aiCallAttemptLimit: app.ai_call_attempt_limit || 2,
    });
  }

  const repairable = repairableItems.length;
  const sample = repairableItems.slice(0, 5);

  if (dry_run) {
    return res.json({
      dry_run: true,
      target_mode,
      targeted,
      repairable,
      repaired: 0,
      skipped_by_reason: skippedByReason,
      sample,
    });
  }

  let repaired = 0;
  for (const item of repairableItems) {
    try {
      await repairCallLogById({ supabase, logId: item.callLogId });
      repaired += 1;
    } catch (err) {
      console.warn(`[bulk-auto-repair] Failed to repair call log ${item.callLogId}: ${err.message}`);
      addSkip(skippedByReason, 'repair_failed');
    }
  }

  return res.json({
    dry_run: false,
    target_mode,
    targeted,
    repairable,
    repaired,
    skipped_by_reason: skippedByReason,
    sample,
  });
});

// POST /calling/repair-call-log/:logId - admin / hr_head only
router.post('/repair-call-log/:logId', repairCallRoles, async (req, res) => {
  try {
    const result = await repairCallLogById({ supabase, logId: req.params.logId });
    res.json({
      repaired: true,
      call_log_id: result.callLog.id,
      vendor: result.callLog.vendor,
      outcome: result.callLog.outcome,
      summary: result.callLog.summary,
      repaired_fields: result.repairedFields,
    });
  } catch (err) {
    const status = err.code || 500;
    res.status(status).json({ error: err.message || 'Failed to repair call log' });
  }
});

// POST /calling/human-log/:applicationId - log a manual human call
router.post('/human-log/:applicationId', async (req, res) => {
  const { hr_screening_status, remarks } = req.body;

  const VALID_STATUSES = [
    'shortlisted', 'not_shortlisted', 'not_interested',
    'no_response', 'callback_requested', 'confirmation_pending',
  ];

  if (hr_screening_status && !VALID_STATUSES.includes(hr_screening_status)) {
    return res.status(400).json({ error: `Invalid status. Allowed: ${VALID_STATUSES.join(', ')}` });
  }

  const { data: app, error: appErr } = await supabase
    .from('applications')
    .select('id, candidates(*)')
    .eq('id', req.params.applicationId)
    .single();

  if (appErr || !app) return res.status(404).json({ error: 'Application not found' });

  const { data: callLog, error: logErr } = await supabase
    .from('call_logs')
    .insert({
      application_id: req.params.applicationId,
      call_type: 'human',
      vendor: null,
      outcome: hr_screening_status === 'no_response' ? 'no_answer' : 'answered',
      summary: remarks || null,
      hr_screening_status: hr_screening_status || null,
      remarks: remarks || null,
      called_by: req.user.id,
      called_at: new Date().toISOString(),
    })
    .select()
    .single();

  if (logErr) return res.status(500).json({ error: 'Failed to create call log' });

  // Update application screening_result if shortlisted/not_shortlisted
  if (hr_screening_status === 'shortlisted') {
    await supabase.from('applications').update({ screening_result: 'shortlisted' }).eq('id', req.params.applicationId);
  } else if (hr_screening_status === 'not_shortlisted') {
    await supabase.from('applications').update({ screening_result: 'rejected' }).eq('id', req.params.applicationId);
  }

  res.status(201).json(callLog);
});

// PATCH /calling/human-log/:logId - update remarks/status on existing human call log
router.patch('/human-log/:logId', async (req, res) => {
  const { hr_screening_status, remarks } = req.body;

  const VALID_STATUSES = [
    'shortlisted', 'not_shortlisted', 'not_interested',
    'no_response', 'callback_requested', 'confirmation_pending',
  ];

  if (hr_screening_status && !VALID_STATUSES.includes(hr_screening_status)) {
    return res.status(400).json({ error: 'Invalid status' });
  }

  const updates = {};
  if (hr_screening_status !== undefined) updates.hr_screening_status = hr_screening_status;
  if (remarks !== undefined) { updates.remarks = remarks; updates.summary = remarks; }

  const { data, error } = await supabase
    .from('call_logs')
    .update(updates)
    .eq('id', req.params.logId)
    .select()
    .single();

  if (error) return res.status(500).json({ error: 'Failed to update call log' });
  res.json(data);
});

module.exports = router;
