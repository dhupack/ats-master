-- ============================================================
-- Migration 010: Add is_archived to applications
-- ============================================================

ALTER TABLE applications
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;
