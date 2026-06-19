'use strict';

const { deriveAiDecision, normalizeBooleanish } = require('./aiDecision');

function normalizeExtractionKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function isMeaningfulExtractionValue(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    return normalized !== '' && normalized !== 'null';
  }
  return true;
}

function pickExtractionValue(values = {}) {
  for (const key of ['objective', 'subjective', 'validation']) {
    if (isMeaningfulExtractionValue(values[key])) return values[key];
  }
  return null;
}

function flattenBolnaExtractedData(extracted = {}) {
  if (!extracted || typeof extracted !== 'object' || Array.isArray(extracted)) return {};

  const flat = {};
  const seen = new Set();

  function uniqueKey(baseKey, categoryKey) {
    if (!seen.has(baseKey)) {
      seen.add(baseKey);
      return baseKey;
    }
    const prefixed = `${categoryKey}_${baseKey}`;
    if (!seen.has(prefixed)) {
      seen.add(prefixed);
      return prefixed;
    }
    let index = 2;
    while (seen.has(`${prefixed}_${index}`)) index += 1;
    const key = `${prefixed}_${index}`;
    seen.add(key);
    return key;
  }

  for (const [categoryName, categoryValue] of Object.entries(extracted)) {
    if (!categoryValue || typeof categoryValue !== 'object' || Array.isArray(categoryValue)) {
      const key = normalizeExtractionKey(categoryName);
      if (key && isMeaningfulExtractionValue(categoryValue)) flat[key] = categoryValue;
      continue;
    }

    const categoryKey = normalizeExtractionKey(categoryName) || 'extraction';
    for (const [extractionName, extractionValue] of Object.entries(categoryValue)) {
      const baseKey = normalizeExtractionKey(extractionName);
      if (!baseKey) continue;

      if (!extractionValue || typeof extractionValue !== 'object' || Array.isArray(extractionValue)) {
        if (isMeaningfulExtractionValue(extractionValue)) flat[uniqueKey(baseKey, categoryKey)] = extractionValue;
        continue;
      }

      const key = uniqueKey(baseKey, categoryKey);
      const primaryValue = pickExtractionValue(extractionValue);
      if (primaryValue !== null) flat[key] = primaryValue;

      for (const [part, partValue] of Object.entries(extractionValue)) {
        if (isMeaningfulExtractionValue(partValue)) {
          flat[`${key}_${normalizeExtractionKey(part)}`] = partValue;
        }
      }
    }
  }

  return flat;
}

/**
 * Parser contract — both parsers return:
 * {
 *   outcome: 'answered' | 'no_answer' | 'busy' | 'failed',
 *   interested: true | false | null,
 *   summary: string | null,
 *   fields: {}  // all other dynamic fields as flat key-value
 * }
 */

function parseBolnaPayload(payload) {
  // Bolna execution/webhook payload shape:
  // {
  //   id / execution_id: UUID,
  //   status: 'completed' | 'in-progress' | 'failed' | 'no-answer' | 'busy' |
  //           'call-disconnected' | 'canceled' | 'balance-low' | 'queued' | 'ringing' | 'initiated',
  //   conversation_time: float (seconds),
  //   transcript: string,
  //   extracted_data: { ...agent-defined fields },
  //   context_details: { ...user_data passed at trigger },
  //   telephony_data: { duration, recording_url, from_number, to_number, ... }
  // }

  const statusMap = {
    completed:           'answered',
    'call-disconnected': 'answered',
    'in-progress':       'placed',
    initiated:           'placed',
    ringing:             'ringing',
    queued:              'queued',
    'no-answer':         'no_answer',
    busy:                'busy',
    failed:              'failed',
    canceled:            'failed',
    'balance-low':       'failed',
  };

  const rawStatus = payload.status || '';
  const outcome = statusMap[rawStatus] ?? 'failed';

  const extracted = payload.extracted_data && typeof payload.extracted_data === 'object'
    ? payload.extracted_data
    : {};
  const flattenedExtractions = flattenBolnaExtractedData(extracted);
  const telephony = payload.telephony_data || {};

  // Interest detection from extracted_data
  let interested = normalizeBooleanish(flattenedExtractions.interested);
  if (interested === null) interested = deriveAiDecision(flattenedExtractions).interested;

  // Summary only from agent-extracted field — never use raw transcript as summary
  const summary = flattenedExtractions.summary || payload.summary || null;

  // Drop infra/noise keys from extracted before storing
  const EXTRACT_DROP = new Set(['summary', 'transcript', 'recording_url']);
  const cleanExtracted = Object.fromEntries(
    Object.entries(flattenedExtractions).filter(([k, v]) => !EXTRACT_DROP.has(k) && v !== null && v !== undefined)
  );

  const fields = {
    executionId:   payload.id || payload.execution_id || null,
    duration:      telephony.duration || payload.conversation_duration || payload.conversation_time || null,
    recordingUrl:  telephony.recording_url || null,
    transcript:    typeof payload.transcript === 'string' ? payload.transcript : null,
    ...cleanExtracted,
  };

  return { outcome, interested, summary, fields };
}

