'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');
const { requireRole } = require('../middleware/requireRole');
const {
  getContextFieldDefinitions,
  getContextMappingRows,
  getUploadTemplateHeaders,
  findContextFieldDefinition,
  normalizeKey,
  normalizeMandatoryContextFields,
} = require('../services/callContext');
const { getBolnaAgents, getSubverseAgents } = require('../services/callingService');
const {
  normalizeShortlistYesFields,
  normalizeShortlistYesThreshold,
} = require('../services/aiDecision');

const router = Router();

// Only admin and ai_specialist can manage bots
const adminOrAI = requireRole('admin', 'ai_specialist');

// GET /bots — list all saved bot presets
router.get('/context-fields', async (_req, res) => {
  res.json(getContextFieldDefinitions());
});

function isMissingMandatoryContextColumn(error) {
  return String(error?.message || '').includes('mandatory_context_fields');
}

function isMissingShortlistRulesColumn(error) {
  const message = String(error?.message || '');
  return message.includes('shortlist_yes_fields') || message.includes('shortlist_yes_threshold');
}

function isMissingJobContextColumn(error) {
  return String(error?.message || '').includes('context_fields');
}

function csvEscape(value) {
  const text = value === null || value === undefined ? '' : String(value);
  if (!/[",\r\n]/.test(text)) return text;
  return `"${text.replace(/"/g, '""')}"`;
}

function rowsToCsv(headers, rows = []) {
  return [
    headers.map(csvEscape).join(','),
    ...rows.map((row) => headers.map((header) => csvEscape(row[header])).join(',')),
  ].join('\n') + '\n';
}

function sendCsv(res, filename, csv) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
}

function collectStringValues(value, strings = []) {
  if (!value) return strings;
  if (typeof value === 'string') {
    strings.push(value);
    return strings;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectStringValues(item, strings));
    return strings;
  }
  if (typeof value === 'object') {
    Object.values(value).forEach((item) => collectStringValues(item, strings));
  }
  return strings;
}

function extractPromptVariables(value) {
  const variables = new Set();
  const strings = collectStringValues(value);
  const patterns = [
    /\{\{\s*([a-zA-Z][\w.-]*)\s*\}\}/g,
    /\$\{\s*([a-zA-Z][\w.-]*)\s*\}/g,
  ];

  for (const text of strings) {
    for (const pattern of patterns) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(text))) {
        const key = normalizeKey(match[1]);
        if (key) variables.add(key);
      }
    }
  }

  return Array.from(variables);
}

function subverseVariables(agent) {
  return (agent?.config?.dynamicVariablesConfig || [])
    .map((item) => ({
      key: item?.name,
      label: item?.description || item?.name,
    }))
    .filter((item) => item.key);
}

function bolnaVariables(agent) {
  return extractPromptVariables({
    agent_prompts: agent?.agent_prompts,
    tasks: agent?.tasks,
  }).map((key) => ({ key, label: key.replace(/[_-]+/g, ' ') }));
}

function variablesToMandatoryFields(variables) {
  return normalizeMandatoryContextFields(
    variables.map((item) => {
      const variableKey = normalizeKey(item.key);
      const known = findContextFieldDefinition(variableKey);
      return {
        key: variableKey,
        label: item.label || item.key,
        source: known?.source || 'upload',
        mappedKey: known?.key || null,
        uploadHeaders: [variableKey],
      };
    })
  );
}

function mergeSyncedFields(existingFields = [], incomingFields = []) {
  const existingByKey = new Map(
    normalizeMandatoryContextFields(existingFields).map((field) => [
      typeof field === 'string' ? normalizeKey(field) : normalizeKey(field.key),
      field,
    ])
  );

  return normalizeMandatoryContextFields(incomingFields).map((incoming) => {
    const incomingKey = typeof incoming === 'string' ? normalizeKey(incoming) : normalizeKey(incoming.key);
    const existing = existingByKey.get(incomingKey);
    if (!existing || typeof existing === 'string') return incoming;
    return {
      ...incoming,
      source: existing.source || incoming.source,
      mappedKey: existing.mappedKey || incoming.mappedKey,
      manualValue: existing.manualValue ?? incoming.manualValue,
    };
  });
}

