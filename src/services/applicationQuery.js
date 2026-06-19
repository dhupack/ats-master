'use strict';

const ALLOWED_SORT_COLUMNS = new Set([
  'created_at',
  'stage_updated_at',
  'ai_call_attempts',
  'current_stage',
  'last_called_at',
]);

function sanitizeSort(sortBy = 'created_at', sortOrder = 'desc') {
  const resolvedSortBy = ALLOWED_SORT_COLUMNS.has(sortBy) ? sortBy : 'created_at';
  const resolvedSortOrder = String(sortOrder).toLowerCase() === 'asc' ? 'asc' : 'desc';
  return { sortBy: resolvedSortBy, sortOrder: resolvedSortOrder };
}

function cleanSearchTerm(search) {
  if (!search) return '';
  return String(search).trim().replace(/[(),]/g, ' ');
}

function applyApplicationFilters(query, filters = {}, opts = {}) {
  const {
    includeArchived = false,
    userRole = null,
    forceExcludeArchived = false,
  } = opts;

  const {
    job_opening_id,
    assigned_to,
    current_stage,
    screening_result,
    source,
    created_from,
    created_to,
    ai_field_key,
    ai_field_value,
    ai_field_operator,
    search,
  } = filters;

  const canSeeArchived = includeArchived === true && userRole === 'admin';
  if (forceExcludeArchived || !canSeeArchived) {
    query = query.eq('is_archived', false);
  }

  if (job_opening_id) query = query.eq('job_opening_id', job_opening_id);
  if (assigned_to) query = query.eq('assigned_to', assigned_to);
  if (current_stage) query = query.eq('current_stage', current_stage);
  if (screening_result) query = query.eq('screening_result', screening_result);
  if (source) query = query.eq('candidates.source', source);
  if (created_from) query = query.gte('created_at', created_from);
  if (created_to) query = query.lte('created_at', created_to);

  const searchTerm = cleanSearchTerm(search);
  if (searchTerm) {
    query = query.or(
      `full_name.ilike.%${searchTerm}%,email.ilike.%${searchTerm}%,phone.ilike.%${searchTerm}%`,
      { foreignTable: 'candidates' }
    );
  }

  if (ai_field_key && ai_field_value !== undefined && ai_field_value !== null && ai_field_value !== '') {
    const op = ai_field_operator || 'eq';
    if (op === 'eq') query = query.eq(`aggregated_ai_fields->>${ai_field_key}`, ai_field_value);
    else if (op === 'lt') query = query.lt(`aggregated_ai_fields->>${ai_field_key}`, ai_field_value);
    else if (op === 'gt') query = query.gt(`aggregated_ai_fields->>${ai_field_key}`, ai_field_value);
    else if (op === 'contains') query = query.ilike(`aggregated_ai_fields->>${ai_field_key}`, `%${ai_field_value}%`);
  }

  return query;
}

module.exports = {
  applyApplicationFilters,
  sanitizeSort,
};
