-- Add per-bot shortlist rules for HR-configured AI screening decisions.

ALTER TABLE bot_configurations
  ADD COLUMN IF NOT EXISTS shortlist_yes_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS shortlist_yes_threshold INT NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bot_configurations_shortlist_yes_fields_array'
  ) THEN
    ALTER TABLE bot_configurations
      ADD CONSTRAINT bot_configurations_shortlist_yes_fields_array
        CHECK (jsonb_typeof(shortlist_yes_fields) = 'array');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'bot_configurations_shortlist_yes_threshold_nonnegative'
  ) THEN
    ALTER TABLE bot_configurations
      ADD CONSTRAINT bot_configurations_shortlist_yes_threshold_nonnegative
        CHECK (shortlist_yes_threshold >= 0);
  END IF;
END $$;
