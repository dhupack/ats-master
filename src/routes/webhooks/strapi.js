'use strict';

const { Router } = require('express');
const supabase = require('../../config/supabase');

const router = Router();

function verifySecret(req, res, next) {
  if (req.headers['x-strapi-secret'] !== process.env.STRAPI_WEBHOOK_SECRET) {
    return res.status(401).json({ error: 'Invalid secret' });
  }
  next();
}

router.post('/', verifySecret, async (req, res) => {
  // Return 200 immediately — process async
  res.sendStatus(200);

  try {
    const body = req.body;
    const entry = body.entry || body;

    const email = entry.email;
    const strapiJobId = String(entry.job_id || entry.jobId || entry.strapi_job_id || '');
    const fullName = entry.full_name || entry.name || entry.firstName + ' ' + entry.lastName || 'Unknown';
    const phone = entry.phone || null;
    const resumeUrl = entry.resume_url || entry.resumeUrl || null;

    if (!email) {
      console.error('[strapi webhook] Missing email in payload');
      return;
    }

    // 1. Find or create candidate
    let candidate;
    const { data: existing } = await supabase
      .from('candidates')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (existing) {
      candidate = existing;
    } else {
      const { data: created, error } = await supabase
        .from('candidates')
        .insert({ full_name: fullName, email, phone, resume_url: resumeUrl, source: 'strapi' })
        .select('id')
        .single();
      if (error) throw error;
      candidate = created;
    }

    // 2. Find job_opening by strapi_job_id
    const { data: job } = await supabase
      .from('job_openings')
      .select('id')
      .eq('strapi_job_id', strapiJobId)
      .maybeSingle();

    if (!job) {
      console.error(`[strapi webhook] Job not found for strapi_job_id=${strapiJobId}`);
      return;
    }

    // 3. Create application if not exists
    const { data: existingApp } = await supabase
      .from('applications')
      .select('id, current_stage')
      .eq('candidate_id', candidate.id)
      .eq('job_opening_id', job.id)
      .maybeSingle();

    if (!existingApp) {
      const { data: newApp, error: appError } = await supabase
        .from('applications')
        .insert({ candidate_id: candidate.id, job_opening_id: job.id })
        .select('id')
        .single();
      if (appError) throw appError;

      // 4. Insert stage_history (null → resume_screening)
      await supabase.from('stage_history').insert({
        application_id: newApp.id,
        from_stage: null,
        to_stage: 'resume_screening',
      });
    }
  } catch (err) {
    console.error('[strapi webhook] Error:', err.message);
  }
});

module.exports = router;
