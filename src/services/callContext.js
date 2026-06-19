'use strict';

const CONTEXT_FIELD_DEFINITIONS = [
  {
    key: 'candidate_name',
    label: 'Candidate name',
    source: 'candidate',
    payloadKey: 'name',
    aliases: ['name', 'candidate_name', 'full_name', 'candidate_full_name'],
    uploadHeaders: ['full_name', 'candidate_name', 'name'],
    getValue: ({ application, candidate }) => application?.upload_context?.candidate_name ?? candidate?.full_name,
  },
  {
    key: 'candidate_phone',
    label: 'Candidate phone',
    source: 'candidate',
    payloadKey: 'phone',
    aliases: ['phone', 'candidate_phone', 'mobile', 'phone_number', 'mobile_number'],
    uploadHeaders: ['phone', 'mobile', 'mobile_number'],
    getValue: ({ application, candidate }) => application?.upload_context?.candidate_phone ?? candidate?.phone,
  },
  {
    key: 'job_location',
    label: 'Hiring city / location',
    source: 'job',
    payloadKey: 'hiringCity',
    aliases: ['hiring_city', 'city_of_hiring', 'job_city', 'job_location', 'hiring_location'],
    uploadHeaders: ['hiring_city', 'city_of_hiring', 'job_city', 'job_location', 'hiring_location'],
    getValue: ({ application, job }) => application?.upload_context?.job_location ?? job?.location,
  },
  {
    key: 'job_title',
    label: 'Job title',
    source: 'job',
    payloadKey: 'jobTitle',
    aliases: ['job_title', 'role', 'position'],
    uploadHeaders: ['job_title', 'role', 'position'],
    getValue: ({ application, job }) => application?.upload_context?.job_title ?? job?.title,
  },
  {
    key: 'job_profile_code',
    label: 'Job profile code',
    source: 'job',
    payloadKey: 'jobProfileCode',
    aliases: ['profile_code', 'job_profile_code'],
    uploadHeaders: ['profile_code', 'job_profile_code'],
    getValue: ({ application, job }) => application?.upload_context?.job_profile_code ?? job?.profile_code,
  },
  {
    key: 'job_department',
    label: 'Department',
    source: 'job',
    payloadKey: 'department',
    aliases: ['department', 'job_department'],
    uploadHeaders: ['department', 'job_department'],
    getValue: ({ application, job }) => application?.upload_context?.job_department ?? job?.department,
  },
  {
    key: 'candidate_location',
    label: 'Candidate location',
    source: 'candidate',
    payloadKey: 'candidateLocation',
    aliases: ['location', 'candidate_location', 'candidate_city', 'current_city', 'city'],
    uploadHeaders: ['city', 'location', 'candidate_location', 'current_city'],
    getValue: ({ application, candidate }) => application?.upload_context?.candidate_location ?? candidate?.location,
  },
  {
    key: 'candidate_source',
    label: 'Candidate source',
    source: 'candidate',
    payloadKey: 'candidateSource',
    aliases: ['source', 'source_platform', 'candidate_source', 'channel'],
    uploadHeaders: ['source', 'source_platform', 'candidate_source', 'channel'],
    getValue: ({ application, candidate }) => application?.upload_context?.candidate_source ?? candidate?.source,
  },
  {
    key: 'candidate_notice_period',
    label: 'Notice period',
    source: 'candidate',
    payloadKey: 'noticePeriod',
    aliases: ['notice_period', 'notice'],
    uploadHeaders: ['notice_period', 'notice period', 'notice'],
    getValue: ({ application, candidate }) => application?.upload_context?.candidate_notice_period ?? candidate?.notice_period,
  },
  {
    key: 'candidate_email',
    label: 'Candidate email',
    source: 'candidate',
    payloadKey: 'email',
    aliases: ['email', 'candidate_email'],
    uploadHeaders: ['email', 'candidate_email'],
    getValue: ({ application, candidate }) => application?.upload_context?.candidate_email ?? candidate?.email,
  },
  {
    key: 'resume_url',
    label: 'Resume URL',
    source: 'candidate',
    payloadKey: 'resumeUrl',
    aliases: ['resume_url', 'cv_url', 'resume'],
    uploadHeaders: ['resume_url', 'resume url', 'cv_url', 'cv url', 'resume', 'cv'],
    getValue: ({ application, candidate }) => application?.upload_context?.resume_url ?? candidate?.resume_url,
  },
];

