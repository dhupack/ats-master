-- Migration 023: mandatory call context fields for bot configurations
-- Run in Supabase SQL editor after deploying code that reads this field.

ALTER TABLE bot_configurations
  ADD COLUMN IF NOT EXISTS mandatory_context_fields JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS upload_context JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE job_openings
  ADD COLUMN IF NOT EXISTS context_fields JSONB NOT NULL DEFAULT '{}'::jsonb;
