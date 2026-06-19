-- Add denormalised context columns to call_logs for easier querying in Supabase
ALTER TABLE call_logs
  ADD COLUMN IF NOT EXISTS bot_name        TEXT,
  ADD COLUMN IF NOT EXISTS candidate_phone TEXT,
  ADD COLUMN IF NOT EXISTS profile_name    TEXT;
