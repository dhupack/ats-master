'use strict';

require('dotenv').config();
require('express-async-errors');

const express = require('express');
const { requireAuth } = require('./middleware/auth');

// Route modules
const candidatesRouter = require('./routes/candidates');
const applicationsRouter = require('./routes/applications');
const callingRouter = require('./routes/calling');
const followUpsRouter = require('./routes/followUps');
const feedbackRouter = require('./routes/feedback');
const jobOpeningsRouter = require('./routes/jobOpenings');
const exportsRouter = require('./routes/exports');
const usersRouter = require('./routes/users');
const settingsRouter = require('./routes/settings');
const supportTicketsRouter = require('./routes/supportTickets');
const botsRouter = require('./routes/bots');
const dashboardRouter = require('./routes/dashboard');
const authRouter = require('./routes/auth');
const integrationsGoogleRouter = require('./routes/integrationsGoogle');
const applicationEmailsRouter = require('./routes/applicationEmails');
const interviewsRouter = require('./routes/interviews');

// Webhook route modules (no Firebase auth)
const bolnaWebhook = require('./routes/webhooks/bolna');
const subverseWebhook = require('./routes/webhooks/subverse');
const emailFeedbackWebhook = require('./routes/webhooks/emailFeedback');

const app = express();

// ── Body parsers ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' })); // for SendGrid multipart fields

// ── Health check (no auth) ────────────────────────────────────────────────────
app.get('/v1/health', async (req, res) => {
  const supabase = require('./config/supabase');
  const tables = ['users', 'candidates', 'applications', 'job_openings', 'call_logs', 'stage_history', 'follow_ups', 'interview_feedback', 'settings', 'support_tickets', 'bot_configurations', 'google_connections', 'application_emails', 'interviews', 'notification_events'];
  const results = {};
  for (const table of tables) {
    const { error } = await supabase.from(table).select('id').limit(1);
    results[table] = error ? error.message : 'ok';
  }
  const allOk = Object.values(results).every(v => v === 'ok');
  res.status(allOk ? 200 : 500).json({ ok: allOk, tables: results });
});

// ── Auth routes (no auth required — includes dev-login) ──────────────────────
app.use('/v1/auth', authRouter);
app.use('/v1/integrations/google', integrationsGoogleRouter);

// ── Webhooks (no auth — secrets validated per-route) ─────────────────────────
app.use('/v1/webhooks/bolna', bolnaWebhook);
app.use('/v1/webhooks/subverse', subverseWebhook);
app.use('/v1/webhooks/email-feedback', emailFeedbackWebhook);

// ── Authenticated API ─────────────────────────────────────────────────────────
app.use('/v1', requireAuth);

app.use('/v1/candidates', candidatesRouter);
app.use('/v1/applications', applicationsRouter);
app.use('/v1/applications', callingRouter);    // /v1/applications/:id/trigger-call
app.use('/v1/calling', callingRouter);          // /v1/calling/bulk-trigger
app.use('/v1/applications', feedbackRouter);   // /v1/applications/:id/feedback
app.use('/v1/applications', followUpsRouter);  // /v1/applications/:id/follow-ups
app.use('/v1/applications', applicationEmailsRouter); // /v1/applications/:id/emails*
app.use('/v1/applications', interviewsRouter); // /v1/applications/:id/interviews
app.use('/v1', interviewsRouter); // /v1/interviews/:id
app.use('/v1/follow-ups', followUpsRouter);    // /v1/follow-ups (GET + PATCH /:id)
app.use('/v1/job-openings', jobOpeningsRouter);
app.use('/v1/export', exportsRouter);
app.use('/v1/users', usersRouter);
app.use('/v1/settings', settingsRouter);
app.use('/v1/support-tickets', supportTicketsRouter);
app.use('/v1/bots', botsRouter);
app.use('/v1/dashboard', dashboardRouter);

// ── Global error handler ──────────────────────────────────────────────────────
app.use((err, req, res, _next) => {
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Start background job worker (non-fatal if Redis is unavailable)
try { require('./jobs/queue'); } catch (err) { console.warn('[app] Queue worker skipped:', err.message); }

// ── Start server (only when run directly, not when required by Firebase Functions) ──
if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`ATATS API running on port ${PORT}`);
  });
}

module.exports = app;
