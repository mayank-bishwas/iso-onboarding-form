'use strict';

// Base-36 character set: 0-9, A-Z
const BASE36_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Convert a positive integer to uppercase base-36 string, padded to exactly 3 characters.
 * The result is the 3-digit suffix for a Submission ID (A001 format).
 * @param {number} n - Positive integer (1 to 46655 for A001–AZZZ range)
 * @returns {string} - 3-character base-36 string, e.g., '001', '00A', '010', 'ZZZ'
 */
function toBase36(n) {
  if (n < 1 || n > 46655) {
    throw new Error(`Base-36 conversion out of range: ${n}. Valid range: 1–46655 (A001–AZZZ).`);
  }

  // Convert directly to base-36 (no n-1 offset)
  let num = n;
  const chars = [];

  while (num > 0) {
    const remainder = num % 36;
    chars.push(BASE36_CHARS[remainder]);
    num = Math.floor(num / 36);
  }

  // chars are in reverse order
  const result = chars.reverse().join('');

  // Pad to exactly 3 characters with leading zeros
  return result.padStart(3, '0');
}

/**
 * Convert a positive integer to full Submission ID (A### format).
 * @param {number} n - Positive integer (1 to 46655)
 * @returns {string} - Submission ID, e.g., 'A001', 'A00A', 'AZZZ'
 */
function toSubmissionId(n) {
  const suffix = toBase36(n);
  return 'A' + suffix;
}

/**
 * Normalize a business name for Merchant ID generation.
 * - Remove spaces and punctuation (keep only alphanumeric characters)
 * - Normalize to uppercase
 * - Take first 10 characters
 * - Pad with '#' if fewer than 10 characters
 * @param {string} name - Business name
 * @returns {string} - Normalized name, e.g., 'SHAHIMEVA###' (if < 10 chars), 'SHAHIMEVA' (if exactly 10), 'SHAHIMETAL' (if > 10)
 */
function normalizeBusinessName(name) {
  if (!name) return '';

  // Remove spaces and punctuation (keep only alphanumeric characters)
  const cleaned = name.replace(/[^a-zA-Z0-9]/g, '');

  // Normalize to uppercase
  const upper = cleaned.toUpperCase();

  // Take first 10 characters
  const first10 = upper.substring(0, 10);

  // Pad with '#' if fewer than 10 characters
  return first10.padEnd(10, '#');
}

/**
 * Normalize a business location for Merchant ID matching.
 * Same normalization as business name: remove spaces/punctuation, uppercase, first 10 chars, pad with '#'.
 * @param {string} location - Business location
 * @returns {string} - Normalized location
 */
function normalizeBusinessLocation(location) {
  return normalizeBusinessName(location);
}

/**
 * Generate Merchant ID string: [N][normalized_name][DDMMYY]
 * Pure function - does not check for collisions or reuse.
 * @param {string} businessName - Business name
 * @param {string} [submissionDate] - Date string (optional, defaults to today)
 * @param {number} [n=1] - N prefix value
 * @returns {string} - Merchant ID, e.g., '1SHAHIMEVA281126'
 */
function generateMerchantId(businessName, submissionDate, n = 1) {
  if (!businessName) {
    throw new Error('businessName is required for Merchant ID generation');
  }

  const normalizedName = normalizeBusinessName(businessName);

  // Compute DDMMYY date part
  const date = submissionDate ? new Date(submissionDate) : new Date();
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0'); // JavaScript months are 0-indexed
  const yy = String(date.getFullYear()).substring(2, 4);
  const formattedDate = `${dd}${mm}${yy}`;

  return `${n}${normalizedName}${formattedDate}`;
}

/**
 * Generate the next Submission ID using the PostgreSQL sequence.
 * Atomic and concurrency-safe: uses NEXT VALUE FOR sequence within a transaction.
 * @param {import('pg').Pool} pool - Connected pg Pool instance
 * @returns {Promise<string>} - Submission ID, e.g., 'A001', 'A00A', 'AZZZ'
 */
