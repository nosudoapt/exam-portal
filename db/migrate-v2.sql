-- Exam Portal v2 additive migration (idempotent, preserves admins and existing data)
ALTER TABLE exams
  ADD COLUMN IF NOT EXISTS header_lines JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS registration_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS require_answer_sheet BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS answer_sheet_grace_minutes INTEGER NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS answer_sheet_max_bytes INTEGER NOT NULL DEFAULT 10485760,
  ADD COLUMN IF NOT EXISTS answer_sheet_accept JSONB NOT NULL DEFAULT '["application/pdf","image/jpeg","image/png","image/webp","image/heic"]'::jsonb;

ALTER TABLE exam_sections
  ADD COLUMN IF NOT EXISTS banner TEXT;

ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS number INTEGER,
  ADD COLUMN IF NOT EXISTS parts JSONB,
  ADD COLUMN IF NOT EXISTS alternatives JSONB;

DO $$
DECLARE
  con_name text;
BEGIN
  SELECT c.conname INTO con_name
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  WHERE t.relname = 'questions' AND c.contype = 'c' AND pg_get_constraintdef(c.oid) LIKE '%multiple_choice%';
  IF con_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE questions DROP CONSTRAINT %I', con_name);
  END IF;
END $$;

ALTER TABLE questions
  ADD CONSTRAINT questions_type_check
  CHECK (type IN ('multiple_choice','checkboxes','dropdown','true_false','short_answer','paragraph','written','file_upload'));

ALTER TABLE access_requests
  ADD COLUMN IF NOT EXISTS extra JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE attempts
  ADD COLUMN IF NOT EXISTS upload_deadline_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS answer_sheet_missing BOOLEAN NOT NULL DEFAULT false;

UPDATE attempts SET upload_deadline_at = deadline_at WHERE upload_deadline_at IS NULL;

CREATE TABLE IF NOT EXISTS attempt_answer_sheets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id UUID NOT NULL UNIQUE REFERENCES attempts(id) ON DELETE CASCADE,
  blob_key TEXT NOT NULL,
  blob_url TEXT NOT NULL,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
