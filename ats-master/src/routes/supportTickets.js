'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');
const { requireRole } = require('../middleware/requireRole');

const router = Router();

// GET /support-tickets
router.get('/', async (req, res) => {
  const { status, assigned_to, category } = req.query;
  let query = supabase
    .from('support_tickets')
    .select(`
      *,
      creator:created_by(id, name, email, role),
      assignee:assigned_to(id, name, email, role)
    `)
    .order('created_at', { ascending: false });

  if (status)      query = query.eq('status', status);
  if (assigned_to) query = query.eq('assigned_to', assigned_to);
  if (category)    query = query.eq('category', category);

  // Recruiters and interviewers can only see their own tickets
  if (['recruiter', 'interviewer'].includes(req.user.role)) {
    query = query.eq('created_by', req.user.id);
  }

  const { data, error } = await query;
  if (error) return res.status(500).json({ error: 'Failed to fetch tickets' });
  res.json(data);
});

// POST /support-tickets — any authenticated user
router.post('/', async (req, res) => {
  const { title, description, priority = 'medium', category = 'general' } = req.body;
  if (!title) return res.status(400).json({ error: 'title is required' });

  const { data, error } = await supabase
    .from('support_tickets')
    .insert({
      title,
      description,
      priority,
      category,
      created_by: req.user.id,
      status: 'open',
    })
    .select(`*, creator:created_by(id, name, email)`)
    .single();

  if (error) return res.status(500).json({ error: 'Failed to create ticket' });
  res.status(201).json(data);
});

// PATCH /support-tickets/:id
router.patch('/:id', async (req, res) => {
  const { status, assigned_to, resolution, priority, title, description } = req.body;

  // Recruiters and interviewers can only update their own tickets (add info), not change status/assignment
  if (['recruiter', 'interviewer'].includes(req.user.role)) {
    const { data: ticket } = await supabase
      .from('support_tickets')
      .select('created_by')
      .eq('id', req.params.id)
      .single();
    if (!ticket || ticket.created_by !== req.user.id) {
      return res.status(403).json({ error: 'Forbidden' });
    }
  }

  const updates = {};
  if (title       !== undefined) updates.title       = title;
  if (description !== undefined) updates.description = description;
  if (priority    !== undefined) updates.priority    = priority;

  // Only admin, recruiter_lead, and ai_specialist can change status/assignment/resolution
  if (!['recruiter', 'interviewer'].includes(req.user.role)) {
    if (status      !== undefined) updates.status      = status;
    if (assigned_to !== undefined) updates.assigned_to = assigned_to;
    if (resolution  !== undefined) {
      updates.resolution = resolution;
      if (status === 'resolved' || status === 'closed') {
        updates.resolved_at = new Date().toISOString();
      }
    }
  }

  updates.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from('support_tickets')
    .update(updates)
    .eq('id', req.params.id)
    .select(`*, creator:created_by(id, name, email), assignee:assigned_to(id, name, email)`)
    .single();

  if (error) return res.status(500).json({ error: 'Failed to update ticket' });
  res.json(data);
});

// DELETE /support-tickets/:id — admin only
router.delete('/:id', requireRole('admin'), async (req, res) => {
  const { error } = await supabase.from('support_tickets').delete().eq('id', req.params.id);
  if (error) return res.status(500).json({ error: 'Failed to delete ticket' });
  res.status(204).send();
});

module.exports = router;