function normalizeShortlistRulePayload(input = {}) {
  const shortlist_yes_fields = normalizeShortlistYesFields(input.shortlist_yes_fields);
  const shortlist_yes_threshold = normalizeShortlistYesThreshold(input.shortlist_yes_threshold);

  return {
    shortlist_yes_fields,
    shortlist_yes_threshold: shortlist_yes_fields.length
      ? Math.min(shortlist_yes_threshold, shortlist_yes_fields.length)
      : 0,
  };
}

function applyBotConfigColumnFallback(payload, error, res) {
  const fallbackPayload = { ...payload };
  let shouldRetry = false;

  if (isMissingMandatoryContextColumn(error)) {
    if ((payload.mandatory_context_fields || []).length) {
      res.status(500).json({ error: 'Database migration 023_bot_mandatory_context_fields.sql must be applied before saving mandatory context fields' });
      return false;
    }
    delete fallbackPayload.mandatory_context_fields;
    shouldRetry = true;
  }

  if (isMissingShortlistRulesColumn(error)) {
    if ((payload.shortlist_yes_fields || []).length || payload.shortlist_yes_threshold > 0) {
      res.status(500).json({ error: 'Database migration 028_bot_shortlist_rules.sql must be applied before saving shortlist rules' });
      return false;
    }
    delete fallbackPayload.shortlist_yes_fields;
    delete fallbackPayload.shortlist_yes_threshold;
    shouldRetry = true;
  }

  return shouldRetry ? fallbackPayload : null;
}