function parseSubversePayload(payload) {
  // Actual Subverse webhook shape (verified from real payloads):
  // {
  //   eventType: 'call.in_queue' | 'call.placed' | 'call.completed' | 'call.errored' | 'call.canceled' | 'call.expired',
  //   createdAt: '2026-03-26T08:16:04.609Z',
  //   data: {
  //     callId: '4600724b-...',
  //     customerNumber: '+917696676193',
  //     agentName: 'hr_agent_test',
  //     botNumber: '+919228055509',
  //     agentVersion: 'default - v5',
  //     duration: 282,                    // seconds (NOT callDuration)
  //     recordingURL: 'https://...',      // capital URL (NOT recordingUrl)
  //     transcript: [{assistant:'...', user:'...'}, ...],  // array of turns
  //     analysis: {                       // flat object — all custom agent fields here
  //       summary: '...',
  //       user_sentiment: 'Neutral',
  //       status_to_take_forward: true,
  //       hr_screening_call_status: 'Shortlisted',
  //       expected_salary: '25,000',
  //       ... (all agent-defined extraction fields)
  //     }
  //   }
  // }
  const eventType = payload.eventType || '';
  const data = payload.data || {};
  const analysis = data.analysis || {};
  const analysisTranscript = analysis.transcript || analysis.Transcript || null;
  const analysisRecordingUrl =
    analysis.recordingURL ||
    analysis.RecordingURL ||
    analysis.recordingUrl ||
    analysis.RecordingUrl ||
    null;

  const eventOutcomeMap = {
    'call.in_queue':      'queued',
    'call.placed':        'placed',
    'call.completed':     'answered',
    'call.errored':       'failed',
    'call.canceled':      'failed',
    'call.expired':       'failed',
    'workflow.in_queue':  'queued',
    'workflow.started':   'placed',
    'workflow.completed': 'answered',
    'workflow.failed':    'failed',
  };
  const outcome = eventOutcomeMap[eventType] ?? 'failed';

  // summary lives directly in analysis
  const summary = analysis.summary || null;

  // Detect interest from agent-extracted fields
  const { interested } = deriveAiDecision(analysis);

  // Drop infrastructure/noise fields from analysis before spreading into stored fields
  const ANALYSIS_DROP = new Set([
    'Transcript', 'transcript',
    'CallDirection', 'callDirection',
    'RecordingUrl', 'recordingUrl', 'RecordingURL', 'recordingURL',
    'CallDuration', 'callDuration',
    'CustomerNumber', 'customerNumber',
    'BotNumber', 'botNumber',
    'AgentName', 'agentName',
    'CallStatus', 'callStatus',
  ]);
  const cleanAnalysis = Object.fromEntries(
    Object.entries(analysis).filter(([k, v]) => !ANALYSIS_DROP.has(k) && v !== null && v !== undefined)
  );

  // Preserve useful infrastructure fields explicitly (non-null only)
  const fields = {
    callId:       data.callId       || null,
    duration:     data.duration     || null,   // seconds
    recordingUrl: data.recordingURL || data.recordingUrl || analysisRecordingUrl || null,
    transcript:   Array.isArray(data.transcript)
      ? data.transcript
      : Array.isArray(analysisTranscript)
        ? analysisTranscript
        : typeof analysisTranscript === 'string'
          ? analysisTranscript
          : null,
    summary:      summary,
    ...(data.customerNumber ? { customerNumber: data.customerNumber } : {}),
    ...(data.botNumber ? { botNumber: data.botNumber } : {}),
    ...(data.agentName ? { agentName: data.agentName } : {}),
    ...cleanAnalysis,
  };

  return { outcome, interested, summary, fields, callId: data.callId || null };
}

module.exports = { parseBolnaPayload, parseSubversePayload };
