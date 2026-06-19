-- Rename denormalised call log job name context to profile_name.
-- Existing installs may already have migration 024 with job_name.

DO $$
BEGIN
  IF to_regclass('public.call_logs') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'call_logs'
        AND column_name = 'job_name'
    ) AND NOT EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'call_logs'
        AND column_name = 'profile_name'
    ) THEN
      ALTER TABLE public.call_logs
        RENAME COLUMN job_name TO profile_name;
    ELSE
      ALTER TABLE public.call_logs
        ADD COLUMN IF NOT EXISTS profile_name TEXT;
    END IF;

    IF EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'call_logs'
        AND column_name = 'job_name'
    ) THEN
      UPDATE public.call_logs
      SET profile_name = COALESCE(profile_name, job_name)
      WHERE profile_name IS NULL;

      ALTER TABLE public.call_logs
        DROP COLUMN job_name;
    END IF;
  END IF;
END $$;
