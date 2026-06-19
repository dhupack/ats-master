-- Fix missing ON DELETE CASCADE on all application_id foreign keys.
-- The constraints exist but were created without CASCADE, causing delete failures.

-- stage_history
ALTER TABLE stage_history DROP CONSTRAINT IF EXISTS stage_history_application_id_fkey;
ALTER TABLE stage_history ADD CONSTRAINT stage_history_application_id_fkey
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;

-- call_logs
ALTER TABLE call_logs DROP CONSTRAINT IF EXISTS call_logs_application_id_fkey;
ALTER TABLE call_logs ADD CONSTRAINT call_logs_application_id_fkey
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;

-- interview_feedback
ALTER TABLE interview_feedback DROP CONSTRAINT IF EXISTS interview_feedback_application_id_fkey;
ALTER TABLE interview_feedback ADD CONSTRAINT interview_feedback_application_id_fkey
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;

-- follow_ups
ALTER TABLE follow_ups DROP CONSTRAINT IF EXISTS follow_ups_application_id_fkey;
ALTER TABLE follow_ups ADD CONSTRAINT follow_ups_application_id_fkey
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;

-- interviews
ALTER TABLE interviews DROP CONSTRAINT IF EXISTS interviews_application_id_fkey;
ALTER TABLE interviews ADD CONSTRAINT interviews_application_id_fkey
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;

-- application_emails
ALTER TABLE application_emails DROP CONSTRAINT IF EXISTS application_emails_application_id_fkey;
ALTER TABLE application_emails ADD CONSTRAINT application_emails_application_id_fkey
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;

-- notification_events
ALTER TABLE notification_events DROP CONSTRAINT IF EXISTS notification_events_application_id_fkey;
ALTER TABLE notification_events ADD CONSTRAINT notification_events_application_id_fkey
  FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE;

-- applications -> candidates (needed for Delete Candidate to cascade)
ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_candidate_id_fkey;
ALTER TABLE applications ADD CONSTRAINT applications_candidate_id_fkey
  FOREIGN KEY (candidate_id) REFERENCES candidates(id) ON DELETE CASCADE;
