'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');
const {
  getContextFieldDefinitions,
  normalizeMandatoryContextFields,
  resolveRequiredFields,
} = require('../services/callContext');
const { getApplicableBotsForJob } = require('../services/botSelection');

const router = Router();

function normalizeProfileCode(value) {
  return String(value || '').trim().toUpperCase();
}

function normalizeProfileName(value) {
  return String(value || '').trim();
}

function normalizeContextFields(value) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function isMissingContextFieldsColumn(error) {
  const message = String(error?.message || '');
  return message.includes('context_fields') || message.includes('default_bot_config_id');
}

function isMissingDefaultBotColumn(error) {
  return String(error?.message || '').includes('default_bot_config_id');
}

async function resolveJobProfile(profileCodeInput, profileNameInput) {
  const profile_code = normalizeProfileCode(profileCodeInput);
  const profile_name = normalizeProfileName(profileNameInput);

  if (!profile_code) {
    return { error: { status: 400, message: 'profile_code is required' } };
  }

  const { data: existing, error: fetchError } = await supabase
    .from('job_profiles')
    .select('code, name, is_active')
    .eq('code', profile_code)
    .maybeSingle();

  if (fetchError) {
    return { error: { status: 500, message: 'Failed to fetch job profile' } };
  }

  if (existing) {
    if (profile_name && existing.name.trim().toLowerCase() !== profile_name.toLowerCase()) {
      return {
        error: {
          status: 409,
          message: `Profile ${profile_code} already exists as "${existing.name}"`,
        },
      };
    }
    if (!existing.is_active) {
      const { data: reactivated, error: updateError } = await supabase
        .from('job_profiles')
        .update({ is_active: true })
        .eq('code', profile_code)
        .select('code, name')
        .single();

      if (updateError) {
        return { error: { status: 500, message: 'Failed to reactivate job profile' } };
      }
      return { profile: reactivated };
    }
    return { profile: existing };
  }

  if (!profile_name) {
    return { error: { status: 400, message: 'profile_name is required for ad hoc profiles' } };
  }

  const { data: created, error: insertError } = await supabase
    .from('job_profiles')
    .insert({ code: profile_code, name: profile_name, is_active: true })
    .select('code, name')
    .single();

  if (insertError) {
    if (insertError.code === '23505') {
      return { error: { status: 409, message: `Profile ${profile_code} already exists` } };
    }
    return { error: { status: 500, message: 'Failed to create ad hoc job profile' } };
  }

  return { profile: created };
}

// GET /job-openings/profiles  — dropdown data for the UI
router.get('/profiles', async (req, res) => {
  const { data, error } = await supabase
    .from('job_profiles')
    .select('code, name')
    .eq('is_active', true)
    .order('code');

  if (error) return res.status(500).json({ error: 'Failed to fetch job profiles' });

  // Sort numerically by trailing number in code (e.g. MCT2 < MCT10)
  const sorted = (data || []).sort((a, b) => {
    const numA = parseInt(a.code.replace(/\D/g, ''), 10) || 0;
    const numB = parseInt(b.code.replace(/\D/g, ''), 10) || 0;
    return numA !== numB ? numA - numB : a.code.localeCompare(b.code);
  });
  res.json(sorted);
});

// GET /job-openings
router.get('/', async (req, res) => {
  const { status } = req.query;

  let query = supabase
    .from('job_openings')
    .select('*, job_profiles(name)')
    .order('created_at', { ascending: false });

  if (status) query = query.eq('status', status);

  const { data, error } = await query;
  if (error) return res.status(500).json({ error: 'Failed to fetch job openings' });
  res.json(data);
});

