-- Sequence setup for iSellOnline onboarding form
-- This script creates the PostgreSQL sequence used for Submission ID generation.
-- Run this ONCE in Neon after the reset-and-create-schema.sql has been executed.
--
-- The sequence starts at 1 and increments by 1.
-- Application code converts the sequence value to base-36 and pads to 3 characters.
-- Maximum capacity: A001 to AZZZ (46,655 submissions).

BEGIN;

-- Create sequence for submission ID counter
-- Starts at 1, so first submission will be A001
CREATE SEQUENCE IF NOT EXISTS submission_id_seq START WITH 1 INCREMENT BY 1;

-- Grant usage to the application role (adjust role name if needed)
-- GRANT USAGE ON SEQUENCE submission_id_seq TO your_app_role;

COMMIT;

-- Verification query (run after creation):
-- SELECT last_value, is_called FROM submission_id_seq;
