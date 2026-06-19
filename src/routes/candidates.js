'use strict';

const { Router } = require('express');
const { parse } = require('csv-parse/sync');
const multer = require('multer');
const supabase = require('../config/supabase');
const { requireRole } = require('../middleware/requireRole');
const { listAuditLogsForEntity, logAuditEvent } = require('../services/auditLog');
const {
  getMissingMandatoryContextFields,
  normalizeMandatoryContextFields,
  resolveRequiredFields,
} = require('../services/callContext');
const { getApplicableBotsForJob } = require('../services/botSelection');
const fetch = (...args) => import('node-fetch').then(({ default: f }) => f(...args));

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

function normalizePhone(value) {
  if (!value) return null;

  let phone = String(value).trim().replace(/\s+/g, '');
  if (!phone) return null;

  // Excel often rewrites mobile numbers into scientific notation like 9.87654E+09.
  if (/^\d+(\.\d+)?e\+\d+$/i.test(phone)) {
    const numeric = Number(phone);
    if (Number.isFinite(numeric)) {
      phone = String(Math.round(numeric));
    }
  }

  phone = phone.replace(/[^\d+]/g, '');

  if (phone.startsWith('091')) phone = '+91' + phone.slice(3);
  else if (phone.startsWith('0') && phone.length === 11) phone = '+91' + phone.slice(1);
  else if (/^[6-9]\d{9}$/.test(phone)) phone = '+91' + phone;
  else if (phone.startsWith('91') && phone.length === 12) phone = '+' + phone;

  return phone || null;
}

function normalizeEmail(value) {
  if (!value) return null;
  const email = String(value).trim().toLowerCase();
  if (!email || !email.includes('@')) return null;
  return email;
}

function normalizeSource(value) {
  if (!value) return 'csv';

  const raw = String(value).trim();
  const source = raw.toLowerCase();
  if (!source) return 'csv';

  if (source.startsWith('naukri')) return raw;
  if (source.startsWith('linkedin')) return raw;
  if (source.startsWith('refer')) return raw;
  if (source.startsWith('web')) return raw;
  if (source.startsWith('indeed')) return raw;
  if (source.startsWith('internshala')) return raw;
  if (source.startsWith('apna')) return raw;
  if (source.startsWith('job hai')) return raw;
  if (source.startsWith('walk')) return raw;
  if (source.startsWith('agency')) return raw;
  if (source.startsWith('poster')) return raw;
  if (source.startsWith('campus')) return raw;
  if (source.startsWith('sales')) return raw;
  if (source.startsWith('iim')) return raw;
  if (source.startsWith('samyak')) return raw;
  if (source === 'csv') return 'csv';
  if (source === 'manual') return 'manual';
  if (source === 'other') return 'other';

  return raw;
}

