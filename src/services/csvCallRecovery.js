'use strict';

const path = require('path');
const { parse } = require('csv-parse/sync');
const { deriveAiDecision, normalizeBooleanish } = require('./aiDecision');

function normalizePhone(value) {
  if (!value) return null;
  let phone = String(value).trim().replace(/\s+/g, '');
  if (!phone) return null;
  phone = phone.replace(/[^\d+]/g, '');
  if (phone.startsWith('091')) phone = '+91' + phone.slice(3);
  else if (phone.startsWith('0') && phone.length === 11) phone = '+91' + phone.slice(1);
  else if (/^[6-9]\d{9}$/.test(phone)) phone = '+91' + phone;
  else if (phone.startsWith('91') && phone.length === 12) phone = '+' + phone;
  return phone || null;
}

function cleanValue(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text || text === '-') return null;
  if (text === 'true') return true;
  if (text === 'false') return false;
  return text;
}

function parseTime(value) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function mapCsvStatusToOutcome(status) {
  if (status === 'completed') return 'answered';
  if (status === 'no-answer') return 'no_answer';
  if (status === 'busy') return 'no_answer';
  if (status === 'failed') return 'failed';
  if (status === 'could_not_connect') return 'no_answer';
  if (status === 'call_placed') return 'placed';
  if (status === 'call_hangup') return 'failed';
  return 'failed';
}

function rowPriority(row) {
  const status = row.callStatus;
  const hrStatus = String(row.analysis?.hr_screening_call_status || '').trim().toLowerCase();
  const hasUserTurn = /(^|\n)\s*user\s*:/i.test(row.transcript || '');
  const hasDecision = normalizeBooleanish(row.analysis?.status_to_take_forward) !== null;

  if (status === 'completed' && hrStatus && !['no response', 'not provided', 'n.a', 'n.a.'].includes(hrStatus)) return 1200;
  if (status === 'completed' && hasDecision) return 1150;
  if (status === 'completed' && hasUserTurn) return 1100;
  if (status === 'completed' && row.summary) return 800;
  if (status === 'completed') return 700;
  if (status === 'call_hangup' && row.duration > 0) return 500;
  if (status === 'call_placed') return 200;
  if (status === 'could_not_connect') return 100;
  if (status === 'busy') return 100;
  if (status === 'no-answer') return 100;
  return 0;
}

function compareRows(left, right) {
  const score = rowPriority(right) - rowPriority(left);
  if (score !== 0) return score;
  const durationScore = (right.duration || 0) - (left.duration || 0);
  if (durationScore !== 0) return durationScore;
  return new Date(right.time || 0).getTime() - new Date(left.time || 0).getTime();
}

function firstNonEmpty(row, keys) {
  for (const key of keys) {
    const value = cleanValue(row[key]);
    if (value !== null) return value;
  }
  return null;
}

function normalizeAnalysisKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function parseSubverseAnalysis(row) {
  const analysis = {};

  for (const [key, value] of Object.entries(row)) {
    if (!key.startsWith('Analysis.')) continue;
    const clean = cleanValue(value);
    if (clean === null) continue;
    analysis[key.slice('Analysis.'.length)] = clean;
  }

  return analysis;
}

function parseBolnaAnalysis(row) {
  const grouped = {};

  for (const [key, value] of Object.entries(row)) {
    const match = key.match(/^extracted_data_Analytics_(.+)_(objective|subjective|validation|confidence|confidence_label|reasoning_objective|reasoning_subjective)$/);
    if (!match) continue;

    const field = normalizeAnalysisKey(match[1]);
    const part = match[2];
    const clean = cleanValue(value);
    if (clean === null) continue;

    grouped[field] = grouped[field] || {};
    grouped[field][part] = clean;
  }

  const analysis = {};
  for (const [field, values] of Object.entries(grouped)) {
    const value = values.objective ?? values.subjective ?? values.validation ?? null;
    if (value !== null) analysis[field] = value;
    for (const [part, partValue] of Object.entries(values)) {
      analysis[`${field}_${part}`] = partValue;
    }
  }

  return analysis;
}

