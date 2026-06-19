-- ============================================================
-- Migration 016: Effective upload date + index for filtering
-- ============================================================

ALTER TABLE candidates
  ADD COLUMN IF NOT EXISTS uploaded_at_effective TIMESTAMPTZ
  GENERATED ALWAYS AS (COALESCE(resume_uploaded_at, created_at)) STORED;

CREATE INDEX IF NOT EXISTS idx_candidates_uploaded_at_effective
  ON candidates(uploaded_at_effective);
