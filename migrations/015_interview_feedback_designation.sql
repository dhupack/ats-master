-- Add designation and remarks to interview_feedback; relax email constraint
ALTER TABLE interview_feedback
  ADD COLUMN IF NOT EXISTS designation TEXT,
  ADD COLUMN IF NOT EXISTS remarks     TEXT;

-- Make interviewer_email optional (UI now uses interviewer_name as primary)
ALTER TABLE interview_feedback ALTER COLUMN interviewer_email DROP NOT NULL;
ALTER TABLE interview_feedback ALTER COLUMN interviewer_email SET DEFAULT '';
