-- ============================================================
-- Migration 008: job_openings — add openings_count, drop strapi_job_id
-- ============================================================

ALTER TABLE job_openings
  ADD COLUMN IF NOT EXISTS openings_count INT NOT NULL DEFAULT 1;

ALTER TABLE job_openings
  DROP COLUMN IF EXISTS strapi_job_id;
