-- Add HR screening status and remarks to call_logs for human calls
ALTER TABLE call_logs
  ADD COLUMN IF NOT EXISTS hr_screening_status TEXT
    CHECK (hr_screening_status IN (
      'shortlisted', 'not_shortlisted', 'not_interested',
      'no_response', 'callback_requested', 'confirmation_pending'
    )),
  ADD COLUMN IF NOT EXISTS remarks TEXT;
