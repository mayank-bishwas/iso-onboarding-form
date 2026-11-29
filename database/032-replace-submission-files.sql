-- Migration: Replace submission_files table with new schema
-- Drops existing table and creates replacement with exact schema from 032.02 design
-- Preserves all data via backup (not included in this migration)
-- No changes to submissions table or Neon Object Storage

BEGIN;

-- Drop existing submission_files table
DROP TABLE IF EXISTS submission_files;

-- Create new submission_files table with approved schema
CREATE TABLE submission_files (
  id BIGSERIAL PRIMARY KEY,
  submission_id TEXT NOT NULL REFERENCES submissions(submission_id) ON DELETE CASCADE,
  merchant_id TEXT NOT NULL,
  field_name TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  storage_url TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Create indexes for performance
CREATE INDEX idx_submission_files_submission_id ON submission_files(submission_id);
CREATE INDEX idx_submission_files_merchant_id ON submission_files(merchant_id);
CREATE INDEX idx_submission_files_field_name ON submission_files(field_name);
COMMIT;