function parseCsvRow(row) {
  const isBolnaExport = 'user_number' in row || 'agent_id' in row || 'recording_url' in row;
  const duration = Number(firstNonEmpty(row, ['Duration', 'duration']) || 0) || 0;
  const callStatus = firstNonEmpty(row, ['Call Status', 'status']) || 'unknown';
  const analysis = isBolnaExport ? parseBolnaAnalysis(row) : parseSubverseAnalysis(row);
  const phone = normalizePhone(firstNonEmpty(row, ['Number', 'user_number']));
  const summary = firstNonEmpty(row, [
    'Analysis.summary',
    'summary',
    'extracted_data_Analytics_summary_objective',
    'extracted_data_Analytics_summary_subjective',
  ]);

  return {
    callId: firstNonEmpty(row, ['Call ID', 'id']),
    vendor: isBolnaExport ? 'bolna' : 'subverse',
    phone,
    time: parseTime(firstNonEmpty(row, ['Time', 'created_at', 'scheduled_at'])),
    scheduledAt: parseTime(firstNonEmpty(row, ['scheduled_at'])),
    useCase: firstNonEmpty(row, ['Use Case', 'agent_id']),
    callStatus,
    duration,
    recordingUrl: firstNonEmpty(row, ['Recording URL', 'recording_url']),
    transcript: firstNonEmpty(row, ['transcript']),
    summary,
    totalCost: firstNonEmpty(row, ['total_cost']),
    hangupBy: firstNonEmpty(row, ['hangup_by']),
    hangupReason: firstNonEmpty(row, ['hangup_reason']),
    analysis,
  };
}

function buildAttempt(row, index) {
  return {
    attempt_key: row.callId || `csv:${row.phone}:${row.time || index}`,
    vendor_call_id: row.callId || null,
    attempt_number: index + 1,
    timestamp: row.time,
    outcome: mapCsvStatusToOutcome(row.callStatus),
    event_name: row.callStatus,
    duration: row.duration || null,
    recordingUrl: row.recordingUrl || null,
    transcript: row.transcript || null,
    summary: row.summary || null,
    vendor: row.vendor || null,
    interested: deriveAiDecision(row.analysis).interested,
    events: [
      {
        name: row.callStatus,
        timestamp: row.time,
        outcome: mapCsvStatusToOutcome(row.callStatus),
      },
    ],
  };
}

function mergeNonNullFields(...sources) {
  const merged = {};
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    for (const [key, value] of Object.entries(source)) {
      if (value !== null && value !== undefined && value !== '') merged[key] = value;
    }
  }
  return merged;
}

function uniqueStrings(values) {
  return Array.from(new Set((values || []).filter(Boolean).map((value) => String(value))));
}

function deriveStage(bestRow) {
  const status = String(bestRow.analysis.hr_screening_call_status || '').trim().toLowerCase();
  const takeForward = normalizeBooleanish(bestRow.analysis.status_to_take_forward);

  if (takeForward === true || status === 'shortlisted') {
    return {
      current_stage: 'human_call',
      screening_result: 'shortlisted',
      reason: 'Recovered from CSV: AI call shortlisted candidate',
    };
  }

  if (['not shortlisted', 'not interested', 'very low engagement'].includes(status)) {
    return {
      current_stage: 'rejected',
      screening_result: 'rejected',
      reason: `Recovered from CSV: ${bestRow.analysis.hr_screening_call_status || 'AI call rejected candidate'}`,
    };
  }

  if (status === 'callback requested') {
    return {
      current_stage: 'callback_requested',
      screening_result: 'pending',
      reason: 'Recovered from CSV: candidate requested callback',
    };
  }

  return null;
}

