'use strict';

const OUTCOME_RANK = {
  triggered: 0,
  queued: 1,
  placed: 2,
  ringing: 3,
  failed: 4,
  busy: 5,
  no_answer: 5,
  answered: 6,
};

function pickPreferredOutcome(existingOutcome, incomingOutcome) {
  if (!existingOutcome) return incomingOutcome || null;
  if (!incomingOutcome) return existingOutcome;

  const existingRank = OUTCOME_RANK[existingOutcome] ?? -1;
  const incomingRank = OUTCOME_RANK[incomingOutcome] ?? -1;
  return incomingRank >= existingRank ? incomingOutcome : existingOutcome;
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

function pickFirstNonEmpty(...values) {
  for (const value of values) {
    if (value !== null && value !== undefined && value !== '') return value;
  }
  return null;
}

function normalizeTimestamp(...values) {
  for (const value of values) {
    if (!value) continue;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
  }
  return null;
}

function uniqueStrings(values) {
  return Array.from(new Set((values || []).filter(Boolean).map((value) => String(value))));
}

function toPositiveInteger(value) {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return Math.max(Math.round(numeric), 0);
}

function buildSubverseAttemptSnapshot(payload, parsed) {
  const data = payload?.data || {};
  const attemptNumber = pickFirstNonEmpty(data.retryAttempt, data.attempt, data.attemptNumber);
  const vendorCallId = pickFirstNonEmpty(data.callId, data.attemptId, data.callAttemptId);
  const timestamp = normalizeTimestamp(
    data.completedAt,
    data.answeredAt,
    data.startedAt,
    payload?.createdAt
  );

  const attemptKey = String(
    pickFirstNonEmpty(
      data.attemptId,
      data.callAttemptId,
      attemptNumber !== null ? `retry:${attemptNumber}` : null,
      vendorCallId,
      `${payload?.eventType || 'event'}:${timestamp || 'unknown'}`
    )
  );

  return {
    attempt_key: attemptKey,
    vendor_call_id: vendorCallId || null,
    attempt_number: attemptNumber !== null ? Number(attemptNumber) : null,
    timestamp,
    outcome: parsed?.outcome || null,
    event_name: payload?.eventType || null,
    duration: toPositiveInteger(pickFirstNonEmpty(parsed?.fields?.duration, data.duration)),
    recordingUrl: pickFirstNonEmpty(parsed?.fields?.recordingUrl, data.recordingURL, data.recordingUrl),
    transcript: pickFirstNonEmpty(parsed?.fields?.transcript),
    summary: pickFirstNonEmpty(parsed?.summary),
    interested: parsed?.interested ?? null,
    events: payload?.eventType
      ? [{
          name: payload.eventType,
          timestamp: normalizeTimestamp(payload.createdAt),
          outcome: parsed?.outcome || null,
        }]
      : [],
  };
}

function buildBolnaAttemptSnapshot(payload, parsed) {
  const telephony = payload?.telephony_data || {};
  const attemptNumber = pickFirstNonEmpty(
    telephony.retry_attempt,
    telephony.attempt_number,
    payload?.retry_attempt,
    payload?.attempt
  );
  const vendorCallId = pickFirstNonEmpty(
    telephony.attempt_id,
    payload?.attempt_id,
    payload?.execution_id,
    payload?.id
  );
  const timestamp = normalizeTimestamp(
    telephony.ended_at,
    telephony.started_at,
    payload?.updated_at,
    payload?.created_at
  );

  const attemptKey = String(
    pickFirstNonEmpty(
      telephony.attempt_id,
      payload?.attempt_id,
      attemptNumber !== null ? `retry:${attemptNumber}` : null,
      vendorCallId,
      `${payload?.status || 'event'}:${timestamp || 'unknown'}`
    )
  );

  return {
    attempt_key: attemptKey,
    vendor_call_id: vendorCallId || null,
    attempt_number: attemptNumber !== null ? Number(attemptNumber) : null,
    timestamp,
    outcome: parsed?.outcome || null,
    event_name: payload?.status || null,
    duration: toPositiveInteger(
      pickFirstNonEmpty(parsed?.fields?.duration, telephony.duration, payload?.conversation_duration, payload?.conversation_time)
    ),
    recordingUrl: pickFirstNonEmpty(parsed?.fields?.recordingUrl, telephony.recording_url),
    transcript: pickFirstNonEmpty(parsed?.fields?.transcript),
    summary: pickFirstNonEmpty(parsed?.summary),
    interested: parsed?.interested ?? null,
    events: payload?.status
      ? [{
          name: payload.status,
          timestamp: normalizeTimestamp(payload.updated_at, payload.created_at),
          outcome: parsed?.outcome || null,
        }]
      : [],
  };
}

function mergeAttemptHistory(existingParsedFields, attemptSnapshot) {
  const attempts = Array.isArray(existingParsedFields?.attempts)
    ? existingParsedFields.attempts.map((attempt) => ({ ...attempt, events: Array.isArray(attempt.events) ? [...attempt.events] : [] }))
    : [];

  if (!attemptSnapshot?.attempt_key) {
    return {
      attempts,
      latestAttempt: attempts[attempts.length - 1] || null,
      vendorCallIds: uniqueStrings(existingParsedFields?.vendor_call_ids),
    };
  }

  const index = attempts.findIndex((attempt) =>
    attempt.attempt_key === attemptSnapshot.attempt_key ||
    (attempt.vendor_call_id && attemptSnapshot.vendor_call_id && attempt.vendor_call_id === attemptSnapshot.vendor_call_id)
  );

  if (index >= 0) {
    const current = attempts[index];
    const merged = mergeNonNullFields(current, attemptSnapshot);
    merged.outcome = pickPreferredOutcome(current.outcome, attemptSnapshot.outcome);

    const existingEvents = Array.isArray(current.events) ? current.events : [];
    const incomingEvents = Array.isArray(attemptSnapshot.events) ? attemptSnapshot.events : [];
    merged.events = [
      ...existingEvents,
      ...incomingEvents.filter((event) => {
        const key = `${event?.name || ''}|${event?.timestamp || ''}|${event?.outcome || ''}`;
        return !existingEvents.some((existing) => `${existing?.name || ''}|${existing?.timestamp || ''}|${existing?.outcome || ''}` === key);
      }),
    ];

    attempts[index] = merged;
  } else {
    attempts.push({
      ...attemptSnapshot,
      events: Array.isArray(attemptSnapshot.events) ? [...attemptSnapshot.events] : [],
    });
  }

  attempts.sort((left, right) => {
    const leftTime = left.timestamp ? new Date(left.timestamp).getTime() : 0;
    const rightTime = right.timestamp ? new Date(right.timestamp).getTime() : 0;
    return leftTime - rightTime;
  });

  return {
    attempts,
    latestAttempt: attempts[attempts.length - 1] || null,
    vendorCallIds: uniqueStrings([
      ...(existingParsedFields?.vendor_call_ids || []),
      ...attempts.map((attempt) => attempt.vendor_call_id),
    ]),
  };
}

module.exports = {
  buildBolnaAttemptSnapshot,
  buildSubverseAttemptSnapshot,
  mergeAttemptHistory,
  mergeNonNullFields,
  pickFirstNonEmpty,
  pickPreferredOutcome,
  toPositiveInteger,
  uniqueStrings,
};
