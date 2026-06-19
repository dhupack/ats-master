'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');
const { setStage } = require('../services/callingStateMachine');
const { requireRole } = require('../middleware/requireRole');

const router = Router();

// GET /applications/:id/feedback
router.get('/:id/feedback', requireRole('admin', 'recruiter_lead', 'recruiter', 'interviewer'), async (req, res) => {
  const { data, error } = await supabase
    .from('interview_feedback')
    .select('*')
    .eq('application_id', req.params.id)
    .order('submitted_at', { ascending: true });

  if (error) return res.status(500).json({ error: 'Failed to fetch feedback' });
  res.json(data);
});

// POST /applications/:id/feedback — manual entry fallback
router.post('/:id/feedback', requireRole('admin', 'recruiter_lead', 'recruiter', 'interviewer'), async (req, res) => {
  const {
    round, interviewer_name, interviewer_email, designation,
    remarks, recommendation,
    technical_score, communication_score, culture_fit_score, overall_score,
    strengths, concerns,
  } = req.body;

  let interviewerName = interviewer_name;
  let interviewerEmail = interviewer_email;
  if (req.user.role === 'interviewer') {
    const { data: assignment } = await supabase
      .from('interviews')
      .select('id')
      .eq('application_id', req.params.id)
      .eq('interviewer_user_id', req.user.id)
      .maybeSingle();
    if (!assignment) {
      return res.status(403).json({ error: 'You are not assigned to this interview' });
    }
    interviewerName = req.user.name;
    interviewerEmail = req.user.email;
  }

  if (!round || !interviewerName) {
    return res.status(400).json({ error: 'round and interviewer_name are required' });
  }
  if (!['r1', 'r2'].includes(round)) {
    return res.status(400).json({ error: 'round must be r1 or r2' });
  }
  const VALID_DECISIONS = ['proceed', 'not_proceed', 'on_hold'];
  if (recommendation && !VALID_DECISIONS.includes(recommendation)) {
    return res.status(400).json({ error: `decision must be one of: ${VALID_DECISIONS.join(', ')}` });
  }

  const { data, error } = await supabase
    .from('interview_feedback')
    .insert({
      application_id:      req.params.id,
      round,
      interviewer_name:    interviewerName,
      interviewer_email:   interviewerEmail || '',
      designation:         designation || null,
      remarks:             remarks || null,
      recommendation:      recommendation || null,
      technical_score:     technical_score || null,
      communication_score: communication_score || null,
      culture_fit_score:   culture_fit_score || null,
      overall_score:       overall_score || null,
      strengths:           strengths || null,
      concerns:            concerns || null,
    })
    .select()
    .single();

  if (error) return res.status(500).json({ error: 'Failed to submit feedback' });

  // Auto-advance stage based on decision
  const { data: app } = await supabase
    .from('applications')
    .select('current_stage')
    .eq('id', req.params.id)
    .single();

  if (app && recommendation === 'proceed') {
    if (round === 'r1') {
      await setStage(req.params.id, app.current_stage, 'r2', req.user.id, `R1: ${interviewerName} — proceed`);
    } else if (round === 'r2') {
      await setStage(req.params.id, app.current_stage, 'selected', req.user.id, `R2: ${interviewerName} — proceed`);
    }
  } else if (app && recommendation === 'not_proceed') {
    await setStage(req.params.id, app.current_stage, 'rejected', req.user.id, `${round.toUpperCase()}: ${interviewerName} — not proceed`);
  } else if (app && recommendation === 'on_hold') {
    await setStage(req.params.id, app.current_stage, 'on_hold', req.user.id, `${round.toUpperCase()}: ${interviewerName} — on hold`);
  }

  res.status(201).json(data);
});

module.exports = router;
