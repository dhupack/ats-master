'use strict';

const { Router } = require('express');
const bcrypt = require('bcryptjs');
const supabase = require('../config/supabase');
const { requireRole } = require('../middleware/requireRole');
const { defaultCanInterview } = require('../services/interviewAccess');

const router = Router();

const VALID_ROLES = ['admin', 'recruiter_lead', 'recruiter', 'interviewer', 'ai_specialist'];

function canManageRole(actorRole, targetRole) {
  if (actorRole === 'admin') return true;
  if (actorRole !== 'recruiter_lead') return false;
  return ['recruiter_lead', 'recruiter', 'interviewer'].includes(targetRole);
}

function parseBooleanQuery(value) {
  if (value === undefined) return undefined;
  if (typeof value === 'boolean') return value;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  return undefined;
}

function resolveCanInterview({ role, requested }) {
  const parsed = parseBooleanQuery(requested);
  if (parsed !== undefined) return parsed || role === 'interviewer';
  return defaultCanInterview(role);
}

function isMissingSchemaError(error) {
  return ['42P01', '42703', 'PGRST204', 'PGRST205'].includes(error?.code);
}

async function clearUserReference(table, column, userId) {
  const { error } = await supabase
    .from(table)
    .update({ [column]: null })
    .eq(column, userId);

  if (error && !isMissingSchemaError(error)) {
    throw error;
  }
}

async function deleteUserDependents(userId) {
  const nullableReferences = [
    ['users', 'approved_by'],
    ['candidates', 'resume_uploaded_by'],
    ['job_openings', 'created_by'],
    ['applications', 'assigned_to'],
    ['stage_history', 'changed_by'],
    ['call_logs', 'called_by'],
    ['follow_ups', 'assigned_to'],
    ['follow_ups', 'created_by'],
    ['support_tickets', 'created_by'],
    ['support_tickets', 'assigned_to'],
    ['exports', 'requested_by'],
    ['audit_logs', 'created_by'],
    ['interviews', 'recruiter_user_id'],
    ['interviews', 'interviewer_user_id'],
    ['interviews', 'created_by'],
    ['application_emails', 'owner_user_id'],
    ['notification_events', 'sender_user_id'],
  ];

  for (const [table, column] of nullableReferences) {
    await clearUserReference(table, column, userId);
  }

  const { error } = await supabase
    .from('google_connections')
    .delete()
    .eq('user_id', userId);

  if (error && !isMissingSchemaError(error)) {
    throw error;
  }
}

// GET /users — admin/recruiter_lead full access, recruiters can list active interviewers
// ?status=pending|active|suspended  ?role=...
router.get('/', async (req, res) => {
  if (!['admin', 'recruiter_lead', 'recruiter', 'ai_specialist'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const { role, status, can_interview } = req.query;
  const interviewFilter = parseBooleanQuery(can_interview);
  if (req.user.role === 'recruiter' && (status !== 'active' || interviewFilter !== true)) {
    return res.status(403).json({ error: 'Recruiters can only view active interview-enabled users' });
  }
  if (req.user.role === 'ai_specialist' && status !== 'active') {
    return res.status(403).json({ error: 'AI specialists can only view active users' });
  }
  let query = supabase
    .from('users')
    .select('id, name, email, role, status, can_interview, created_at')
    .order('created_at', { ascending: false });
  if (role)   query = query.eq('role', role);
  if (status) query = query.eq('status', status);
  if (interviewFilter !== undefined) query = query.eq('can_interview', interviewFilter);
  if (req.user.role === 'recruiter_lead') {
    query = query.neq('role', 'admin').neq('role', 'ai_specialist');
  }
  if (req.user.role === 'ai_specialist') {
    query = query.in('role', ['admin', 'recruiter_lead', 'ai_specialist']);
  }
  if (req.user.role === 'recruiter') {
    query = query.eq('can_interview', true);
  }
  const { data, error } = await query;
  if (error) return res.status(500).json({ error: 'Failed to fetch users' });
  res.json(data);
});

// PATCH /users/:id/approve — approve a pending user (admin and recruiter_lead)
router.patch('/:id/approve', requireRole('admin', 'recruiter_lead'), async (req, res) => {
  const { role, can_interview } = req.body;
  const finalRole = role && VALID_ROLES.includes(role) ? role : 'recruiter';
  const finalCanInterview = resolveCanInterview({ role: finalRole, requested: can_interview });

  if (!canManageRole(req.user.role, finalRole)) {
    return res.status(403).json({ error: 'You cannot approve that role' });
  }

  const { data, error } = await supabase
    .from('users')
    .update({
      status: 'active',
      role: finalRole,
      can_interview: finalCanInterview,
      approved_at: new Date().toISOString(),
      approved_by: req.user.id,
    })
    .eq('id', req.params.id)
    .select('id, name, email, role, status, can_interview, created_at')
    .single();
  if (error) return res.status(500).json({ error: 'Failed to approve user' });
  res.json(data);
});

// PATCH /users/:id/suspend — suspend an active user (admin only)
router.patch('/:id/suspend', requireRole('admin'), async (req, res) => {
  if (req.user.id === req.params.id) {
    return res.status(400).json({ error: 'Cannot suspend your own account' });
  }
  const { data, error } = await supabase
    .from('users')
    .update({ status: 'suspended' })
    .eq('id', req.params.id)
    .select('id, name, email, role, status')
    .single();
  if (error) return res.status(500).json({ error: 'Failed to suspend user' });
  res.json(data);
});

// POST /users — create a new user with password (admin and recruiter_lead only)
router.post('/', requireRole('admin', 'recruiter_lead'), async (req, res) => {
  const { name, email, role, password, can_interview } = req.body;

  if (!name || !email || !role || !password) {
    return res.status(400).json({ error: 'name, email, role, and password are required' });
  }
  if (!VALID_ROLES.includes(role)) {
    return res.status(400).json({ error: `role must be one of: ${VALID_ROLES.join(', ')}` });
  }
  if (!canManageRole(req.user.role, role)) {
    return res.status(403).json({ error: 'You cannot create that role' });
  }

  const password_hash = await bcrypt.hash(password, 12);
  const finalCanInterview = resolveCanInterview({ role, requested: can_interview });

  const { data: user, error } = await supabase
    .from('users')
    .insert({
      name,
      email: email.toLowerCase().trim(),
      role,
      can_interview: finalCanInterview,
      password_hash,
      status: 'active',
      approved_at: new Date().toISOString(),
      approved_by: req.user.id,
    })
    .select('id, name, email, role, status, can_interview, created_at')
    .single();

  if (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'Email already in use' });
    return res.status(500).json({ error: 'Failed to create user' });
  }
  res.status(201).json(user);
});

