'use strict';

const express = require('express');

const { validateSubmission } = require('../validators/submission');
const { getSql } = require('../../db');
const { toBase36, normalizeBusinessName, normalizeBusinessLocation, generateMerchantId } = require('../utils/id-generator');
const { mimeTypeToFileType } = require('../utils/file-type');

function getOwnerPhotoUrls(uploadedFiles) {
  const ownerPhotos = Array.isArray(uploadedFiles)
    ? uploadedFiles.filter(file => (file.field_name || file.fieldName) === 'ownerPhotos')
    : (uploadedFiles?.ownerPhotos || []);

  const successfulPhotos = Array.isArray(ownerPhotos)
    ? ownerPhotos.filter(file => !file.error && (file.storageUrl || file.url))
    : [];

  return [
    successfulPhotos[0]?.storageUrl || successfulPhotos[0]?.url || null,
    successfulPhotos[1]?.storageUrl || successfulPhotos[1]?.url || null
  ];
}

function flattenUploadedFiles(uploadedFiles) {
  if (Array.isArray(uploadedFiles)) {
    return uploadedFiles
      .filter(file => file && !file.error)
      .map(file => ({
        fieldName: file.field_name || file.fieldName || 'unknown',
        storageUrl: file.storageUrl || file.url || null,
        originalName: file.originalName || file.original_name || file.name || 'unknown',
        fileType: file.fileType || mimeTypeToFileType(file.mimeType) || 'document',
        sizeBytes: file.sizeBytes ?? file.size_bytes ?? file.size ?? 0,
        storageKey: file.storageKey || file.path || null
      }))
      .filter(file => file.storageUrl && file.storageKey);
  }

  if (!uploadedFiles || typeof uploadedFiles !== 'object') return [];

  return Object.entries(uploadedFiles).flatMap(([fieldName, files]) => {
    if (!Array.isArray(files)) return [];
    return files
      .filter(file => file && !file.error)
      .map(file => ({
        fieldName,
        storageUrl: file.storageUrl || file.url || null,
        originalName: file.originalName || file.original_name || file.name || 'unknown',
        fileType: file.fileType || mimeTypeToFileType(file.mimeType) || 'document',
        sizeBytes: file.sizeBytes ?? file.size_bytes ?? file.size ?? 0,
        storageKey: file.storageKey || file.path || null
      }))
      .filter(file => file.storageUrl && file.storageKey);
  });
}

/**
 * Submissions endpoint router.
 *
 * POST /api/submissions - validates the incoming submission payload,
 * persists to Neon (submissions + submission_files), and
 * returns a consistent response with text identifiers.
 */