async function upsertBotConfiguration(match, payload) {
  let query = supabase
    .from('bot_configurations')
    .select('id, mandatory_context_fields')
    .eq('vendor', payload.vendor);

  if (match.agent_id) query = query.eq('agent_id', match.agent_id);
  else query = query.eq('blueprint_id', match.blueprint_id);

  const { data: existing, error: existingError } = await query.maybeSingle();
  if (existingError && !isMissingMandatoryContextColumn(existingError)) throw existingError;

  if (existing) {
    const updatePayload = {
      vendor: payload.vendor,
      blueprint_id: payload.blueprint_id,
      agent_name: payload.agent_name,
      agent_id: payload.agent_id,
      mandatory_context_fields: mergeSyncedFields(existing.mandatory_context_fields, payload.mandatory_context_fields),
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await supabase
      .from('bot_configurations')
      .update(updatePayload)
      .eq('id', existing.id)
      .select()
      .single();
    if (error) throw error;
    return { action: 'updated', bot: data };
  }

  const { data, error } = await supabase
    .from('bot_configurations')
    .insert(payload)
    .select()
    .single();
  if (error) throw error;
  return { action: 'created', bot: data };
}

async function fetchBotConfiguration(id) {
  const { data, error } = await supabase
    .from('bot_configurations')
    .select('id, agent_name, agent_id, job_opening_id, mandatory_context_fields')
    .eq('id', id)
    .maybeSingle();

  return { data, error };
}

async function fetchJobOpening(id) {
  if (!id) return { data: null, error: null };

  let result = await supabase
    .from('job_openings')
    .select('id, title, department, profile_code, location, context_fields')
    .eq('id', id)
    .maybeSingle();

  if (isMissingJobContextColumn(result.error)) {
    result = await supabase
      .from('job_openings')
      .select('id, title, department, profile_code, location')
      .eq('id', id)
      .maybeSingle();
  }

  return result;
}

router.get('/', async (req, res) => {
  const { data, error } = await supabase
    .from('bot_configurations')
    .select('*, job_openings!job_opening_id(id, title)')
    .order('is_default', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) return res.status(500).json({ error: 'Failed to fetch bot configurations' });
  res.json(data);
});

// POST /bots/sync-vendors — import Subverse blueprints and Bolna agents as bot presets.
router.post('/sync-vendors', adminOrAI, async (_req, res) => {
  const results = {
    subverse: { created: 0, updated: 0, skipped: 0, errors: [] },
    bolna: { created: 0, updated: 0, skipped: 0, errors: [] },
  };

  try {
    const subverseResponse = await getSubverseAgents();
    const agents = subverseResponse?.data?.agents || [];
    const workflowByAgent = new Map((subverseResponse?.data?.workflowList || []).map((workflow) => [workflow.agentId, workflow.workflowId]));

    for (const agent of agents) {
      const agentId = agent.agentId;
      if (!agentId) {
        results.subverse.skipped += 1;
        continue;
      }
      const mandatory_context_fields = variablesToMandatoryFields(subverseVariables(agent));
      const workflowId = workflowByAgent.get(agentId) || agentId;
      const synced = await upsertBotConfiguration(
        { blueprint_id: workflowId },
        {
          vendor: 'subverse',
          blueprint_id: workflowId,
          agent_name: agentId,
          agent_id: null,
          greeting_prefix: agent.config?.agentInstructions?.initialMessage?.messageContent || 'Hi {{name}}, this is a call from our recruitment team.',
          use_case: 'recruitment_screening',
          no_of_retries: 1,
          retry_delay_hrs: 0.5,
          start_hour: '09:00',
          end_hour: '20:00',
          timezone: 'Asia/Kolkata',
          call_priority: 3,
          is_default: false,
          mandatory_context_fields,
        }
      );
      results.subverse[synced.action] += 1;
    }
  } catch (error) {
    results.subverse.errors.push(error.message);
  }

  try {
    const bolnaAgents = await getBolnaAgents();
    for (const agent of Array.isArray(bolnaAgents) ? bolnaAgents : []) {
      if (!agent.id) {
        results.bolna.skipped += 1;
        continue;
      }
      const mandatory_context_fields = variablesToMandatoryFields(bolnaVariables(agent));
      const synced = await upsertBotConfiguration(
        { agent_id: agent.id },
        {
          vendor: 'bolna',
          blueprint_id: '',
          agent_name: agent.agent_name || agent.id,
          agent_id: agent.id,
          job_opening_id: null,
          greeting_prefix: 'Hi {{name}}, this is a call from our recruitment team.',
          use_case: 'recruitment_screening',
          no_of_retries: 1,
          retry_delay_hrs: 0.5,
          start_hour: '09:00',
          end_hour: '20:00',
          timezone: 'Asia/Kolkata',
          call_priority: 3,
          is_default: false,
          mandatory_context_fields,
        }
      );
      results.bolna[synced.action] += 1;
    }
  } catch (error) {
    results.bolna.errors.push(error.message);
  }

  res.json(results);
});

// GET /bots/:id/application-upload-template.csv — live CSV headers for this bot
router.get('/:id/application-upload-template.csv', async (req, res) => {
  const { data: bot, error } = await fetchBotConfiguration(req.params.id);
  if (error) return res.status(500).json({ error: 'Failed to load bot configuration' });
  if (!bot) return res.status(404).json({ error: 'Bot configuration not found' });

  const headers = getUploadTemplateHeaders(bot.mandatory_context_fields);
  sendCsv(res, 'application_upload_template.csv', rowsToCsv(headers));
});

// GET /bots/:id/context-mapping.csv — explains where each required bot field comes from
router.get('/:id/context-mapping.csv', async (req, res) => {
  const { data: bot, error } = await fetchBotConfiguration(req.params.id);
  if (error) return res.status(500).json({ error: 'Failed to load bot configuration' });
  if (!bot) return res.status(404).json({ error: 'Bot configuration not found' });

  const jobOpeningId = req.query.job_opening_id || bot.job_opening_id;
  const { data: job, error: jobError } = await fetchJobOpening(jobOpeningId);
  if (jobError) return res.status(500).json({ error: 'Failed to load job opening' });

  const headers = [
    'bot_required_field',
    'label',
    'source_of_truth',
    'where_to_fill',
    'accepted_upload_headers',
    'current_job_value',
    'enforced_during_application_upload',
  ];
  const rows = getContextMappingRows(bot.mandatory_context_fields, job || {});
  sendCsv(res, 'bot_context_mapping.csv', rowsToCsv(headers, rows));
});

// POST /bots — create a bot configuration
router.post('/', adminOrAI, async (req, res) => {
  const {
    blueprint_id, agent_name, agent_id, vendor,
    job_opening_id, greeting_prefix, use_case, no_of_retries,
    retry_delay_hrs, start_hour, end_hour,
    timezone, call_priority, is_default, mandatory_context_fields,
    shortlist_yes_fields, shortlist_yes_threshold,
  } = req.body;
  const shortlistRule = normalizeShortlistRulePayload({ shortlist_yes_fields, shortlist_yes_threshold });

  const resolvedVendor = vendor || 'subverse';
  if (!['subverse', 'bolna'].includes(resolvedVendor)) {
    return res.status(400).json({ error: 'vendor must be subverse or bolna' });
  }
  if (resolvedVendor === 'subverse' && !agent_name) {
    return res.status(400).json({ error: 'agent_name is required for Subverse' });
  }
  if (resolvedVendor === 'bolna' && !agent_id) {
    return res.status(400).json({ error: 'agent_id is required for Bolna' });
  }
  // blueprint_id kept for backwards-compat but no longer required
  if (!blueprint_id && resolvedVendor === 'subverse') {
    return res.status(400).json({ error: 'blueprint_id is required for Subverse' });
  }

  // If setting as default, clear existing default first
  if (is_default) {
    await supabase
      .from('bot_configurations')
      .update({ is_default: false })
      .eq('is_default', true);
  }

  const payload = {
    vendor:          resolvedVendor,
    blueprint_id:    blueprint_id || '',
    agent_name:      agent_name || '',
    agent_id:        agent_id || null,
    job_opening_id: job_opening_id || null,
    greeting_prefix: greeting_prefix || 'Hi {{name}}, this is a call from our recruitment team.',
    use_case: use_case || 'recruitment_screening',
    no_of_retries: no_of_retries ?? 1,
    retry_delay_hrs: retry_delay_hrs ?? 0.5,
    start_hour: start_hour || '09:00',
    end_hour: end_hour || '20:00',
    timezone: timezone || 'Asia/Kolkata',
    call_priority: call_priority ?? 3,
    is_default: is_default || false,
    mandatory_context_fields: normalizeMandatoryContextFields(mandatory_context_fields),
    ...shortlistRule,
  };

  let result = await supabase
    .from('bot_configurations')
    .insert(payload)
    .select()
    .single();

  const fallbackPayload = applyBotConfigColumnFallback(payload, result.error, res);
  if (fallbackPayload === false) return;
  if (fallbackPayload) {
    result = await supabase
      .from('bot_configurations')
      .insert(fallbackPayload)
      .select()
      .single();
  }

  const { data, error } = result;
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

// PATCH /bots/:id — update a bot configuration
router.patch('/:id', adminOrAI, async (req, res) => {
  const allowed = [
    'vendor', 'blueprint_id', 'agent_name', 'agent_id', 'job_opening_id',
    'greeting_prefix', 'use_case', 'no_of_retries',
    'retry_delay_hrs', 'start_hour', 'end_hour',
    'timezone', 'call_priority', 'is_default', 'mandatory_context_fields',
    'shortlist_yes_fields', 'shortlist_yes_threshold',
  ];
  const updates = {};
  for (const key of allowed) {
    if (key in req.body) updates[key] = req.body[key];
  }

  if ('mandatory_context_fields' in updates) {
    updates.mandatory_context_fields = normalizeMandatoryContextFields(updates.mandatory_context_fields);
  }
  if ('shortlist_yes_fields' in updates || 'shortlist_yes_threshold' in updates) {
    const shortlistRule = normalizeShortlistRulePayload({
      shortlist_yes_fields: updates.shortlist_yes_fields || [],
      shortlist_yes_threshold: updates.shortlist_yes_threshold || 0,
    });
    updates.shortlist_yes_fields = shortlistRule.shortlist_yes_fields;
    updates.shortlist_yes_threshold = shortlistRule.shortlist_yes_threshold;
  }

  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: 'No valid fields provided' });
  }

  // If setting as default, clear existing default first
  if (updates.is_default) {
    await supabase
      .from('bot_configurations')
      .update({ is_default: false })
      .eq('is_default', true)
      .neq('id', req.params.id);
  }

  updates.updated_at = new Date().toISOString();

  let result = await supabase
    .from('bot_configurations')
    .update(updates)
    .eq('id', req.params.id)
    .select()
    .single();

  const fallbackUpdates = applyBotConfigColumnFallback(updates, result.error, res);
  if (fallbackUpdates === false) return;
  if (fallbackUpdates) {
    result = await supabase
      .from('bot_configurations')
      .update(fallbackUpdates)
      .eq('id', req.params.id)
      .select()
      .single();
  }

  const { data, error } = result;
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// DELETE /bots/:id
router.delete('/:id', adminOrAI, async (req, res) => {
  const { error } = await supabase
    .from('bot_configurations')
    .delete()
    .eq('id', req.params.id);

  if (error) return res.status(500).json({ error: error.message });
  res.status(204).end();
});

module.exports = router;
