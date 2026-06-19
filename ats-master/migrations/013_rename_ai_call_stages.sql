-- Step 1: Drop the existing check constraint (includes ai_call_1, ai_call_2 but not ai_call)
ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_current_stage_check;

-- Step 2: Rename ai_call_1 / ai_call_2 → ai_call
UPDATE applications
  SET current_stage = 'ai_call'
  WHERE current_stage IN ('ai_call_1', 'ai_call_2');

UPDATE stage_history
  SET from_stage = 'ai_call'
  WHERE from_stage IN ('ai_call_1', 'ai_call_2');

UPDATE stage_history
  SET to_stage = 'ai_call'
  WHERE to_stage IN ('ai_call_1', 'ai_call_2');

-- Step 3: Recreate constraint with new simplified stage list
ALTER TABLE applications
  ADD CONSTRAINT applications_current_stage_check
  CHECK (current_stage IN (
    'resume_screening', 'ai_call',
    'human_call', 'r1', 'r2',
    'selected', 'rejected', 'on_hold'
  ));
