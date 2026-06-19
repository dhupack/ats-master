-- ============================================================
-- ATATS Initial Schema
-- Run this in Supabase SQL Editor (Dashboard → SQL Editor → New Query)
-- ============================================================

-- Users table (may already exist — safe with IF NOT EXISTS)
CREATE TABLE IF NOT EXISTS users (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT        NOT NULL,
  email         TEXT        UNIQUE NOT NULL,
  password_hash TEXT,
  role          TEXT        NOT NULL DEFAULT 'hr'
                            CHECK (role IN ('admin', 'hr_head', 'hr', 'ai_specialist')),
  status        TEXT        NOT NULL DEFAULT 'active'
                            CHECK (status IN ('pending', 'active', 'suspended')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Candidates
CREATE TABLE IF NOT EXISTS candidates (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name             TEXT        NOT NULL,
  email                 TEXT        UNIQUE NOT NULL,
  phone                 TEXT,
  location              TEXT,
  source                TEXT,
  resume_url            TEXT,
  resume_file_name      TEXT,
  notice_period         TEXT        CHECK (notice_period IN ('Immediate', '15 Days', '1 Month', '2 Months', '3 Months', 'N.A.')),
  resume_uploaded_at    TIMESTAMPTZ,
  resume_uploaded_by    UUID        REFERENCES users(id) ON DELETE SET NULL,
  do_not_call           BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Job profiles master list (P1 … P200+)
CREATE TABLE IF NOT EXISTS job_profiles (
  code       TEXT        PRIMARY KEY,
  name       TEXT        NOT NULL,
  is_active  BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Job openings
CREATE TABLE IF NOT EXISTS job_openings (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_code   TEXT        REFERENCES job_profiles(code) ON DELETE SET NULL,
  title          TEXT        NOT NULL,
  department     TEXT,
  location       TEXT,
  description    TEXT,
  status         TEXT        NOT NULL DEFAULT 'draft',
  custom_stages  JSONB,
  openings_count INT         NOT NULL DEFAULT 1,
  created_by     UUID        REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Applications
CREATE TABLE IF NOT EXISTS applications (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  candidate_id        UUID        NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  job_opening_id      UUID        NOT NULL REFERENCES job_openings(id) ON DELETE CASCADE,
  assigned_to         UUID        REFERENCES users(id) ON DELETE SET NULL,
  current_stage       TEXT        NOT NULL DEFAULT 'resume_screening',
  screening_result    TEXT,
  overall_feedback    TEXT,
  ai_call_attempts    INT         NOT NULL DEFAULT 0,
  stage_updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  aggregated_ai_fields JSONB      NOT NULL DEFAULT '{}',
  is_archived         BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (candidate_id, job_opening_id)
);

-- Stage history
CREATE TABLE IF NOT EXISTS stage_history (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID        NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  from_stage     TEXT,
  to_stage       TEXT        NOT NULL,
  changed_by     UUID        REFERENCES users(id) ON DELETE SET NULL,
  reason         TEXT,
  changed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Call logs
CREATE TABLE IF NOT EXISTS call_logs (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id   UUID        NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  call_type        TEXT        NOT NULL CHECK (call_type IN ('ai', 'human')),
  vendor           TEXT        CHECK (vendor IN ('bolna', 'subverse')),
  vendor_call_id   TEXT,
  outcome          TEXT        CHECK (outcome IN ('triggered','queued','placed','ringing','answered','no_answer','busy','failed')),
  summary          TEXT,
  raw_payload      JSONB,
  parsed_fields    JSONB,
  duration_seconds INT,
  called_by        UUID        REFERENCES users(id) ON DELETE SET NULL,
  called_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Interview feedback
CREATE TABLE IF NOT EXISTS interview_feedback (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id      UUID        NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  round               TEXT        NOT NULL,
  interviewer_email   TEXT        NOT NULL,
  interviewer_name    TEXT,
  technical_score     INT,
  communication_score INT,
  culture_fit_score   INT,
  overall_score       INT,
  strengths           TEXT,
  concerns            TEXT,
  recommendation      TEXT,
  submitted_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (application_id, round, interviewer_email)
);

-- Follow-ups
CREATE TABLE IF NOT EXISTS follow_ups (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id  UUID        NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  scheduled_at    TIMESTAMPTZ NOT NULL,
  follow_up_type  TEXT        NOT NULL,
  vendor          TEXT,
  status          TEXT        NOT NULL DEFAULT 'pending',
  notes           TEXT,
  assigned_to     UUID        REFERENCES users(id) ON DELETE SET NULL,
  created_by      UUID        REFERENCES users(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Settings (key-value store)
CREATE TABLE IF NOT EXISTS settings (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  key        TEXT        UNIQUE NOT NULL,
  value      TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Support tickets
CREATE TABLE IF NOT EXISTS support_tickets (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT        NOT NULL,
  description TEXT,
  priority    TEXT        NOT NULL DEFAULT 'medium'
              CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  category    TEXT        NOT NULL DEFAULT 'general'
              CHECK (category IN ('general', 'bug', 'access', 'data', 'ai_call', 'source_channel')),
  status      TEXT        NOT NULL DEFAULT 'open'
              CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  created_by  UUID        REFERENCES users(id) ON DELETE SET NULL,
  assigned_to UUID        REFERENCES users(id) ON DELETE SET NULL,
  resolution  TEXT,
  resolved_at TIMESTAMPTZ,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Bot configurations (from migration 005)
CREATE TABLE IF NOT EXISTS bot_configurations (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  blueprint_id      TEXT        NOT NULL,
  agent_name        TEXT        NOT NULL,
  job_opening_id    UUID        REFERENCES job_openings(id) ON DELETE SET NULL,
  greeting_prefix   TEXT        NOT NULL DEFAULT 'Hi {{name}}, this is a call from our recruitment team.',
  use_case          TEXT        NOT NULL DEFAULT 'recruitment_screening',
  no_of_retries     INT         NOT NULL DEFAULT 1,
  retry_delay_hrs   NUMERIC     NOT NULL DEFAULT 0.5,
  start_hour        TEXT        NOT NULL DEFAULT '09:00',
  end_hour          TEXT        NOT NULL DEFAULT '20:00',
  timezone          TEXT        NOT NULL DEFAULT 'Asia/Kolkata',
  call_priority     INT         NOT NULL DEFAULT 3,
  is_default        BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS bot_configurations_default_idx
  ON bot_configurations (is_default)
  WHERE is_default = TRUE;

-- Source channels lookup
CREATE TABLE IF NOT EXISTS source_channels (
  name       TEXT        PRIMARY KEY,
  is_active  BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