function createSubmissionsRouter() {
  const router = express.Router();

  router.post('/', async (req, res) => {
    let persistedMerchantId = null;
    try {
      const validationResult = validateSubmission(req.body);

      if (!validationResult.success) {
        return res.status(validationResult.statusCode || 400).json({
          success: false,
          error: {
            code: validationResult.error?.code || 'VALIDATION_FAILED',
            message: validationResult.error?.message || 'Submission validation failed'
          }
        });
      }

      const sql = getSql();
      const payload = validationResult.data;

      const { businessName, businessLocation } = payload;

      // Generate Merchant ID (reuse if same normalized name + location already exists)
      let merchantId;
      const normalizedName = normalizeBusinessName(businessName);
      const normalizedLocation = normalizeBusinessLocation(businessLocation);

      // Look for existing merchant ID matching normalized name + location
      // Merchant ID format: [N][normalized_name][DDMMYY], so search for name pattern anywhere in the ID
      const existingRows = await sql`
        SELECT merchant_id, business_location FROM submissions
        WHERE merchant_id LIKE ${'%' + normalizedName + '%'}
        LIMIT 100
      `;

      let foundExisting = null;
      for (const row of existingRows) {
        const rowLocation = row.business_location || '';
        if (normalizeBusinessLocation(rowLocation) === normalizedLocation) {
          foundExisting = row.merchant_id;
          break;
        }
      }

      if (foundExisting) {
        merchantId = foundExisting;
        persistedMerchantId = foundExisting;
      } else {
        // Generate new Merchant ID with N=1, check for collision, increment N if needed
        let n = 1;
        let collisionExists = true;
        while (collisionExists) {
          merchantId = generateMerchantId(businessName, new Date().toISOString(), n);
          const collisionRows = await sql`
            SELECT 1 FROM submissions WHERE merchant_id = ${merchantId} LIMIT 1
          `;
          collisionExists = collisionRows.length > 0;
          if (collisionExists) {
            n++;
          }
        }
      }

      // Generate Submission ID atomically using PostgreSQL sequence
      const seqResult = await sql`SELECT nextval('submission_id_seq')`;
      const seqValue = seqResult[0].nextval;
      const submissionId = 'A' + toBase36(seqValue);

      const productsServices = payload.productsServices || [];
      const licences = payload.licences || [];
      const uploadedFiles = payload.submissionFiles || [];
      const [ownerPhoto1, ownerPhoto2] = getOwnerPhotoUrls(uploadedFiles);
      const fileRecords = flattenUploadedFiles(uploadedFiles);

      const submissionInsert = sql`
        INSERT INTO submissions (
          submission_id, merchant_id, contact_email, full_name, personal_email, personal_phone,
          owner_photo_1, owner_photo_2,
          business_name, business_about, business_presence, business_location, business_map_link,
          service_areas, business_hours, business_phone, business_email, business_whatsapp,
          other_contact, business_photo_1, business_photo_2, business_photo_3, business_photo_4,
          website, social_media, marketplaces, products_services, licences, story, colour_preference,
          favourite_brands, reference_website, extra_photo_1, extra_photo_2, extra_photo_3, extra_photo_4,
          submitted_by, submitted_at
        )
        VALUES (
          ${submissionId}, ${merchantId}, ${payload.email}, ${payload.fullName}, ${payload.personalEmail || null}, ${payload.personalPhone || null},
          ${ownerPhoto1}, ${ownerPhoto2},
          ${payload.businessName || null}, ${payload.businessAbout || null}, ${payload.businessPresence || null}, ${payload.businessLocation || null}, ${payload.businessMapLink || null},
          ${payload.serviceAreas || null}, ${payload.businessHours || null}, ${payload.businessPhone || null}, ${payload.businessEmail || null}, ${payload.businessWhatsApp || null},
          ${payload.otherContact || null}, ${payload.businessPhoto1 || null}, ${payload.businessPhoto2 || null}, ${payload.businessPhoto3 || null}, ${payload.businessPhoto4 || null},
          ${payload.website || null}, ${payload.socialMedia || null}, ${payload.marketplaces || null}, ${JSON.stringify(productsServices)}::jsonb,
          ${JSON.stringify(licences)}::jsonb, ${payload.story || null}, ${payload.colourPreference || null}, ${payload.favouriteBrands || null}, ${payload.referenceWebsite || null},
          ${payload.extraPhoto1 || null}, ${payload.extraPhoto2 || null}, ${payload.extraPhoto3 || null}, ${payload.extraPhoto4 || null},
          ${payload.submittedBy || 'business_owner_or_representative'}, NOW()
        )
        RETURNING submission_id
      `;

      const fileInserts = fileRecords.map(f => sql`
          INSERT INTO submission_files (
            submission_id, merchant_id, field_name, storage_url, original_name, file_type, size_bytes,
            storage_key, uploaded_at
          )
          VALUES (
            ${submissionId}, ${merchantId}, ${f.fieldName}, ${f.storageUrl}, ${f.originalName},
            ${f.fileType}, ${f.sizeBytes}, ${f.storageKey}, NOW()
          )
        `);

      // Neon HTTP transactions keep the submission and all file metadata atomic.
      await sql.transaction([submissionInsert, ...fileInserts]);

      return res.status(201).json({
        success: true,
        data: {
          submissionId,
          merchantId,
          acknowledgementAccepted: payload.acknowledgementAccepted === true,
          submittedAt: payload.submittedAt || new Date().toISOString()
        },
        message: 'Submission received, validated, and persisted to Neon.'
      });
    } catch (error) {
      console.error('Submission error:', error);
      return res.status(500).json({
        success: false,
        ...(persistedMerchantId ? {
          data: {
            merchantId: persistedMerchantId,
            merchantIdPersisted: true
          }
        } : {}),
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred while processing the submission.'
        }
      });
    }
  });

  return router;
}

module.exports = {
  createSubmissionsRouter,
  getOwnerPhotoUrls,
  flattenUploadedFiles
};
