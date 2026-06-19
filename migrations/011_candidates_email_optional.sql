-- Make email optional on candidates (phone is the primary contact)
ALTER TABLE candidates ALTER COLUMN email DROP NOT NULL;

-- Drop the unique constraint on email (NULLs are already non-unique in PG,
-- but the named constraint needs to be dropped and recreated as a partial index)
ALTER TABLE candidates DROP CONSTRAINT IF EXISTS candidates_email_key;

-- Recreate unique constraint only for non-null emails
CREATE UNIQUE INDEX IF NOT EXISTS candidates_email_unique
  ON candidates (email)
  WHERE email IS NOT NULL;

-- Add unique constraint on phone
ALTER TABLE candidates ADD COLUMN IF NOT EXISTS phone TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS candidates_phone_unique
  ON candidates (phone)
  WHERE phone IS NOT NULL;