// PATCH /users/:id — change role (admin or recruiter_lead within allowed scope)
router.patch('/:id', requireRole('admin', 'recruiter_lead'), async (req, res) => {
  const { role, can_interview } = req.body;
  if (!role || !VALID_ROLES.includes(role)) {
    return res.status(400).json({ error: `role must be one of: ${VALID_ROLES.join(', ')}` });
  }
  if (!canManageRole(req.user.role, role)) {
    return res.status(403).json({ error: 'You cannot assign that role' });
  }
  const { data: existing, error: existingError } = await supabase
    .from('users')
    .select('id, can_interview')
    .eq('id', req.params.id)
    .maybeSingle();
  if (existingError) return res.status(500).json({ error: 'Failed to load user' });
  if (!existing) return res.status(404).json({ error: 'User not found' });

  const finalCanInterview = resolveCanInterview({ role, requested: can_interview });
  const { data, error } = await supabase
    .from('users')
    .update({ role, can_interview: finalCanInterview })
    .eq('id', req.params.id)
    .select('id, name, email, role, status, can_interview, created_at')
    .single();
  if (error) return res.status(500).json({ error: 'Failed to update user' });
  res.json(data);
});

// PATCH /users/:id/password — change a user's password (admin, or own account with current_password)
router.patch('/:id/password', async (req, res) => {
  const { password, current_password } = req.body;
  if (!password || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }

  const isSelf  = req.user.id === req.params.id;
  const isAdmin = req.user.role === 'admin';
  if (!isSelf && !isAdmin) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  // When changing own password, require the current password
  if (isSelf) {
    if (!current_password) {
      return res.status(400).json({ error: 'Current password is required' });
    }
    const { data: row } = await supabase
      .from('users')
      .select('password_hash')
      .eq('id', req.params.id)
      .single();
    const valid = row?.password_hash && await bcrypt.compare(current_password, row.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Current password is incorrect' });
    }
  }

  const password_hash = await bcrypt.hash(password, 12);
  const { error } = await supabase
    .from('users')
    .update({ password_hash })
    .eq('id', req.params.id);
  if (error) return res.status(500).json({ error: 'Failed to update password' });
  res.json({ success: true });
});

// DELETE /users/:id — admin only
router.delete('/:id', requireRole('admin'), async (req, res) => {
  if (req.user.id === req.params.id) {
    return res.status(400).json({ error: 'Cannot delete your own account' });
  }

  try {
    await deleteUserDependents(req.params.id);
  } catch (error) {
    console.error('[users] Failed to clear user dependencies before delete:', error);
    return res.status(500).json({ error: 'Failed to prepare user for deletion' });
  }

  const { error } = await supabase
    .from('users')
    .delete()
    .eq('id', req.params.id);

  if (error) {
    console.error('[users] Failed to delete user:', error);
    return res.status(500).json({ error: 'Failed to delete user' });
  }

  res.status(204).send();
});

module.exports = router;
