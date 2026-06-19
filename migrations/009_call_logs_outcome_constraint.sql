-- ============================================================
-- Migration 009: Expand call_logs outcome CHECK constraint
-- Adds placement states: triggered, queued, placed, ringing
-- ============================================================

ALTER TABLE call_logs
  DROP CONSTRAINT IF EXISTS call_logs_outcome_check;

ALTER TABLE call_logs
  ADD CONSTRAINT call_logs_outcome_check
  CHECK (outcome IN (
    'triggered',
    'queued',
    'placed',
    'ringing',
    'answered',
    'no_answer',
    'busy',
    'failed'
  ));
