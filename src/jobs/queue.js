'use strict';

const { Queue, Worker } = require('bullmq');
const redis = require('../config/redis');
const supabase = require('../config/supabase');

const QUEUE_NAME = 'atats-jobs';

let queue = null;

// Probe Redis before starting BullMQ so we never see AggregateError spam
redis.connect()
  .then(() => {
    queue = new Queue(QUEUE_NAME, { connection: redis });

    const worker = new Worker(QUEUE_NAME, handleJob, { connection: redis });
    worker.on('failed', (job, err) => console.error(`[queue] Job ${job.name} failed:`, err.message));
    worker.on('error', () => {}); // swallow — connection already logged by redis.js

    console.log('[queue] BullMQ worker started');
    queue.add('sync-google-email-sweep', {}, {
      repeat: { every: 5 * 60 * 1000 },
      jobId: 'sync-google-email-sweep',
      removeOnComplete: 10,
      removeOnFail: 10,
    }).catch(() => {});
  })
  .catch(() => {
    console.warn('[queue] Redis not available — background jobs disabled (AI call retry, exports)');
  });

async function handleJob(job) {
  switch (job.name) {
    case 'schedule-ai-call-2':     return handleScheduleAiCall2(job.data);
    case 'escalate-to-human':      return handleEscalateToHuman(job.data);
    case 'generate-export':        return handleGenerateExport(job.data);
    case 'daily-followup-reminder':return handleDailyFollowupReminder();
    case 'trigger-call':           return handleTriggerCall(job.data);
    case 'sync-google-emails':     return handleSyncGoogleEmails(job.data);
    case 'sync-google-email-sweep':return handleSyncGoogleEmailSweep();
    default: console.warn(`[queue] Unknown job: ${job.name}`);
  }
}

async function addJob(name, data, opts = {}) {
  if (!queue) {
    console.warn(`[queue] Skipping job "${name}" — Redis not available`);
    return null;
  }
  return queue.add(name, data, opts);
}

// ── Handlers ─────────────────────────────────────────────────────────────────

async function handleTriggerCall({ applicationId, botConfigId, callType, calledBy }) {
  const {
    ELIGIBILITY_REASON_MESSAGES,
    fetchApplicationsForCalling,
    fetchInProgressApplicationIds,
    getEligibilityReason,
    resolveBotConfig,
    triggerApplicationCall,
  } = require('../services/callingOrchestrator');

  const [app] = await fetchApplicationsForCalling({ applicationIds: [applicationId] });
  if (!app) return;

  const { botConfig, error: botErr } = await resolveBotConfig(botConfigId, { jobOpeningId: app.job_opening_id });
  if (!botConfig || botErr) {
    console.warn(`[queue] trigger-call skipped for application=${applicationId}: ${botErr || 'missing bot config'}`);
    return;
  }

  const inProgressIds = await fetchInProgressApplicationIds([applicationId]);
  const reason = getEligibilityReason(app, callType || 'ai', inProgressIds);
  if (reason) {
    console.warn(`[queue] trigger-call skipped for application=${applicationId}: ${ELIGIBILITY_REASON_MESSAGES[reason] || reason}`);
    return;
  }

  await triggerApplicationCall({
    application: app,
    botConfig,
    callType: callType || 'ai',
    calledBy: calledBy || null,
  });
}