const BASE_UPLOAD_HEADERS = ['full_name', 'phone'];
const IMPLICIT_UPLOAD_FIELD_KEYS = new Set(['candidate_name', 'candidate_phone', 'candidate_source']);
const FIELD_BY_KEY = new Map(CONTEXT_FIELD_DEFINITIONS.map((field) => [field.key, field]));
const FIELD_BY_ALIAS = new Map(
  CONTEXT_FIELD_DEFINITIONS.flatMap((field) => [field.key, ...(field.aliases || [])].map((alias) => [normalizeKey(alias), field.key]))
);

function isPresent(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  return true;
}

function normalizeKey(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function toPayloadKey(key) {
  return normalizeKey(key).replace(/_([a-z0-9])/g, (_match, char) => char.toUpperCase());
}

function toLabel(value) {
  return String(value || '')
    .trim()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function mappedValue(mappedKey, { application, candidate, job }) {
  const key = normalizeKey(mappedKey);
  const knownKey = FIELD_BY_ALIAS.get(key) || key;
  const known = FIELD_BY_KEY.get(knownKey);
  if (known) return known.getValue({ application, candidate, job });
  return application?.upload_context?.[key] ?? job?.context_fields?.[key] ?? job?.[key] ?? candidate?.[key];
}

function normalizeFieldObject(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const key = normalizeKey(raw.key || raw.name || raw.label);
  if (!key) return null;

  const hasExplicitMapping = raw.mappedKey || raw.mapped_key || raw.source === 'manual' || raw.source === 'upload';
  if (!hasExplicitMapping) {
    const known = FIELD_BY_KEY.get(FIELD_BY_ALIAS.get(key) || key);
    if (known) return { ...known };
  }

  const source = ['job', 'candidate', 'upload', 'manual'].includes(raw.source) ? raw.source : 'upload';
  const label = String(raw.label || toLabel(key)).trim();
  const aliases = Array.isArray(raw.aliases) ? raw.aliases.map(normalizeKey).filter(Boolean) : [];
  const payloadKey = String(raw.payloadKey || raw.payload_key || toPayloadKey(key)).trim();
  const uploadHeaders = Array.isArray(raw.uploadHeaders || raw.upload_headers)
    ? (raw.uploadHeaders || raw.upload_headers).map(String).filter(Boolean)
    : [key];
  const mappedKey = normalizeKey(raw.mappedKey || raw.mapped_key || '');
  const manualValue = raw.manualValue ?? raw.manual_value ?? raw.defaultValue ?? raw.default_value ?? raw.value ?? null;

  return {
    key,
    label,
    source,
    payloadKey: payloadKey || toPayloadKey(key),
    mappedKey: mappedKey || null,
    manualValue,
    aliases: Array.from(new Set([key, ...aliases])),
    uploadHeaders: source === 'upload' ? Array.from(new Set(uploadHeaders)) : [],
    custom: true,
    getValue: ({ application, candidate, job }) => {
      if (source === 'manual') return manualValue;
      if (mappedKey) return mappedValue(mappedKey, { application, candidate, job });
      if (source === 'job') return application?.upload_context?.[key] ?? job?.[key] ?? job?.context_fields?.[key];
      if (source === 'candidate') return candidate?.[key];
      return application?.upload_context?.[key];
    },
  };
}

function normalizeMandatoryContextFields(value) {
  const rawValues = Array.isArray(value)
    ? value
    : String(value || '')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

  const normalized = [];
  const seen = new Set();

  for (const raw of rawValues) {
    let field = null;
    if (typeof raw === 'string') {
      const key = normalizeKey(raw);
      const knownKey = FIELD_BY_ALIAS.get(key);
      field = knownKey
        ? { ...FIELD_BY_KEY.get(knownKey) }
        : normalizeFieldObject({ key, label: toLabel(raw), source: 'job', uploadHeaders: [key] });
    } else {
      field = normalizeFieldObject(raw);
    }

    if (field && !seen.has(field.key)) {
      seen.add(field.key);
      normalized.push(field.custom
        ? {
            key: field.key,
            label: field.label,
            source: field.source,
            payloadKey: field.payloadKey,
            mappedKey: field.mappedKey,
            manualValue: field.manualValue,
            aliases: field.aliases,
            uploadHeaders: field.uploadHeaders,
          }
        : field.key);
    }
  }

  return normalized;
}

function getContextFieldDefinitions() {
  return CONTEXT_FIELD_DEFINITIONS.map(({ key, label, source, uploadHeaders, aliases }) => ({ key, label, source, uploadHeaders, aliases }));
}

function findContextFieldDefinition(value) {
  const key = normalizeKey(value);
  const knownKey = FIELD_BY_ALIAS.get(key) || key;
  const field = FIELD_BY_KEY.get(knownKey);
  return field ? { key: field.key, label: field.label, source: field.source, uploadHeaders: field.uploadHeaders, aliases: field.aliases } : null;
}

function resolveField(fieldInput) {
  if (typeof fieldInput === 'string') {
    const key = FIELD_BY_ALIAS.get(normalizeKey(fieldInput)) || normalizeKey(fieldInput);
    return FIELD_BY_KEY.get(key) || normalizeFieldObject({ key, label: toLabel(key), source: 'job', uploadHeaders: [key] });
  }
  return normalizeFieldObject(fieldInput);
}

function resolveRequiredFields(value) {
  return normalizeMandatoryContextFields(value).map(resolveField).filter(Boolean);
}

function resolveApplicationParts(application = {}) {
  return {
    candidate: application.candidates || application.candidate || {},
    job: application.job_openings || application.job_opening || {},
  };
}

function buildCallContext({ application = {}, botConfig = {} }) {
  const { candidate, job } = resolveApplicationParts(application);
  const contextData = {
    name: candidate.full_name || '',
    email: candidate.email || '',
    phone: candidate.phone || '',
    candidateId: candidate.id || '',
    applicationId: application.id || '',
    jobOpeningId: application.job_opening_id || job.id || '',
  };

  for (const field of [...CONTEXT_FIELD_DEFINITIONS, ...resolveRequiredFields(botConfig.mandatory_context_fields).filter((field) => field.custom)]) {
    const value = field.getValue({ application, candidate, job, botConfig });
    if (isPresent(value)) {
      contextData[field.payloadKey] = value;
      contextData[field.key] = value;
    }
  }

  return contextData;
}

function getMissingMandatoryContextFields({ application = {}, botConfig = {}, mandatoryFields }) {
  const requiredFields = resolveRequiredFields(
    mandatoryFields === undefined ? botConfig.mandatory_context_fields : mandatoryFields
  );
  if (!requiredFields.length) return [];

  const { candidate, job } = resolveApplicationParts(application);
  return requiredFields
    .filter((field) => !isPresent(field.getValue({ application, candidate, job, botConfig })))
    .map(({ key, label, source, uploadHeaders, custom, mappedKey }) => ({ key, label, source, uploadHeaders, custom: !!custom, mappedKey }));
}

function getUploadTemplateHeaders(requiredFields) {
  const headers = [...BASE_UPLOAD_HEADERS];
  for (const field of resolveRequiredFields(requiredFields)) {
    if (!['candidate', 'upload'].includes(field.source)) continue;
    if (IMPLICIT_UPLOAD_FIELD_KEYS.has(field.key)) continue;
    const mapped = field.mappedKey ? FIELD_BY_KEY.get(FIELD_BY_ALIAS.get(field.mappedKey) || field.mappedKey) : null;
    const header = mapped?.uploadHeaders?.[0] || field.uploadHeaders?.[0] || field.key;
    if (!headers.includes(header)) headers.push(header);
  }
  return headers;
}

function getContextMappingRows(requiredFields, job = {}) {
  return resolveRequiredFields(requiredFields).map((field) => ({
    bot_required_field: field.key,
    label: field.label,
    source_of_truth: field.source === 'job'
      ? `job_openings.${field.mappedKey || (field.custom ? `context_fields.${field.key}` : field.key.replace(/^job_/, ''))}`
      : field.source === 'candidate'
        ? `candidates.${field.mappedKey || field.key.replace(/^candidate_/, '')}`
        : field.source === 'manual'
          ? 'Bot preset manual value'
          : `applications.upload_context.${field.key}`,
    where_to_fill: field.source === 'job' ? 'Job Opening' : field.source === 'candidate' ? 'Candidate profile / upload CSV' : field.source === 'manual' ? 'Bot preset mapping' : 'Application upload CSV or manual add',
    accepted_upload_headers: (field.uploadHeaders || [field.key]).join('|'),
    current_job_value: field.source === 'job'
      ? (field.getValue({ application: { job_openings: job }, job }) || '')
      : '',
    enforced_during_application_upload: 'yes',
  }));
}

module.exports = {
  BASE_UPLOAD_HEADERS,
  buildCallContext,
  getContextFieldDefinitions,
  getContextMappingRows,
  findContextFieldDefinition,
  getMissingMandatoryContextFields,
  getUploadTemplateHeaders,
  normalizeKey,
  normalizeMandatoryContextFields,
  resolveRequiredFields,
};