async function generateSubmissionId(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Get next value from sequence atomically
    const seqResult = await client.query('SELECT nextval($1)', ['submission_id_seq']);
    const seqValue = seqResult.rows[0].nextval;

    // Convert to base-36 and pad to 3 characters, then prepend 'A'
    const id = 'A' + toBase36(seqValue);

    await client.query('COMMIT');
    return id;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Find an existing Merchant ID for a business matching normalized name + location.
 * Queries the submissions table for existing merchant_ids.
 * @param {import('pg').Pool} pool - Connected pg Pool instance
 * @param {string} normalizedName - Normalized business name (10 chars)
 * @param {string} normalizedLocation - Normalized business location (10 chars)
 * @returns {Promise<string|null>} - Existing Merchant ID or null
 */
async function findExistingMerchantId(pool, normalizedName, normalizedLocation) {
  const client = await pool.connect();
  try {
    // Look for submissions where merchant_id starts with the normalized name pattern
    // and business_location matches the normalized location
    const result = await client.query(
      `SELECT merchant_id, business_location FROM submissions
       WHERE merchant_id LIKE $1 || '%'
       LIMIT 100`,
      [normalizedName]
    );

    if (result.rows.length === 0) {
      return null;
    }

    // Among matches, find one with matching normalized location
    for (const row of result.rows) {
      const rowLocation = row.business_location || '';
      const rowNormalizedLocation = normalizeBusinessLocation(rowLocation);
      if (rowNormalizedLocation === normalizedLocation) {
        return row.merchant_id;
      }
    }

    return null;
  } finally {
    client.release();
  }
}

/**
 * Check if a Merchant ID already exists in submissions.
 * @param {import('pg').Pool} pool - Connected pg Pool instance
 * @param {string} merchantId - Merchant ID to check
 * @returns {Promise<boolean>} - True if exists
 */
async function checkMerchantIdCollision(pool, merchantId) {
  const client = await pool.connect();
  try {
    const result = await client.query(
      `SELECT 1 FROM submissions WHERE merchant_id = $1 LIMIT 1`,
      [merchantId]
    );
    return result.rows.length > 0;
  } finally {
    client.release();
  }
}

/**
 * Generate a unique Merchant ID with reuse and collision handling.
 * - Reuses existing Merchant ID if same normalized name + location already exists
 * - Increments N if generated ID collides with existing Merchant ID
 * @param {import('pg').Pool} pool - Connected pg Pool instance
 * @param {object} options - Generation options
 * @param {string} options.businessName - Business name
 * @param {string} options.businessLocation - Business location (for matching)
 * @param {string} [options.submissionDate] - Date string (optional, defaults to today)
 * @returns {Promise<string>} - Unique Merchant ID
 */
async function generateUniqueMerchantId(pool, { businessName, businessLocation, submissionDate }) {
  if (!businessName) {
    throw new Error('businessName is required for Merchant ID generation');
  }

  const normalizedName = normalizeBusinessName(businessName);
  const normalizedLocation = businessLocation
    ? normalizeBusinessLocation(businessLocation)
    : '';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Step 1: Try to reuse existing Merchant ID for same name + location
    if (normalizedLocation) {
      const existingId = await findExistingMerchantId(pool, normalizedName, normalizedLocation);
      if (existingId) {
        await client.query('COMMIT');
        return existingId;
      }
    }

    // Step 2: Generate new ID with N=1, check for collision, increment N if needed
    let n = 1;
    let merchantId;
    let collisionExists = true;

    while (collisionExists) {
      merchantId = generateMerchantId(businessName, submissionDate, n);
      collisionExists = await checkMerchantIdCollision(pool, merchantId);
      if (collisionExists) {
        n++;
      }
    }

    await client.query('COMMIT');
    return merchantId;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Validate a Submission ID format (A### pattern, base-36).
 * @param {string} id - Submission ID to validate
 * @returns {boolean} - True if valid format
 */
function validateSubmissionId(id) {
  if (typeof id !== 'string') return false;
  return /^A[0-9A-Z]{3}$/.test(id);
}

/**
 * Validate a Merchant ID format ([N][10-char][DDMMYY]).
 * The 10-char name portion may include '#' padding characters.
 * @param {string} id - Merchant ID to validate
 * @returns {boolean} - True if valid format
 */
function validateMerchantId(id) {
  if (typeof id !== 'string') return false;
  return /^\d[A-Z0-9#]{10}\d{6}$/.test(id);
}

// Export all functions
module.exports = {
  toBase36,
  toSubmissionId,
  normalizeBusinessName,
  normalizeBusinessLocation,
  generateMerchantId,
  generateSubmissionId,
  findExistingMerchantId,
  checkMerchantIdCollision,
  generateUniqueMerchantId,
  validateSubmissionId,
  validateMerchantId
};