// POST /job-openings
router.post('/', async (req, res) => {
  const { profile_code, profile_name, openings_count, status, description, custom_stages, context_fields, location, default_bot_config_id } = req.body;

  const { profile, error: profileError } = await resolveJobProfile(profile_code, profile_name);
  if (profileError) return res.status(profileError.status).json({ error: profileError.message });

  const payload = {
    profile_code: profile.code,
    title: profile.name,
    openings_count: openings_count ?? 1,
    status: status || 'draft',
    description: description || null,
    custom_stages: custom_stages || null,
    location: location ? String(location).trim() : null,
    default_bot_config_id: default_bot_config_id || null,
    created_by: req.user.id,
  };
  if ('context_fields' in req.body) payload.context_fields = normalizeContextFields(context_fields);

  let result = await supabase
    .from('job_openings')
    .insert(payload)
    .select('*, job_profiles(name)')
    .single();

  if (isMissingContextFieldsColumn(result.error)) {
    if (isMissingDefaultBotColumn(result.error) && payload.default_bot_config_id) {
      return res.status(500).json({ error: 'Database migration 027_job_openings_default_bot_config.sql must be applied before saving a job default bot' });
    }
    if (Object.keys(payload.context_fields || {}).length > 0) {
      return res.status(500).json({ error: 'Database migration 023_bot_mandatory_context_fields.sql must be applied before saving job call fields' });
    }
    const fallbackPayload = { ...payload };
    delete fallbackPayload.context_fields;
    delete fallbackPayload.default_bot_config_id;
    result = await supabase
      .from('job_openings')
      .insert(fallbackPayload)
      .select('*, job_profiles(name)')
      .single();
  }

  const { data, error } = result;
  if (error) return res.status(500).json({ error: 'Failed to create job opening' });
  res.status(201).json(data);
});

// PATCH /job-openings/:id
router.patch('/:id', async (req, res) => {
  const allowed = ['profile_code', 'openings_count', 'status', 'description', 'custom_stages', 'context_fields', 'location', 'default_bot_config_id'];
  const updates = {};
  for (const key of allowed) {
    if (key in req.body) updates[key] = req.body[key];
  }

  if ('context_fields' in updates) {
    updates.context_fields = normalizeContextFields(updates.context_fields);
  }
  if ('location' in updates) {
    updates.location = updates.location ? String(updates.location).trim() : null;
  }
  if ('default_bot_config_id' in updates) {
    updates.default_bot_config_id = updates.default_bot_config_id || null;
  }

  // If profile_code is being updated, sync title too
  if (updates.profile_code) {
    const { profile, error: profileError } = await resolveJobProfile(updates.profile_code, req.body.profile_name);
    if (profileError) return res.status(profileError.status).json({ error: profileError.message });
    updates.profile_code = profile.code;
    updates.title = profile.name;
  }

  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: 'No allowed fields provided' });
  }

  let result = await supabase
    .from('job_openings')
    .update(updates)
    .eq('id', req.params.id)
    .select('*, job_profiles(name)')
    .single();

  if (isMissingContextFieldsColumn(result.error)) {
    if (isMissingDefaultBotColumn(result.error) && updates.default_bot_config_id) {
      return res.status(500).json({ error: 'Database migration 027_job_openings_default_bot_config.sql must be applied before saving a job default bot' });
    }
    if (Object.keys(updates.context_fields || {}).length > 0) {
      return res.status(500).json({ error: 'Database migration 023_bot_mandatory_context_fields.sql must be applied before saving job call fields' });
    }
    const fallbackUpdates = { ...updates };
    delete fallbackUpdates.context_fields;
    delete fallbackUpdates.default_bot_config_id;
    result = await supabase
      .from('job_openings')
      .update(fallbackUpdates)
      .eq('id', req.params.id)
      .select('*, job_profiles(name)')
      .single();
  }

  const { data, error } = result;
  if (error) return res.status(500).json({ error: 'Failed to update job opening' });
  res.json(data);
});

