'use strict';

const { Router } = require('express');
const supabase = require('../config/supabase');
const { requireRole } = require('../middleware/requireRole');
const {
  getAuthorizedGoogleConnection,
  listApplicationEmails,
  sendApplicationEmail,
  syncApplicationEmails,
} = require('../services/googleWorkspace');

const router = Router();

async function loadApplication(applicationId) {
  const { data, error } = await supabase
    .from('applications')
    .select('id, assigned_to, current_stage, candidates(full_name, email), job_openings(title)')
    .eq('id', applicationId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

router.get('/:id/emails', requireRole('admin', 'recruiter_lead', 'recruiter', 'interviewer'), async (req, res) => {
  try {
    const emails = await listApplicationEmails(req.params.id);
    res.json(emails);
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to fetch application emails' });
  }
});

router.post('/:id/emails', requireRole('admin', 'recruiter_lead', 'recruiter'), async (req, res) => {
  const { to, cc = [], bcc = [], subject, text, html, thread_id } = req.body || {};
  if (!Array.isArray(to) || !to.length || !subject || (!text && !html)) {
    return res.status(400).json({ error: 'to, subject, and text or html are required' });
  }

  try {
    const [application, connection, senderUser] = await Promise.all([
      loadApplication(req.params.id),
      getAuthorizedGoogleConnection(req.user.id),
      supabase.from('users').select('id, name, email').eq('id', req.user.id).single(),
    ]);

    if (!application) return res.status(404).json({ error: 'Application not found' });
    if (senderUser.error) throw senderUser.error;

    const email = await sendApplicationEmail({
      application,
      senderUser: senderUser.data,
      connection,
      to,
      cc,
      bcc,
      subject,
      text,
      html,
      threadId: thread_id || null,
    });

    res.status(201).json(email);
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to send application email' });
  }
});

router.post('/:id/emails/sync', requireRole('admin', 'recruiter_lead', 'recruiter'), async (req, res) => {
  try {
    const application = await loadApplication(req.params.id);
    if (!application) return res.status(404).json({ error: 'Application not found' });
    const emails = await syncApplicationEmails({
      application,
      ownerUserId: req.user.id,
    });
    res.json({ synced: emails.length, emails });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to sync application emails' });
  }
});

module.exports = router;
