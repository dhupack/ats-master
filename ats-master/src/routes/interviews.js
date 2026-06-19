'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');
const { requireRole } = require('../middleware/requireRole');
const { setStage } = require('../services/callingStateMachine');
const { createCalendarInterviewEvent, getAuthorizedGoogleConnection } = require('../services/googleWorkspace');
const { sendCandidateMilestoneEmail, sendInterviewerAssignmentEmail } = require('../services/notificationService');
const { canUserInterview } = require('../services/interviewAccess');

const router = Router();

async function loadApplication(applicationId) {
  const { data, error } = await supabase
    .from('applications')
    .select(`
      *,
      candidates(full_name, email, phone, location, source, resume_url, notice_period),
      job_openings(title),
      assigned_recruiter:users!applications_assigned_to_fkey(id, name, email, role)
    `)
    .eq('id', applicationId)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

router.get('/:id/interviews', requireRole('admin', 'recruiter_lead', 'recruiter', 'interviewer'), async (req, res) => {
  const { data, error } = await supabase
    .from('interviews')
    .select(`
      *,
      recruiter:users!interviews_recruiter_user_id_fkey(id, name, email, role),
      interviewer:users!interviews_interviewer_user_id_fkey(id, name, email, role)
    `)
    .eq('application_id', req.params.id)
    .order('scheduled_at', { ascending: true });

  if (error) return res.status(500).json({ error: 'Failed to fetch interviews' });
  res.json(data || []);
});

router.post('/:id/interviews', requireRole('admin', 'recruiter_lead', 'recruiter'), async (req, res) => {
  const {
    round,
    interviewer_user_id,
    scheduled_at,
    duration_minutes = 30,
    notes = '',
  } = req.body || {};

  if (!['r1', 'r2'].includes(round)) {
    return res.status(400).json({ error: 'round must be r1 or r2' });
  }
  if (!interviewer_user_id || !scheduled_at) {
    return res.status(400).json({ error: 'interviewer_user_id and scheduled_at are required' });
  }

  try {
    const [application, interviewerRes, recruiterRes, connection] = await Promise.all([
      loadApplication(req.params.id),
      supabase.from('users').select('id, name, email, role, can_interview').eq('id', interviewer_user_id).maybeSingle(),
      supabase.from('users').select('id, name, email').eq('id', req.user.id).single(),
      getAuthorizedGoogleConnection(req.user.id),
    ]);

    if (!application) return res.status(404).json({ error: 'Application not found' });
    if (recruiterRes.error) throw recruiterRes.error;
    if (interviewerRes.error) throw interviewerRes.error;
    if (!interviewerRes.data || !canUserInterview(interviewerRes.data)) {
      return res.status(400).json({ error: 'Selected user must be interview-enabled' });
    }
    if (!application.candidates?.email) {
      return res.status(400).json({ error: 'Candidate email is required to schedule an interview' });
    }

    const event = await createCalendarInterviewEvent({
      connection,
      candidateEmail: application.candidates.email,
      interviewerEmail: interviewerRes.data.email,
      recruiterEmail: application.assigned_recruiter?.email || recruiterRes.data.email,
      title: `${round.toUpperCase()} Interview - ${application.candidates.full_name}`,
      notes,
      scheduledAt: scheduled_at,
      durationMinutes: duration_minutes,
    });

    const meetUrl =
      event.hangoutLink ||
      event.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === 'video')?.uri ||
      null;

    const { data: interview, error } = await supabase
      .from('interviews')
      .insert({
        application_id: req.params.id,
        round,
        recruiter_user_id: req.user.id,
        interviewer_user_id,
        interviewer_email: interviewerRes.data.email,
        scheduled_at,
        duration_minutes,
        google_event_id: event.id,
        google_meet_url: meetUrl,
        status: 'scheduled',
        notes: notes || null,
        created_by: req.user.id,
        updated_at: new Date().toISOString(),
      })
      .select('*')
      .single();

    if (error) throw error;

    const targetStage = round === 'r1' ? 'r1' : 'r2';
    if (application.current_stage !== targetStage) {
      await setStage(
        application.id,
        application.current_stage,
        targetStage,
        req.user.id,
        `${round.toUpperCase()} interview scheduled`
      );
      application.current_stage = targetStage;
    }

    const applicationForNotifications = {
      ...application,
      assigned_to: application.assigned_to || req.user.id,
      assigned_recruiter: application.assigned_recruiter || recruiterRes.data,
    };

    await Promise.all([
      sendCandidateMilestoneEmail({
        application: applicationForNotifications,
        notificationType: 'interview_scheduled',
        triggerType: 'interview_scheduled',
        interview,
      }),
      sendInterviewerAssignmentEmail({
        application: applicationForNotifications,
        interview,
        interviewerUser: interviewerRes.data,
        senderUser: recruiterRes.data,
      }),
    ]);

    res.status(201).json({
      ...interview,
      recruiter: recruiterRes.data,
      interviewer: interviewerRes.data,
    });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to schedule interview' });
  }
});

router.patch('/interviews/:id', requireRole('admin', 'recruiter_lead', 'recruiter', 'interviewer'), async (req, res) => {
  const allowed = ['status', 'notes', 'scheduled_at', 'duration_minutes'];
  const updates = {};
  for (const field of allowed) {
    if (field in req.body) updates[field] = req.body[field];
  }
  if (!Object.keys(updates).length) {
    return res.status(400).json({ error: 'No editable fields provided' });
  }
  updates.updated_at = new Date().toISOString();

  const { data, error } = await supabase
    .from('interviews')
    .update(updates)
    .eq('id', req.params.id)
    .select('*')
    .single();

  if (error) return res.status(500).json({ error: 'Failed to update interview' });
  res.json(data);
});

module.exports = router;
