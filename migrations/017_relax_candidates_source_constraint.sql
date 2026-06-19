-- ============================================================
-- Migration 017: Relax stale candidates source constraint
-- ============================================================

-- Some environments still have an old CHECK constraint on candidates.source
-- that only allows a tiny subset of values (for example: csv/manual). The
-- application now supports richer source values such as Naukri, LinkedIn,
-- Referral, etc., so we drop the stale constraint and keep source_channels as
-- the lookup used by the UI.
ALTER TABLE candidates
  DROP CONSTRAINT IF EXISTS candidates_source_check;

-- Ensure the common import-safe values exist in the lookup table too.
INSERT INTO source_channels (name) VALUES
  ('csv'),
  ('manual'),
  ('other'),
  ('Naukri'),
  ('LinkedIn'),
  ('Referral'),
  ('Website'),
  ('Indeed'),
  ('Internshala'),
  ('Apna'),
  ('Job Hai'),
  ('Walk-in'),
  ('Agency'),
  ('Poster'),
  ('Campus Drive'),
  ('Sales Navigator'),
  ('IIM Jobs'),
  ('Samyak')
ON CONFLICT (name) DO NOTHING;