function normalizeHeader(value) {
  return String(value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function rowValue(row, aliases) {
  const lookup = new Map(Object.entries(row).map(([key, value]) => [normalizeHeader(key), value]));
  for (const alias of aliases) {
    const value = lookup.get(normalizeHeader(alias));
    if (value !== undefined && value !== null && String(value).trim() !== '') return value;
  }
  return null;
}

function isPresent(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  return true;
}

function cleanString(value) {
  if (value === null || value === undefined) return null;
  const cleaned = String(value).trim();
  return cleaned || null;
}

function parseJsonObject(value) {
  if (!value) return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function sanitizeCsvDefaults(value) {
  return Object.fromEntries(
    Object.entries(parseJsonObject(value))
      .map(([key, rawValue]) => [String(key || '').trim(), cleanString(rawValue)])
      .filter(([key, rawValue]) => key && rawValue !== null)
  );
}

function buildUploadContextFromCsvRow(row, mandatoryFields, csvDefaults = {}) {
  const uploadContext = {};
  for (const field of resolveRequiredFields(mandatoryFields)) {
    if (field.source !== 'upload') continue;

    const aliases = Array.from(new Set([
      ...(field.uploadHeaders || []),
      ...(field.aliases || []),
      field.key,
      field.label,
    ].filter(Boolean)));
    const value = rowValue(row, aliases);
    if (value !== null && value !== undefined && String(value).trim() !== '') {
      uploadContext[field.key] = typeof value === 'string' ? value.trim() : value;
    } else if (isPresent(csvDefaults[field.key])) {
      uploadContext[field.key] = csvDefaults[field.key];
    }
  }
  return uploadContext;
}

function getMissingUploadFields(uploadContext, mandatoryFields) {
  return resolveRequiredFields(mandatoryFields)
    .filter((field) => field.source === 'upload')
    .filter((field) => !isPresent(uploadContext[field.key]))
    .map(({ key, label, source, uploadHeaders, custom }) => ({ key, label, source, uploadHeaders, custom: !!custom }));
}

function buildCandidateFromCsvRow(row, existingCandidate) {
  const fullName = rowValue(row, ['full_name', 'full name', 'candidate_name', 'candidate name', 'name']);
  const email = normalizeEmail(rowValue(row, ['email', 'candidate_email', 'candidate email']));
  const phone = normalizePhone(rowValue(row, ['phone', 'mobile', 'mobile_number', 'mobile number', 'number']));
  const resumeUrl = rowValue(row, ['resume_url', 'resume url', 'cv_url', 'cv url', 'resume', 'cv']);
  const source = normalizeSource(rowValue(row, ['source', 'channel']));
  const location = rowValue(row, ['location', 'candidate_location', 'candidate location', 'city', 'current_city', 'current city']);
  const noticePeriod = rowValue(row, ['notice_period', 'notice period', 'notice']);

  return {
    id: existingCandidate?.id || null,
    full_name: fullName || existingCandidate?.full_name || '',
    email: email || existingCandidate?.email || null,
    phone: phone || existingCandidate?.phone || null,
    resume_url: resumeUrl || existingCandidate?.resume_url || null,
    source: source || existingCandidate?.source || 'csv',
    location: location || existingCandidate?.location || null,
    notice_period: noticePeriod || existingCandidate?.notice_period || null,
  };
}

function applyCandidateCsvDefaults(candidate, csvDefaults = {}) {
  return {
    ...candidate,
    location: candidate.location || cleanString(csvDefaults.candidate_location) || cleanString(csvDefaults.location),
    notice_period: candidate.notice_period || cleanString(csvDefaults.candidate_notice_period) || cleanString(csvDefaults.notice_period),
  };
}

function buildMissingContextMessage(missingFields) {
  return `Missing mandatory call context: ${missingFields.map((field) => field.label).join(', ')}`;
}

function isMissingMandatoryContextColumn(error) {
  return String(error?.message || '').includes('mandatory_context_fields');
}

function isMissingUploadContextColumn(error) {
  return String(error?.message || '').includes('upload_context');
}

function isMissingJobContextColumn(error) {
  const message = String(error?.message || '');
  return message.includes('context_fields') || message.includes('default_bot_config_id');
}

function sanitizeCandidateUpdates(body = {}) {
  const updates = {};

  if ('full_name' in body) updates.full_name = String(body.full_name || '').trim();
  if ('email' in body) updates.email = normalizeEmail(body.email);
  if ('phone' in body) updates.phone = normalizePhone(body.phone);
  if ('location' in body) updates.location = body.location ? String(body.location).trim() : null;
  if ('source' in body) updates.source = normalizeSource(body.source);
  if ('resume_url' in body) updates.resume_url = body.resume_url ? String(body.resume_url).trim() : null;
  if ('resume_file_name' in body) updates.resume_file_name = body.resume_file_name ? String(body.resume_file_name).trim() : null;
  if ('notice_period' in body) updates.notice_period = body.notice_period || null;
  if ('do_not_call' in body) updates.do_not_call = !!body.do_not_call;

  return updates;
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

function isLegacySourceConstraint(error) {
  return error?.code === '23514' && String(error?.message || '').includes('candidates_source_check');
}

async function insertCandidateWithFallback(payload, fallbackSource) {
  let result = await supabase
    .from('candidates')
    .insert(payload)
    .select('id')
    .single();

  if (!result.error || !isLegacySourceConstraint(result.error) || payload.source === fallbackSource) {
    return result;
  }

  result = await supabase
    .from('candidates')
    .insert({ ...payload, source: fallbackSource })
    .select('id')
    .single();

  return result;
}

// GET /candidates
router.get('/', async (req, res) => {
  const { search, source, page = 1, limit = 20 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);

  let query = supabase
    .from('candidates')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(offset, offset + parseInt(limit) - 1);

  if (source) query = query.eq('source', source);
  if (search) query = query.or(`full_name.ilike.%${search}%,email.ilike.%${search}%,phone.ilike.%${search}%`);

  const { data, error, count } = await query;
  if (error) return res.status(500).json({ error: error.message || 'Failed to fetch candidates' });

  res.json({ data, total: count, page: parseInt(page), limit: parseInt(limit) });
});

// POST /candidates
router.post('/', async (req, res) => {
  const { full_name, email, phone, source, resume_url, location, notice_period } = req.body;
  const normalizedSource = normalizeSource(source);

  if (!full_name || !source || (!email && !phone)) {
    return res.status(400).json({ error: 'full_name, source, and either email or phone are required' });
  }

  const { data, error } = await supabase
    .from('candidates')
    .insert({
      full_name,
      email: email || null,
      phone: normalizePhone(phone),
      source: normalizedSource,
      resume_url,
      location: location ? String(location).trim() : null,
      notice_period: notice_period || null,
    })
    .select()
    .single();

  if (isLegacySourceConstraint(error)) {
    const fallback = await supabase
      .from('candidates')
      .insert({
        full_name,
        email: email || null,
        phone: normalizePhone(phone),
        source: 'manual',
        resume_url,
        location: location ? String(location).trim() : null,
        notice_period: notice_period || null,
      })
      .select()
      .single();

    if (!fallback.error) {
      await logAuditEvent({
        entityType: 'candidate',
        entityId: fallback.data.id,
        actionType: 'candidate_created',
        summary: 'Candidate created',
        metadata: {
          source: fallback.data.source || 'manual',
          via: 'manual',
        },
        actorId: req.user?.id || null,
      });
      return res.status(201).json(fallback.data);
    }
  }

  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'Email already exists' });
    return res.status(500).json({ error: 'Failed to create candidate' });
  }

  await logAuditEvent({
    entityType: 'candidate',
    entityId: data.id,
    actionType: 'candidate_created',
    summary: 'Candidate created',
    metadata: {
      source: data.source || normalizedSource,
      via: 'manual',
    },
    actorId: req.user?.id || null,
  });

  res.status(201).json(data);
});

// POST /candidates/bulk — CSV upload
router.post('/bulk', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'CSV file required' });
  const { job_opening_id } = req.body;
  if (!job_opening_id) return res.status(400).json({ error: 'job_opening_id is required' });
  const csvDefaults = sanitizeCsvDefaults(req.body.csv_defaults || req.body.upload_context_defaults);

  let rows;
  try {
    rows = parse(req.file.buffer, { columns: true, skip_empty_lines: true, trim: true });
  } catch {
    return res.status(400).json({ error: 'Invalid CSV' });
  }

  let jobResult = await supabase
    .from('job_openings')
    .select('id, title, department, profile_code, location, context_fields, default_bot_config_id')
    .eq('id', job_opening_id)
    .maybeSingle();

  if (isMissingJobContextColumn(jobResult.error)) {
    jobResult = await supabase
      .from('job_openings')
      .select('id, title, department, profile_code, location')
      .eq('id', job_opening_id)
      .maybeSingle();
  }

  const { data: jobOpening, error: jobError } = jobResult;
  if (jobError) return res.status(500).json({ error: 'Failed to load job opening' });
  if (!jobOpening) return res.status(404).json({ error: 'Job opening not found' });

  const { data: botConfigs, error: botError } = await supabase
    .from('bot_configurations')
    .select('id, agent_name, agent_id, job_opening_id, is_default, mandatory_context_fields');
  if (botError && !isMissingMandatoryContextColumn(botError)) {
    return res.status(500).json({ error: 'Failed to load bot context requirements' });
  }

  const mappedBots = getApplicableBotsForJob(botConfigs, jobOpening);
  if (mappedBots.length === 0) {
    return res.status(400).json({
      error: 'Add a default bot or map a bot to this job opening before uploading candidates.',
      needs_bot_mapping: true,
    });
  }

  const requiredFields = normalizeMandatoryContextFields(mappedBots
    .flatMap((bot) => Array.isArray(bot.mandatory_context_fields)
      ? bot.mandatory_context_fields
      : normalizeMandatoryContextFields(bot.mandatory_context_fields)));

  const jobLevelMissing = getMissingMandatoryContextFields({
    application: { job_opening_id, job_openings: jobOpening, candidates: {} },
    mandatoryFields: requiredFields,
  }).filter((field) => field.source === 'job');

  if (jobLevelMissing.length > 0) {
    return res.status(400).json({
      error: buildMissingContextMessage(jobLevelMissing),
      missing_fields: jobLevelMissing,
    });
  }

  let created = 0;
  let skipped = 0;
  let applicationsCreated = 0;
  const errors = [];

  for (const [i, row] of rows.entries()) {
    let candidate = null;
    const rowCandidate = applyCandidateCsvDefaults(buildCandidateFromCsvRow(row), csvDefaults);
    const cleanEmail = rowCandidate.email;
    const cleanPhone = rowCandidate.phone;
    const cleanSource = rowCandidate.source;

    if (!rowCandidate.full_name || (!cleanEmail && !cleanPhone)) {
      errors.push({ row: i + 2, reason: 'Missing full_name and both email/phone are empty' });
      continue;
    }

    if (cleanEmail) {
      const { data } = await supabase
        .from('candidates')
        .select('*')
        .eq('email', cleanEmail)
        .maybeSingle();
      if (data) candidate = data;
    }

    if (!candidate && cleanPhone) {
      const { data } = await supabase
        .from('candidates')
        .select('*')
        .eq('phone', cleanPhone)
        .maybeSingle();
      if (data) candidate = data;
    }

    const candidateForValidation = applyCandidateCsvDefaults(buildCandidateFromCsvRow(row, candidate), csvDefaults);
    const uploadContext = buildUploadContextFromCsvRow(row, requiredFields, csvDefaults);
    const missingFields = getMissingMandatoryContextFields({
      application: {
        id: 'pending',
        job_opening_id,
        candidates: candidateForValidation,
        job_openings: jobOpening,
        upload_context: uploadContext,
      },
      mandatoryFields: requiredFields,
    }).filter((field) => !['job', 'upload'].includes(field.source));
    const missingUploadFields = getMissingUploadFields(uploadContext, requiredFields);
    const missingRequiredFields = [...missingFields, ...missingUploadFields];

    if (missingRequiredFields.length > 0) {
      errors.push({ row: i + 2, reason: buildMissingContextMessage(missingRequiredFields), missing_fields: missingRequiredFields });
      continue;
    }

    if (!candidate) {
      const { data, error } = await insertCandidateWithFallback({
          full_name: rowCandidate.full_name,
          email: cleanEmail,
          phone: cleanPhone,
          resume_url: rowCandidate.resume_url || null,
          source: cleanSource,
          location: rowCandidate.location || null,
          notice_period: rowCandidate.notice_period || null,
        }, 'csv');

      if (error) {
        errors.push({ row: i + 2, reason: error.message });
        continue;
      }

      candidate = data;
      created++;

      await logAuditEvent({
        entityType: 'candidate',
        entityId: candidate.id,
        actionType: 'candidate_uploaded',
        summary: 'Candidate uploaded from CSV',
        metadata: {
          filename: req.file.originalname || 'uploaded.csv',
          job_opening_id: job_opening_id,
          source: cleanSource,
        },
        actorId: req.user?.id || null,
      });
    } else {
      const candidateUpdates = {};
      for (const field of ['location', 'notice_period', 'resume_url']) {
        if (!candidate[field] && rowCandidate[field]) candidateUpdates[field] = rowCandidate[field];
      }
      if (Object.keys(candidateUpdates).length > 0) {
        const { data: updatedCandidate, error: updateError } = await supabase
          .from('candidates')
          .update(candidateUpdates)
          .eq('id', candidate.id)
          .select('*')
          .single();
        if (updateError) {
          errors.push({ row: i + 2, reason: updateError.message });
          continue;
        }
        candidate = updatedCandidate;
      }
      skipped++;
    }

    const applicationPayload = {
      candidate_id: candidate.id,
      job_opening_id,
    };
    if (Object.keys(uploadContext).length > 0) applicationPayload.upload_context = uploadContext;

    const { data: application, error: appError } = await supabase
      .from('applications')
      .insert(applicationPayload)
      .select('id')
      .single();

    if (appError) {
      if (isMissingUploadContextColumn(appError)) {
        errors.push({ row: i + 2, reason: 'Database migration 023_bot_mandatory_context_fields.sql must be applied before storing upload context' });
        continue;
      }
      if (appError.code === '23505') {
        if (Object.keys(uploadContext).length === 0) {
          skipped++;
          continue;
        }

        const { data: existingApplication, error: existingError } = await supabase
          .from('applications')
          .select('id, upload_context')
          .eq('candidate_id', candidate.id)
          .eq('job_opening_id', job_opening_id)
          .maybeSingle();

        if (isMissingUploadContextColumn(existingError)) {
          errors.push({ row: i + 2, reason: 'Database migration 023_bot_mandatory_context_fields.sql must be applied before storing upload context' });
          continue;
        }
        if (existingError || !existingApplication) {
          errors.push({ row: i + 2, reason: existingError?.message || 'Application already exists but could not be loaded' });
          continue;
        }

        const mergedUploadContext = {
          ...(existingApplication.upload_context || {}),
          ...uploadContext,
        };
        const { error: updateContextError } = await supabase
          .from('applications')
          .update({ upload_context: mergedUploadContext })
          .eq('id', existingApplication.id);

        if (isMissingUploadContextColumn(updateContextError)) {
          errors.push({ row: i + 2, reason: 'Database migration 023_bot_mandatory_context_fields.sql must be applied before storing upload context' });
          continue;
        }
        if (updateContextError) {
          errors.push({ row: i + 2, reason: updateContextError.message });
          continue;
        }
        skipped++;
      } else {
        errors.push({ row: i + 2, reason: appError.message });
      }
      continue;
    }

    await supabase.from('stage_history').insert({
      application_id: application.id,
      from_stage: null,
      to_stage: 'resume_screening',
      changed_by: req.user?.id || null,
    });
    await logAuditEvent({
      entityType: 'application',
      entityId: application.id,
      actionType: 'application_created',
      summary: 'Application created from CSV upload',
      metadata: {
        candidate_id: candidate.id,
        job_opening_id,
        filename: req.file.originalname || 'uploaded.csv',
      },
      actorId: req.user?.id || null,
    });
    applicationsCreated++;

    // Fire-and-forget WhatsApp notification for each successfully uploaded candidate
    const phone = (cleanPhone || '').replace(/^\+91/, '').replace(/^91/, '');
    console.log(`[whatsapp] Attempting notify — raw=${cleanPhone} stripped=${phone}`);
    if (phone) {
      fetch('https://luapress.onrender.com/hr/send', {
        method: 'POST',
        headers: {
          'Authorization': 'Basic b3BzdHJhY2s6b3BzQDcwNDg=',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ phone }),
      })
        .then((res) => res.json())
        .then((json) => console.log(`[whatsapp] Sent to ${phone}:`, JSON.stringify(json)))
        .catch((err) => console.warn(`[whatsapp] Failed to notify ${phone}: ${err.message}`));
    } else {
      console.warn(`[whatsapp] Skipped — no phone for candidate ${candidate.id}`);
    }
  }

  res.json({ created, skipped, applications_created: applicationsCreated, errors });
});