async function handleScheduleAiCall2({ applicationId }) {
  const {
    ELIGIBILITY_REASON_MESSAGES,
    fetchApplicationsForCalling,
    fetchInProgressApplicationIds,
    getEligibilityReason,
    resolveBotConfig,
    triggerApplicationCall,
  } = require('../services/callingOrchestrator');

  const [app] = await fetchApplicationsForCalling({ applicationIds: [applicationId] });
  if (!app) return;

  const { botConfig, error: botErr } = await resolveBotConfig(null, { jobOpeningId: app.job_opening_id });
  if (!botConfig || botErr) {
    console.warn(`[queue] schedule-ai-call-2 skipped for application=${applicationId}: ${botErr || 'missing bot config'}`);
    return;
  }

  const attemptLimit = Number(app.ai_call_attempt_limit || 2) || 2;
  if (app.candidates.do_not_call || app.ai_call_attempts >= attemptLimit) return;

  const inProgressIds = await fetchInProgressApplicationIds([applicationId]);
  const reason = getEligibilityReason(app, 'ai', inProgressIds);
  if (reason) {
    console.warn(`[queue] schedule-ai-call-2 skipped for application=${applicationId}: ${ELIGIBILITY_REASON_MESSAGES[reason] || reason}`);
    return;
  }

  await triggerApplicationCall({
    application: app,
    botConfig,
    callType: 'ai',
    calledBy: null,
  });
}

async function handleEscalateToHuman({ applicationId }) {
  const { data: app } = await supabase
    .from('applications')
    .select('*, candidates(*), users!applications_assigned_to_fkey(email, name)')
    .eq('id', applicationId).single();
  if (!app) return;
  console.log(`[NOTIFY] Escalate to human: application=${applicationId}, candidate=${app.candidates.full_name}, notify=${app.users?.email ?? 'unassigned'}`);
}

async function handleGenerateExport({ exportId, filters, format, fields, requestedBy }) {
  const { generateExportFile } = require('../services/exportService');
  try {
    await generateExportFile({ exportId, filters, format, fields, requestedBy });
  } catch (err) {
    console.error(`[queue] Export ${exportId} failed:`, err.message);
    await supabase.from('exports').update({ status: 'failed' }).eq('id', exportId);
  }
}

async function handleDailyFollowupReminder() {
  const today = new Date().toISOString().slice(0, 10);
  const { data: followUps } = await supabase
    .from('follow_ups')
    .select('*, applications(*, candidates(*)), users!follow_ups_assigned_to_fkey(email, name)')
    .eq('status', 'pending')
    .gte('scheduled_at', `${today}T00:00:00Z`)
    .lte('scheduled_at', `${today}T23:59:59Z`);
  if (!followUps?.length) return;
  const byAssignee = {};
  for (const fu of followUps) {
    const email = fu.users?.email; if (!email) continue;
    if (!byAssignee[email]) byAssignee[email] = { user: fu.users, items: [] };
    byAssignee[email].items.push(fu);
  }
  for (const [email, { user, items }] of Object.entries(byAssignee)) {
    console.log(`[NOTIFY] Daily follow-up reminder → ${email} (${user.name}): ${items.length} due today`);
  }
}

async function handleSyncGoogleEmails({ applicationId, ownerUserId }) {
  if (!applicationId || !ownerUserId) return;
  const { syncApplicationEmails } = require('../services/googleWorkspace');
  const { data: application, error } = await supabase
    .from('applications')
    .select('id, assigned_to, candidates(full_name, email), job_openings(title)')
    .eq('id', applicationId)
    .maybeSingle();
  if (error || !application) return;

  try {
    await syncApplicationEmails({ application, ownerUserId });
  } catch (err) {
    console.warn(`[queue] Google email sync failed for application=${applicationId}: ${err.message}`);
  }
}

async function handleSyncGoogleEmailSweep() {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data: connections, error } = await supabase
    .from('google_connections')
    .select('user_id')
    .eq('status', 'active');
  if (error || !connections?.length) return;

  for (const connection of connections) {
    const { data: applications } = await supabase
      .from('applications')
      .select('id')
      .eq('assigned_to', connection.user_id)
      .eq('is_archived', false)
      .gte('stage_updated_at', since)
      .limit(10);

    for (const application of applications || []) {
      await handleSyncGoogleEmails({
        applicationId: application.id,
        ownerUserId: connection.user_id,
      });
    }
  }
}

module.exports = { addJob };
