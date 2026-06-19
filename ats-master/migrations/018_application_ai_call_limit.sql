-- ============================================================
-- Migration 018: Per-application AI call limit
-- ============================================================

ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS ai_call_attempt_limit INT NOT NULL DEFAULT 2;

UPDATE applications
SET ai_call_attempt_limit = 2
WHERE ai_call_attempt_limit IS NULL OR ai_call_attempt_limit < 1;

ALTER TABLE applications
  DROP CONSTRAINT IF EXISTS applications_ai_call_attempt_limit_check;

ALTER TABLE applications
  ADD CONSTRAINT applications_ai_call_attempt_limit_check
  CHECK (ai_call_attempt_limit >= 1);