async function resolveTarget(supabase, groupRows, onlyResumeReview) {
  const callIds = uniqueStrings(groupRows.map((row) => row.callId));
  const vendors = uniqueStrings(groupRows.map((row) => row.vendor));

  if (callIds.length > 0) {
    let query = supabase
      .from('call_logs')
      .select('id, application_id, vendor_call_id, called_at, parsed_fields')
      .in('vendor_call_id', callIds);
    if (vendors.length > 0) query = query.in('vendor', vendors);

    const { data: matchedLogs, error } = await query;

    if (error) throw error;
    if (matchedLogs && matchedLogs.length > 0) {
      matchedLogs.sort((a, b) => new Date(b.called_at).getTime() - new Date(a.called_at).getTime());
      return { applicationId: matchedLogs[0].application_id, callLog: matchedLogs[0], matchType: 'call_id' };
    }
  }

  const phone = groupRows[0]?.phone;
  if (!phone) return { skip: 'missing_phone' };

  const { data: candidate, error: candidateError } = await supabase
    .from('candidates')
    .select('id, phone')
    .eq('phone', phone)
    .maybeSingle();

  if (candidateError) throw candidateError;
  if (!candidate) return { skip: 'candidate_not_found' };

  let applicationQuery = supabase
    .from('applications')
    .select('id, current_stage, ai_call_attempts, created_at, is_archived')
    .eq('candidate_id', candidate.id)
    .eq('is_archived', false)
    .order('created_at', { ascending: false });

  if (onlyResumeReview) applicationQuery = applicationQuery.eq('current_stage', 'resume_screening');

  const { data: applications, error: applicationError } = await applicationQuery;

  if (applicationError) throw applicationError;
  if (!applications || applications.length === 0) {
    return { skip: onlyResumeReview ? 'resume_review_application_not_found' : 'application_not_found' };
  }

  const withAttempts = applications.filter((app) => (app.ai_call_attempts || 0) > 0);
  const shortlist = withAttempts.length === 1 ? withAttempts : applications;
  if (shortlist.length !== 1) return { skip: 'ambiguous_application_match', candidateId: candidate.id };

  const application = shortlist[0];
  const { data: existingLogs, error: logError } = await supabase
    .from('call_logs')
    .select('id, application_id, vendor_call_id, called_at, parsed_fields')
    .eq('application_id', application.id)
    .in('vendor', vendors.length > 0 ? vendors : ['subverse', 'bolna'])
    .order('called_at', { ascending: false })
    .limit(1);

  if (logError) throw logError;

  return {
    applicationId: application.id,
    callLog: existingLogs?.[0] || null,
    matchType: onlyResumeReview ? 'phone_resume_review' : 'phone_any_stage',
  };
}

