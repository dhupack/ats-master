'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');

const router = Router();

// POST /applications/:id/follow-ups
router.post('/:id/follow-ups', async (req, res) => {
  const { scheduled_at, follow_up_type, assigned_to, vendor, notes } = req.body;

  if (!scheduled_at || !follow_up_type) {
    return res.status(400).json({ error: 'scheduled_at and follow_up_type are required' });
  }

  const { data, error } = await supabase
    .from('follow_ups')
    .insert({
      application_id: req.params.id,
      scheduled_at,
      follow_up_type,
      assigned_to: assigned_to || null,
      vendor: vendor || null,
      notes: notes || null,
      created_by: req.user.id,
    })
    .select()
    .single();

  if (error) return res.status(500).json({ error: 'Failed to create follow-up' });
  res.status(201).json(data);
});

// GET /follow-ups
router.get('/', async (req, res) => {
  const { assigned_to, status, from, to } = req.query;

  let query = supabase
    .from('follow_ups')
    .select('*, applications(*, candidates(full_name, email))')
    .order('scheduled_at', { ascending: true });

  if (assigned_to) query = query.eq('assigned_to', assigned_to);
  if (status) query = query.eq('status', status);
  if (from) query = query.gte('scheduled_at', from);
  if (to) query = query.lte('scheduled_at', to);

  const { data, error } = await query;
  if (error) return res.status(500).json({ error: 'Failed to fetch follow-ups' });
  res.json(data);
});

// PATCH /follow-ups/:id
router.patch('/:id', async (req, res) => {
  const allowed = ['status', 'notes'];
  const updates = {};
  for (const key of allowed) {
    if (key in req.body) updates[key] = req.body[key];
  }

  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: 'No allowed fields provided' });
  }

  const { data, error } = await supabase
    .from('follow_ups')
    .update(updates)
    .eq('id', req.params.id)
    .select()
    .single();

  if (error) return res.status(500).json({ error: 'Failed to update follow-up' });
  res.json(data);
});

module.exports = router;
