-- Database reset and replacement schema for iSellOnline onboarding form
-- Intentional reset: drop dummy data in `submission_files`, `submissions`, and `merchants`.
-- Creates a clean schema matching the agreed design.
--
-- WARNING: This script permanently deletes existing rows in the three tables.
-- Test in a dev/staging environment first.

BEGIN;

-- --------------------------------------------------------------------
-- 1. Drop existing application tables (dependency-safe order)
--    submission_files -> submissions -> merchants
--    All three are dropped; none is referenced by remaining tables after recreation.
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS submission_files CASCADE;
DROP TABLE IF EXISTS submissions CASCADE;
DROP TABLE IF EXISTS merchants CASCADE;

-- --------------------------------------------------------------------
-- 2. Create new `submissions` table (38 columns, exact order)
-- --------------------------------------------------------------------
CREATE TABLE submissions (
  submission_id TEXT PRIMARY KEY,
  merchant_id TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  personal_email TEXT NOT NULL,
  personal_phone TEXT NOT NULL,
  owner_photo_1 TEXT,
  owner_photo_2 TEXT,
  business_name TEXT NOT NULL,
  business_about TEXT NOT NULL,
  business_presence TEXT,
  business_location TEXT NOT NULL,
  business_map_link TEXT,
  service_areas TEXT NOT NULL,
  business_hours TEXT NOT NULL,
  business_phone TEXT NOT NULL,
  business_email TEXT,
  business_whatsapp TEXT,
  other_contact TEXT,
  business_photo_1 TEXT,
  business_photo_2 TEXT,
  business_photo_3 TEXT,
  business_photo_4 TEXT,
  website TEXT,
  social_media TEXT,
  marketplaces TEXT,
  products_services JSONB,
  licences JSONB,
  story TEXT,
  colour_preference TEXT,
  favourite_brands TEXT,
  reference_website TEXT,
  extra_photo_1 TEXT,
  extra_photo_2 TEXT,
  extra_photo_3 TEXT,
  extra_photo_4 TEXT,
  submitted_by TEXT NOT NULL,
  submitted_at TIMESTAMPTZ NOT NULL
);

-- --------------------------------------------------------------------
-- 3. Create new `submission_files` table (9 columns, exact order)
-- --------------------------------------------------------------------
CREATE TABLE submission_files (
  submission_id TEXT NOT NULL,
  merchant_id TEXT NOT NULL,
  field_name TEXT NOT NULL,
  storage_url TEXT NOT NULL,
  original_name TEXT NOT NULL,
  file_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  storage_key TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL,
  -- A UNIQUE constraint on (submission_id, field_name) is intentionally OMITTED
  -- because the upload model allows multiple files per field per submission.
  -- Evidence: frontend upload slots (ownerPhotos=2, businessPhotos=4,
  -- ps_images_${index}=2 each, lic_attachment_${index}=2 each) allow multiple
  -- files per field_name per submission_id.
  CONSTRAINT fk_submission_files_submission_id FOREIGN KEY (submission_id) REFERENCES submissions(submission_id) ON DELETE CASCADE
);

-- --------------------------------------------------------------------
-- 4. Indexes (justified only)
--    - submissions(submission_id): OMITTED (PRIMARY KEY already creates an index)
--    - submission_files(submission_id): useful for FK lookups and cascade deletes
--    - submission_files(field_name): useful for querying files by field
--    - submission_files(submission_id, field_name): composite for combined lookups
-- --------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_submission_files_submission_id ON submission_files(submission_id);
CREATE INDEX IF NOT EXISTS idx_submission_files_field_name ON submission_files(field_name);
CREATE INDEX IF NOT EXISTS idx_submission_files_submission_id_field_name ON submission_files(submission_id, field_name);

COMMIT;