// GET /job-openings/:id/upload-requirements
// Returns job context field values + which are required by applicable bots.
// Powers the pre-upload checklist in AddApplicationModal and the bulk-context editor.
router.get('/:id/upload-requirements', async (req, res) => {
  let jobResult = await supabase
    .from('job_openings')
    .select('id, title, profile_code, location, department, context_fields, default_bot_config_id')
    .eq('id', req.params.id)
    .maybeSingle();

  if (isMissingContextFieldsColumn(jobResult.error)) {
    jobResult = await supabase
      .from('job_openings')
      .select('id, title, profile_code, location, department')
      .eq('id', req.params.id)
      .maybeSingle();
  }

  const { data: job, error: jobError } = jobResult;
  if (jobError) return res.status(500).json({ error: 'Failed to load job opening' });
  if (!job) return res.status(404).json({ error: 'Job opening not found' });

  const { data: botConfigs } = await supabase
    .from('bot_configurations')
    .select('id, agent_name, agent_id, job_opening_id, is_default, mandatory_context_fields');

  const applicable = getApplicableBotsForJob(botConfigs, job);

  const templateBot = applicable[0] || null;

  const requiredFields = Array.from(new Map(
    applicable
      .flatMap((bot) => resolveRequiredFields(bot.mandatory_context_fields))
      .map((field) => [field.key, field])
  ).values());
  const requiredKeys = new Set(requiredFields.map((f) => f.mappedKey || f.key));

  // Standard job-sourced fields with their current values
  const JOB_FIELD_MAP = {
    job_location:     job.location     || null,
    job_title:        job.title        || null,
    job_profile_code: job.profile_code || null,
    job_department:   job.department   || null,
  };

  const standardFields = getContextFieldDefinitions()
    .filter((f) => f.source === 'job')
    .map((f) => {
      const current_value = JOB_FIELD_MAP[f.key] ?? job.context_fields?.[f.key] ?? null;
      return {
        key: f.key,
        label: f.label,
        source: 'job',
        upload_headers: f.uploadHeaders,
        current_value,
        is_filled: Boolean(current_value),
        is_required: requiredKeys.has(f.key),
      };
    });

  // Custom key/value fields set on the job
  const customFields = Object.entries(job.context_fields || {})
    .filter(([key]) => !standardFields.find((f) => f.key === key))
    .map(([key, value]) => ({
      key,
      label: key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      source: 'job',
      upload_headers: [key],
      current_value: value || null,
      is_filled: Boolean(value),
      is_required: requiredKeys.has(key),
      custom: true,
    }));

  const knownJobFieldKeys = new Set([
    ...standardFields.map((f) => f.key),
    ...customFields.map((f) => f.key),
  ]);
  const missingRequiredJobFields = requiredFields
    .filter((field) => field.source === 'job' && !knownJobFieldKeys.has(field.mappedKey || field.key))
    .map((field) => ({
      key: field.mappedKey || field.key,
      label: field.label,
      source: 'job',
      upload_headers: field.uploadHeaders || [field.key],
      current_value: null,
      is_filled: false,
      is_required: true,
      custom: !!field.custom,
    }));

  // Candidate-sourced fields (always come from CSV per row)
  const candidateFields = getContextFieldDefinitions()
    .filter((f) => f.source === 'candidate')
    .map((f) => ({
      key: f.key,
      label: f.label,
      source: 'candidate',
      upload_headers: f.uploadHeaders,
      current_value: null,
      is_filled: false,
      is_required: requiredKeys.has(f.key),
    }));

  const uploadFields = requiredFields
    .filter((field) => field.source === 'upload')
    .map((field) => ({
      key: field.key,
      label: field.label,
      source: 'upload',
      upload_headers: field.uploadHeaders || [field.key],
      current_value: null,
      is_filled: false,
      is_required: true,
      custom: !!field.custom,
    }));

  res.json({
    job,
    required_fields: [...standardFields, ...customFields, ...missingRequiredJobFields, ...candidateFields, ...uploadFields],
    template_bot_id: templateBot?.id || null,
    template_bot_name: templateBot?.agent_name || null,
    mapped_bot_count: applicable.length,
    needs_bot_mapping: applicable.length === 0,
  });
});

module.exports = router;
