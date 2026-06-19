'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');
const { requireRole } = require('../middleware/requireRole');

const router = Router();

const ALLOWED_KEYS = [
  'bolna_api_key', 'bolna_api_url',
  'subverse_api_key', 'subverse_api_url',
  'sendgrid_inbound_secret',
  'ai_call_retry_delay_minutes',
  'feedback_email_domain',
];

// GET /settings — admin, recruiter_lead, recruiter, and ai_specialist
router.get('/', requireRole('admin', 'recruiter_lead', 'recruiter', 'ai_specialist'), async (req, res) => {
  const { data, error } = await supabase
    .from('settings')
    .select('key, value, updated_at')
    .in('key', ALLOWED_KEYS);
  if (error) return res.status(500).json({ error: 'Failed to fetch settings' });
  const map = {};
  for (const row of data || []) map[row.key] = { value: row.value, updated_at: row.updated_at };
  res.json(map);
});

// PUT /settings — admin, recruiter_lead, and ai_specialist only
router.put('/', requireRole('admin', 'recruiter_lead', 'ai_specialist'), async (req, res) => {
  const updates = Object.entries(req.body).filter(([k]) => ALLOWED_KEYS.includes(k));
  if (!updates.length) return res.status(400).json({ error: 'No valid keys provided' });

  const rows = updates.map(([key, value]) => ({
    key, value: String(value), updated_at: new Date().toISOString(),
  }));

  const { error } = await supabase
    .from('settings')
    .upsert(rows, { onConflict: 'key' });

  if (error) return res.status(500).json({ error: 'Failed to save settings' });
  res.json({ saved: rows.map(r => r.key) });
});

module.exports = router;
