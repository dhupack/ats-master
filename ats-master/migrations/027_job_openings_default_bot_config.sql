-- Add a per-job default bot preset without changing the global fallback bot.

ALTER TABLE job_openings
  ADD COLUMN IF NOT EXISTS default_bot_config_id UUID
    REFERENCES bot_configurations(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS job_openings_default_bot_config_idx
  ON job_openings(default_bot_config_id);
