-- Bot configurations: link Subverse blueprints to job openings with custom settings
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

-- Only one default bot allowed
CREATE UNIQUE INDEX IF NOT EXISTS bot_configurations_default_idx
  ON bot_configurations (is_default)
  WHERE is_default = TRUE;