// GET /candidates/:id
router.get('/:id', async (req, res) => {
  const { data: candidate, error } = await supabase
    .from('candidates')
    .select('*, applications(*, job_openings(title, department))')
    .eq('id', req.params.id)
    .single();

  if (error || !candidate) return res.status(404).json({ error: 'Candidate not found' });
  candidate.audit_logs = await listAuditLogsForEntity('candidate', candidate.id);
  res.json(candidate);
});

// PATCH /candidates/:id
router.patch('/:id', requireRole('admin', 'recruiter_lead', 'recruiter'), async (req, res) => {
  const { data: current, error: currentError } = await supabase
    .from('candidates')
    .select('*')
    .eq('id', req.params.id)
    .maybeSingle();

  if (currentError) return res.status(500).json({ error: 'Failed to load candidate' });
  if (!current) return res.status(404).json({ error: 'Candidate not found' });

  const updates = sanitizeCandidateUpdates(req.body);

  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: 'No allowed fields provided' });
  }

  if ('full_name' in updates && !updates.full_name) {
    return res.status(400).json({ error: 'full_name is required' });
  }
  if ('email' in updates && !updates.email && !('phone' in updates ? updates.phone : current.phone)) {
    return res.status(400).json({ error: 'Either email or phone is required' });
  }
  if ('phone' in updates && !updates.phone && !('email' in updates ? updates.email : current.email)) {
    return res.status(400).json({ error: 'Either email or phone is required' });
  }

  const { data, error } = await supabase
    .from('candidates')
    .update(updates)
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'Email already exists' });
    return res.status(500).json({ error: 'Failed to update candidate' });
  }

  const changes = buildChangedFieldMap(current, data, [
    'full_name',
    'email',
    'phone',
    'location',
    'source',
    'resume_url',
    'resume_file_name',
    'notice_period',
    'do_not_call',
  ]);

  if (Object.keys(changes).length > 0) {
    await logAuditEvent({
      entityType: 'candidate',
      entityId: data.id,
      actionType: 'candidate_updated',
      summary: `Candidate details updated (${Object.keys(changes).length} field${Object.keys(changes).length === 1 ? '' : 's'})`,
      metadata: { changes },
      actorId: req.user.id,
    });
  }

  res.json(data);
});

// DELETE /candidates/:id
router.delete('/:id', requireRole('admin', 'recruiter_lead'), async (req, res) => {
  const { data: existing, error: fetchError } = await supabase
    .from('candidates')
    .select('id')
    .eq('id', req.params.id)
    .maybeSingle();

  if (fetchError) return res.status(500).json({ error: 'Failed to load candidate' });
  if (!existing) return res.status(404).json({ error: 'Candidate not found' });

  const { error } = await supabase
    .from('candidates')
    .delete()
    .eq('id', req.params.id);

  if (error) {
    console.error('[delete candidate] Supabase error:', error.message, error.details, error.hint);
    return res.status(500).json({ error: error.message || 'Failed to delete candidate' });
  }
  res.sendStatus(204);
});

module.exports = router;
