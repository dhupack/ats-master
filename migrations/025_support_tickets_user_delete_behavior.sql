-- Ensure support ticket user references do not block deleting a user.
-- Early installs could create these foreign keys without ON DELETE SET NULL.

ALTER TABLE IF EXISTS public.support_tickets
  DROP CONSTRAINT IF EXISTS support_tickets_created_by_fkey;

ALTER TABLE IF EXISTS public.support_tickets
  DROP CONSTRAINT IF EXISTS support_tickets_assigned_to_fkey;

DO $$
BEGIN
  IF to_regclass('public.support_tickets') IS NOT NULL THEN
    ALTER TABLE public.support_tickets
      ADD CONSTRAINT support_tickets_created_by_fkey
      FOREIGN KEY (created_by)
      REFERENCES public.users(id)
      ON DELETE SET NULL;

    ALTER TABLE public.support_tickets
      ADD CONSTRAINT support_tickets_assigned_to_fkey
      FOREIGN KEY (assigned_to)
      REFERENCES public.users(id)
      ON DELETE SET NULL;
  END IF;
END $$;
