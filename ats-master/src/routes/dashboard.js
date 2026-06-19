'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');
const { getDisplayStageKey, getLatestAiOutcome } = require('../services/applicationStageDisplay');

const router = Router();

const OUTCOME_LABELS = {
  no_response: 'No Response',
  shortlisted: 'Shortlisted',
  not_shortlisted: 'Not Shortlisted',
  very_low_engagement: 'Very Low Engagement',
  not_interested: 'Not Interested',
  callback_requested: 'Callback Requested',
};

const STAGE_LABELS = {
  resume_screening: 'Resume Review',
  ai_call: 'AI Call',
  callback_requested: 'Callback Requested',
  human_call: 'Human Call',
  could_not_reach: 'Could Not Reach',
  r1: 'R1 Interview',
  r2: 'R2 Interview',
  selected: 'Selected',
  rejected: 'Rejected',
  on_hold: 'On Hold',
};

function startOfToday() {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function formatDayKey(date) {
  return date.toISOString().slice(0, 10);
}

function normalizeText(value) {
  return String(value || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function getAiOutcomeBucket(application) {
  const fields = application?.aggregated_ai_fields || {};
  const rawStatus = fields.hr_screening_call_status ?? fields.hrScreeningCallStatus ?? '';
  const normalizedStatus = normalizeText(rawStatus);
  const screeningResult = normalizeText(application?.screening_result);
  const displayStage = getDisplayStageKey(application);
  const hasShortlistRule = Array.isArray(fields._decision_rules?.shortlist_yes_fields)
    && fields._decision_rules.shortlist_yes_fields.length > 0
    && Number(fields._decision_rules.shortlist_yes_threshold || 0) > 0;

  if (displayStage === 'could_not_reach') return 'no_response';
  if (normalizedStatus === 'callback_requested') return 'callback_requested';
  if (normalizedStatus === 'very_low_engagement') return 'very_low_engagement';
  if (normalizedStatus === 'not_interested') return 'not_interested';
  if (normalizedStatus === 'not_shortlisted' || normalizedStatus === 'rejected') return 'not_shortlisted';
  if (normalizedStatus === 'shortlisted' && !hasShortlistRule) return 'shortlisted';
  if (screeningResult === 'shortlisted') return 'shortlisted';
  if (screeningResult === 'rejected') return 'not_shortlisted';

  return null;
}

function buildTrendMap(days) {
  return Object.fromEntries(days.map((day) => [day, {
    day,
    applications: 0,
    callAttempts: 0,
    answered: 0,
    noResponse: 0,
  }]));
}

router.get('/summary', async (req, res) => {
  const todayStart = startOfToday();
  const tomorrowStart = addDays(todayStart, 1);
  const sevenDaysAgo = addDays(todayStart, -6);
  const fourteenDaysAgo = addDays(todayStart, -13);

  const trendDays = [];
  for (let cursor = new Date(fourteenDaysAgo); cursor < tomorrowStart; cursor = addDays(cursor, 1)) {
    trendDays.push(formatDayKey(cursor));
  }

  const [
    appsRes,
    followUpsRes,
    recentAppsRes,
    callLogsRes,
  ] = await Promise.all([
    supabase
      .from('applications')
      .select('id, current_stage, screening_result, created_at, stage_updated_at, ai_call_attempts, ai_call_attempt_limit, aggregated_ai_fields')
      .eq('is_archived', false),
    supabase
      .from('follow_ups')
      .select('id, scheduled_at, status, follow_up_type')
      .eq('status', 'pending'),
    supabase
      .from('applications')
      .select('id, current_stage, screening_result, stage_updated_at, ai_call_attempts, ai_call_attempt_limit, aggregated_ai_fields, candidates(full_name), job_openings(title)')
      .eq('is_archived', false)
      .order('stage_updated_at', { ascending: false })
      .limit(8),
    supabase
      .from('call_logs')
      .select('called_at, outcome')
      .gte('called_at', fourteenDaysAgo.toISOString())
      .order('called_at', { ascending: true }),
  ]);

  if (appsRes.error) return res.status(500).json({ error: 'Failed to load dashboard applications' });
  if (followUpsRes.error) return res.status(500).json({ error: 'Failed to load follow-up metrics' });
  if (recentAppsRes.error) return res.status(500).json({ error: 'Failed to load recent activity' });
  if (callLogsRes.error) return res.status(500).json({ error: 'Failed to load call metrics' });

  const applications = appsRes.data || [];
  const pendingFollowUps = followUpsRes.data || [];
  const recentApps = recentAppsRes.data || [];
  const callLogs = callLogsRes.data || [];
  const now = new Date();

  const aiOutcomeCounts = {
    no_response: 0,
    shortlisted: 0,
    not_shortlisted: 0,
    very_low_engagement: 0,
    not_interested: 0,
    callback_requested: 0,
  };

  const stageCounts = {};
  let aiAttemptedCount = 0;
  let answeredCount = 0;
  let selectedThisWeek = 0;
  let newApplicationsToday = 0;
  let aiInProgressCount = 0;
  let aiShortlistedAwaitingHr = 0;
  let callbackPendingCount = 0;
  let staleAiCases = 0;

  for (const application of applications) {
    const displayStage = getDisplayStageKey(application);
    const latestOutcome = getLatestAiOutcome(application);
    const outcomeBucket = getAiOutcomeBucket(application);
    const attempts = Number(application.ai_call_attempts || 0);
    const stageUpdatedAt = application.stage_updated_at ? new Date(application.stage_updated_at) : null;
    const createdAt = application.created_at ? new Date(application.created_at) : null;

    stageCounts[displayStage] = (stageCounts[displayStage] || 0) + 1;

    if (attempts > 0 || latestOutcome) aiAttemptedCount += 1;
    if (latestOutcome === 'answered') answeredCount += 1;
    if (createdAt && createdAt >= todayStart && createdAt < tomorrowStart) newApplicationsToday += 1;
    if (application.current_stage === 'selected' && stageUpdatedAt && stageUpdatedAt >= sevenDaysAgo) selectedThisWeek += 1;
    if (displayStage === 'ai_call') aiInProgressCount += 1;
    if (displayStage === 'ai_call' && stageUpdatedAt && stageUpdatedAt < addDays(now, -1)) staleAiCases += 1;
    if (displayStage === 'human_call' && outcomeBucket === 'shortlisted') aiShortlistedAwaitingHr += 1;
    if (displayStage === 'callback_requested') callbackPendingCount += 1;

    if (outcomeBucket) {
      aiOutcomeCounts[outcomeBucket] += 1;
    }
  }

  const noResponseCount = aiOutcomeCounts.no_response;
  const categorizedOutcomeTotal =
    aiOutcomeCounts.no_response +
    aiOutcomeCounts.shortlisted +
    aiOutcomeCounts.not_shortlisted +
    aiOutcomeCounts.very_low_engagement +
    aiOutcomeCounts.not_interested +
    aiOutcomeCounts.callback_requested;
  const decisiveCount =
    aiOutcomeCounts.shortlisted +
    aiOutcomeCounts.not_shortlisted +
    aiOutcomeCounts.very_low_engagement +
    aiOutcomeCounts.not_interested +
    aiOutcomeCounts.callback_requested;

  const followUpsDueToday = pendingFollowUps.filter((item) => {
    const scheduledAt = item.scheduled_at ? new Date(item.scheduled_at) : null;
    return scheduledAt && scheduledAt >= todayStart && scheduledAt < tomorrowStart;
  }).length;

  const overdueFollowUps = pendingFollowUps.filter((item) => {
    const scheduledAt = item.scheduled_at ? new Date(item.scheduled_at) : null;
    return scheduledAt && scheduledAt < now;
  }).length;

  const trendMap = buildTrendMap(trendDays);

  for (const application of applications) {
    const createdKey = application.created_at ? formatDayKey(new Date(application.created_at)) : null;
    if (createdKey && trendMap[createdKey]) {
      trendMap[createdKey].applications += 1;
    }
  }

  for (const callLog of callLogs) {
    const dayKey = callLog.called_at ? formatDayKey(new Date(callLog.called_at)) : null;
    if (!dayKey || !trendMap[dayKey]) continue;

    const outcome = normalizeText(callLog.outcome);
    trendMap[dayKey].callAttempts += 1;
    if (outcome === 'answered') trendMap[dayKey].answered += 1;
    if (['no_answer', 'failed', 'busy'].includes(outcome)) trendMap[dayKey].noResponse += 1;
  }

  const aiOutcomeBreakdown = Object.entries(OUTCOME_LABELS).map(([key, label]) => ({
    key,
    label,
    count: aiOutcomeCounts[key] || 0,
    percentage: categorizedOutcomeTotal ? Math.round(((aiOutcomeCounts[key] || 0) / categorizedOutcomeTotal) * 100) : 0,
  }));

  const funnel = [
    { key: 'applications', label: 'All Applications', count: applications.length },
    { key: 'ai_attempted', label: 'AI Call Attempted', count: aiAttemptedCount },
    { key: 'answered', label: 'Answered', count: answeredCount },
    { key: 'decisive', label: 'Decisive Outcome', count: decisiveCount },
    { key: 'shortlisted', label: 'AI Shortlisted', count: aiOutcomeCounts.shortlisted },
    { key: 'r1_plus', label: 'Moved To Interview', count: applications.filter((app) => ['r1', 'r2', 'selected'].includes(String(app.current_stage || '').toLowerCase())).length },
    { key: 'selected', label: 'Selected', count: applications.filter((app) => String(app.current_stage || '').toLowerCase() === 'selected').length },
  ];

  const recentActivity = recentApps.map((application) => ({
    id: application.id,
    candidate_name: application.candidates?.full_name || 'Unknown candidate',
    job_title: application.job_openings?.title || 'Unknown role',
    stage_key: getDisplayStageKey(application),
    stage_label: STAGE_LABELS[getDisplayStageKey(application)] || getDisplayStageKey(application),
    updated_at: application.stage_updated_at,
    ai_outcome: getLatestAiOutcome(application),
    screening_result: application.screening_result || null,
  }));

  const cards = {
    totalApplications: applications.length,
    newApplicationsToday,
    aiCallsAttempted: aiAttemptedCount,
    aiInProgress: aiInProgressCount,
    answeredRate: aiAttemptedCount ? Math.round((answeredCount / aiAttemptedCount) * 100) : 0,
    decisiveOutcomeRate: answeredCount ? Math.round((decisiveCount / answeredCount) * 100) : 0,
    botShortlistRate: answeredCount ? Math.round((aiOutcomeCounts.shortlisted / answeredCount) * 100) : 0,
    couldNotReachRate: aiAttemptedCount ? Math.round((noResponseCount / aiAttemptedCount) * 100) : 0,
    callbackRequestedCount: aiOutcomeCounts.callback_requested,
    followUpsDueToday,
    overdueFollowUps,
    selectedThisWeek,
  };

  res.json({
    generated_at: new Date().toISOString(),
    cards,
    outcomeTotal: categorizedOutcomeTotal,
    risk: {
      followUpsDueToday,
      overdueFollowUps,
      callbackPendingCount,
      aiShortlistedAwaitingHr,
      staleAiCases,
    },
    aiOutcomeBreakdown,
    funnel,
    stageBreakdown: Object.entries(stageCounts)
      .map(([key, count]) => ({
        key,
        label: STAGE_LABELS[key] || key,
        count,
      }))
      .sort((left, right) => right.count - left.count),
    trends: Object.values(trendMap),
    recentActivity,
  });
});

module.exports = router;