async function runCsvCallRecovery({
  supabase,
  csvText,
  csvFilename = 'uploaded.csv',
  apply = false,
  onlyResumeReview = true,
}) {
  const rows = parse(csvText, { columns: true, skip_empty_lines: true })
    .map(parseCsvRow)
    .filter((row) => row.phone);

  const groups = new Map();
  for (const row of rows) {
    const list = groups.get(row.phone) || [];
    list.push(row);
    groups.set(row.phone, list);
  }

  const summary = {
    phones_in_csv: groups.size,
    matched: 0,
    updated: 0,
    inserted_call_logs: 0,
    stage_updates: 0,
    skipped: {},
  };

  const details = [];

  for (const [phone, groupRows] of groups.entries()) {
    groupRows.sort((a, b) => new Date(a.time || 0).getTime() - new Date(b.time || 0).getTime());
    const bestRow = [...groupRows].sort(compareRows)[0];
    const resolution = await resolveTarget(supabase, groupRows, onlyResumeReview);

    if (resolution.skip) {
      summary.skipped[resolution.skip] = (summary.skipped[resolution.skip] || 0) + 1;
      details.push({ phone, status: 'skipped', reason: resolution.skip });
      continue;
    }

    summary.matched += 1;

    const attempts = groupRows.map((row, index) => buildAttempt(row, index));
    const topFields = mergeNonNullFields(
      {
        callId: bestRow.callId || null,
        duration: bestRow.duration || null,
        recordingUrl: bestRow.recordingUrl || null,
        transcript: bestRow.transcript || null,
        summary: bestRow.summary || null,
        totalCost: bestRow.totalCost || null,
        hangupBy: bestRow.hangupBy || null,
        hangupReason: bestRow.hangupReason || null,
      },
      bestRow.analysis,
      {
        attempts,
        vendor_call_ids: uniqueStrings(groupRows.map((row) => row.callId)),
        latest_attempt_key: attempts[attempts.length - 1]?.attempt_key || null,
        latest_attempt_outcome: attempts[attempts.length - 1]?.outcome || null,
      }
    );

    const callLogPayload = {
      vendor_call_id: bestRow.callId || resolution.callLog?.vendor_call_id || null,
      parsed_fields: topFields,
      outcome: mapCsvStatusToOutcome(bestRow.callStatus),
      summary: bestRow.summary || null,
      duration_seconds: bestRow.duration || null,
      called_at: bestRow.time || resolution.callLog?.called_at || new Date().toISOString(),
      raw_payload: {
        source: 'csv_recovery',
        csv_file: path.basename(csvFilename),
        phone,
        vendor: bestRow.vendor,
        imported_at: new Date().toISOString(),
        rows: groupRows.map((row) => ({
          callId: row.callId,
          vendor: row.vendor,
          time: row.time,
          scheduledAt: row.scheduledAt,
          callStatus: row.callStatus,
          duration: row.duration,
          recordingUrl: row.recordingUrl,
          transcript: row.transcript,
          summary: row.summary,
          totalCost: row.totalCost,
          hangupBy: row.hangupBy,
          hangupReason: row.hangupReason,
          analysis: row.analysis,
        })),
      },
    };

    const stageUpdate = deriveStage(bestRow);

    if (!apply) {
      details.push({
        phone,
        status: 'dry_run',
        applicationId: resolution.applicationId,
        callLogId: resolution.callLog?.id || null,
        matchType: resolution.matchType,
        stageUpdate,
        bestCallId: bestRow.callId,
        bestStatus: bestRow.callStatus,
      });
      continue;
    }

    let callLogId = resolution.callLog?.id || null;
    if (resolution.callLog) {
      const { error } = await supabase
        .from('call_logs')
        .update(callLogPayload)
        .eq('id', resolution.callLog.id);
      if (error) throw error;
    } else {
      const { data, error } = await supabase
        .from('call_logs')
        .insert({
          application_id: resolution.applicationId,
          call_type: 'ai',
          vendor: bestRow.vendor || 'subverse',
          called_by: null,
          ...callLogPayload,
        })
        .select('id')
        .single();
      if (error) throw error;
      callLogId = data.id;
      summary.inserted_call_logs += 1;
    }

    const { data: application, error: loadError } = await supabase
      .from('applications')
      .select('aggregated_ai_fields, current_stage, screening_result')
      .eq('id', resolution.applicationId)
      .single();
    if (loadError) throw loadError;

    const mergedAiFields = mergeNonNullFields(application.aggregated_ai_fields, topFields);
    if (bestRow.summary) mergedAiFields._last_summary = bestRow.summary;
    const interested = deriveAiDecision(bestRow.analysis).interested;
    if (interested !== null) mergedAiFields._interested = interested;

    const applicationUpdates = {
      aggregated_ai_fields: mergedAiFields,
    };

    const shouldApplyStageUpdate = stageUpdate && (
      ['resume_screening', 'ai_call'].includes(application.current_stage)
      || (application.current_stage === 'rejected' && stageUpdate.screening_result === 'shortlisted')
    );

    if (shouldApplyStageUpdate) {
      applicationUpdates.current_stage = stageUpdate.current_stage;
      applicationUpdates.screening_result = stageUpdate.screening_result;
      applicationUpdates.stage_updated_at = new Date().toISOString();
    }

    const { error: applicationUpdateError } = await supabase
      .from('applications')
      .update(applicationUpdates)
      .eq('id', resolution.applicationId);
    if (applicationUpdateError) throw applicationUpdateError;

    if (shouldApplyStageUpdate) {
      const { error: stageHistoryError } = await supabase
        .from('stage_history')
        .insert({
          application_id: resolution.applicationId,
          from_stage: application.current_stage,
          to_stage: stageUpdate.current_stage,
          changed_by: null,
          reason: stageUpdate.reason,
        });
      if (stageHistoryError) throw stageHistoryError;
      summary.stage_updates += 1;
    }

    summary.updated += 1;
    details.push({
      phone,
      status: 'updated',
      applicationId: resolution.applicationId,
      callLogId,
      matchType: resolution.matchType,
      stageUpdate,
      bestCallId: bestRow.callId,
      bestStatus: bestRow.callStatus,
    });
  }

  return { summary, details };
}

module.exports = { runCsvCallRecovery };
