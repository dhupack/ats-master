-- Separate interview capability from the primary role.
-- All HR/admin users are interview-enabled by default, while dedicated interviewers remain supported.

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS can_interview BOOLEAN;

UPDATE users
SET can_interview = CASE
  WHEN role IN ('admin', 'recruiter_lead', 'recruiter', 'interviewer') THEN TRUE
  ELSE FALSE
END
WHERE can_interview IS NULL;

ALTER TABLE users
  ALTER COLUMN can_interview SET DEFAULT FALSE;

UPDATE users
SET can_interview = FALSE
WHERE can_interview IS NULL;

ALTER TABLE users
  ALTER COLUMN can_interview SET NOT NULL;

CREATE INDEX IF NOT EXISTS users_status_can_interview_idx
  ON users (status, can_interview, created_at DESC);
