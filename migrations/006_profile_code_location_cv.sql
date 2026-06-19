-- ============================================================
-- Migration 006: Profile code, location, CV upload, and source channels
-- Run in Supabase SQL Editor
-- ============================================================

-- Add profile_code to job_openings (e.g. "P8")
ALTER TABLE job_openings
  ADD COLUMN IF NOT EXISTS profile_code TEXT,
  ADD COLUMN IF NOT EXISTS location     TEXT;

-- Add unique index so profile codes don't collide
CREATE UNIQUE INDEX IF NOT EXISTS job_openings_profile_code_idx
  ON job_openings (profile_code)
  WHERE profile_code IS NOT NULL;

-- Add location, CV metadata, and notice period to candidates
ALTER TABLE candidates
  ADD COLUMN IF NOT EXISTS location             TEXT,
  ADD COLUMN IF NOT EXISTS notice_period        TEXT
    CHECK (notice_period IN ('Immediate', '15 Days', '1 Month', '2 Months', '3 Months', 'N.A.')),
  ADD COLUMN IF NOT EXISTS resume_file_name     TEXT,
  ADD COLUMN IF NOT EXISTS resume_uploaded_at   TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS resume_uploaded_by   UUID REFERENCES users(id) ON DELETE SET NULL;

-- ── Source channels lookup ────────────────────────────────────
-- Admins can add new sources; HR picks from this list.
-- To request a new source, HR raises a support ticket (category = 'source_channel').
CREATE TABLE IF NOT EXISTS source_channels (
  name       TEXT        PRIMARY KEY,
  is_active  BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed predefined sources
INSERT INTO source_channels (name) VALUES
  ('Naukri_Search'),
  ('Naukri_Jobs'),
  ('Naukri_NVite'),
  ('LinkedIn'),
  ('LinkedIn Recruiter Search'),
  ('LinkedIn Recruiter Jobs'),
  ('Sales Navigator'),
  ('IIM Jobs'),
  ('Indeed'),
  ('Internshala'),
  ('Apna_Search'),
  ('Apna_Jobs'),
  ('Job Hai'),
  ('Samyak'),
  ('Campus Drive'),
  ('Walk-in'),
  ('Referral'),
  ('Agency'),
  ('Poster'),
  ('AT Repository')
ON CONFLICT (name) DO NOTHING;

-- Add 'source_channel' as a valid support ticket category
ALTER TABLE support_tickets
  DROP CONSTRAINT IF EXISTS support_tickets_category_check;

ALTER TABLE support_tickets
  ADD CONSTRAINT support_tickets_category_check
  CHECK (category IN ('general', 'bug', 'access', 'data', 'ai_call', 'source_channel'));
