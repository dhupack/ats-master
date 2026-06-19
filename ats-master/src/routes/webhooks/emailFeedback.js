'use strict';

const { Router } = require('express');
const supabase = require('../../config/supabase');
const { setStage } = require('../../services/callingStateMachine');

const router = Router();

// SendGrid Inbound Parse sends multipart/form-data
// Express with express.urlencoded / busboy handles the fields
router.post('/', async (req, res) => {
  // Always 200 — SendGrid will retry on non-2xx
  res.sendStatus(200);

  try {
    const fields = req.body;

    // 1. Parse application UUID from "to" address: feedback+{uuid}@yourdomain.com
    const toField = fields.to || '';
    const domain = process.env.FEEDBACK_EMAIL_DOMAIN || '';
    const match = toField.match(/feedback\+([0-9a-f-]{36})@/i);
    if (!match) {
      console.error('[email-feedback] Could not extract application UUID from:', toField);
      return;
    }
    const applicationId = match[1];

    // 2. Parse email body / structured fields
    const emailId = fields['message-id'] || fields.headers?.match(/Message-ID:\s*<([^>]+)>/i)?.[1] || null;
    const round = (fields.round || '').toLowerCase();
    const interviewerEmail = fields.from?.match(/<(.+)>/)?.[1] || fields.from || '';
    const interviewerName = fields.sender_name || fields.from?.split('<')[0]?.trim() || null;

    const parseScore = (v) => {
      const n = parseInt(v, 10);
      return n >= 1 && n <= 5 ? n : null;
    };

    const feedbackRow = {
      application_id: applicationId,
      round: ['r1', 'r2'].includes(round) ? round : null,
      interviewer_email: interviewerEmail,
      interviewer_name: interviewerName,
      technical_score: parseScore(fields.technical_score),
      communication_score: parseScore(fields.communication_score),
      culture_fit_score: parseScore(fields.culture_fit_score),
      overall_score: parseScore(fields.overall_score),
      strengths: fields.strengths || null,
      concerns: fields.concerns || null,
      recommendation: ['strong_yes', 'yes', 'maybe', 'no'].includes(fields.recommendation)
        ? fields.recommendation
        : null,
      raw_email_id: emailId,
    };

    if (!feedbackRow.round) {
      console.error('[email-feedback] Invalid or missing round:', fields.round);
      return;
    }

    // 3. Insert feedback — deduplicate on raw_email_id
    const { data: inserted, error } = await supabase
      .from('interview_feedback')
      .insert(feedbackRow)
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        // Unique violation on raw_email_id — skip duplicate
        return;
      }
      throw error;
    }

    // 4. Auto-advance stage based on round + recommendation
    const { data: app } = await supabase
      .from('applications')
      .select('current_stage')
      .eq('id', applicationId)
      .single();

    if (!app) return;

    const rec = inserted.recommendation;

    if (round === 'r1' && (rec === 'yes' || rec === 'strong_yes')) {
      await setStage(applicationId, app.current_stage, 'r2', null, 'R1 feedback: ' + rec);
    } else if (round === 'r2') {
      if (rec === 'yes' || rec === 'strong_yes') {
        // TODO: Wire up notification to existing HR app when candidate is hired
        await setStage(applicationId, app.current_stage, 'selected', null, 'R2 feedback: ' + rec);
      } else {
        // Flag for HR review — no automatic rejection
        console.log(`[email-feedback] R2 feedback=${rec} for application=${applicationId} — flagged for HR review`);
      }
    }
  } catch (err) {
    console.error('[email-feedback] Error:', err.message);
  }
});

module.exports = router;
