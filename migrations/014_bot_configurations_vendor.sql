-- Add vendor field and Bolna agent_id to bot_configurations
ALTER TABLE bot_configurations
  ADD COLUMN IF NOT EXISTS vendor TEXT NOT NULL DEFAULT 'subverse'
    CHECK (vendor IN ('subverse', 'bolna')),
  ADD COLUMN IF NOT EXISTS agent_id TEXT;  -- Bolna agent UUID; agent_name used by Subverse
