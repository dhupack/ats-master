-- ============================================================
-- Migration 019: Export workspace persistence and visibility
-- ============================================================

CREATE TABLE IF NOT EXISTS exports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'processing',
  export_type TEXT NOT NULL DEFAULT 'applications',
  format TEXT NOT NULL DEFAULT 'csv',
  filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  download_url TEXT,
  row_count INT,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE exports
  ADD COLUMN IF NOT EXISTS requested_by UUID,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'processing',
  ADD COLUMN IF NOT EXISTS export_type TEXT NOT NULL DEFAULT 'applications',
  ADD COLUMN IF NOT EXISTS format TEXT NOT NULL DEFAULT 'csv',
  ADD COLUMN IF NOT EXISTS filters JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS download_url TEXT,
  ADD COLUMN IF NOT EXISTS row_count INT,
  ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

UPDATE exports
SET export_type = 'applications'
WHERE export_type IS NULL OR export_type = '';

UPDATE exports
SET format = 'csv'
WHERE format IS NULL OR format = '';

UPDATE exports
SET filters = '{}'::jsonb
WHERE filters IS NULL;

ALTER TABLE exports
  DROP CONSTRAINT IF EXISTS exports_status_check;

ALTER TABLE exports
  ADD CONSTRAINT exports_status_check
  CHECK (status IN ('processing', 'done', 'failed'));

ALTER TABLE exports
  DROP CONSTRAINT IF EXISTS exports_export_type_check;

ALTER TABLE exports
  ADD CONSTRAINT exports_export_type_check
  CHECK (export_type IN ('applications', 'call_logs'));

ALTER TABLE exports
  DROP CONSTRAINT IF EXISTS exports_format_check;

ALTER TABLE exports
  ADD CONSTRAINT exports_format_check
  CHECK (format IN ('csv', 'xlsx'));

CREATE INDEX IF NOT EXISTS exports_requested_by_created_at_idx
  ON exports (requested_by, created_at DESC);

CREATE INDEX IF NOT EXISTS exports_created_at_idx
  ON exports (created_at DESC);

CREATE INDEX IF NOT EXISTS exports_status_idx
  ON exports (status);

CREATE INDEX IF NOT EXISTS exports_export_type_idx
  ON exports (export_type);
