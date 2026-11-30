'use strict';

const express = require('express');
const { createStorageClient, getStorageBucket, buildPublicStorageUrl } = require('../../storage');
const { PutObjectCommand } = require('@aws-sdk/client-s3');
const { validateSubmission } = require('../validators/submission');
const { getSql } = require('../../db');
const { toBase36, normalizeBusinessName, normalizeBusinessLocation, generateMerchantId } = require('../utils/id-generator');
const { mimeTypeToFileType } = require('../utils/file-type');
const {
  synchronizeSubmissionToGoogleSheets
} = require('../services/google-sheets-sync');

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
      .map(file => {
        const mimeType = file.mimeType || file.type || 'application/octet-stream';
        return {
          fieldName: file.field_name || file.fieldName || 'unknown',
          mimeType,
          storageUrl: file.storageUrl || file.url || null,
          originalName: file.originalName || file.original_name || file.name || 'unknown',
          fileType: file.fileType || mimeTypeToFileType(mimeType) || 'document',
          sizeBytes: file.sizeBytes ?? file.size_bytes ?? file.size ?? 0,
          storageKey: file.storageKey || file.path || null
        };
      })
      .filter(file => file.storageUrl && file.storageKey);
  }

  if (!uploadedFiles || typeof uploadedFiles !== 'object') return [];

  return Object.entries(uploadedFiles).flatMap(([fieldName, files]) => {
    if (!Array.isArray(files)) return [];
    return files
      .filter(file => file && !file.error)
      .map(file => {
        const mimeType = file.mimeType || file.type || 'application/octet-stream';
        return {
          fieldName,
          mimeType,
          storageUrl: file.storageUrl || file.url || null,
          originalName: file.originalName || file.original_name || file.name || 'unknown',
          fileType: file.fileType || mimeTypeToFileType(mimeType) || 'document',
          sizeBytes: file.sizeBytes ?? file.size_bytes ?? file.size ?? 0,
          storageKey: file.storageKey || file.path || null
        };
      })
      .filter(file => file.storageUrl && file.storageKey);
  });
}

/**
 * Mapping of frontend field names to storage folder names.
 * Frontend uses zero-based ps_images_N and lic_attachment_N; backend stores
 * under product1Photos..product9Photos and licence1Attachments..licence9Attachments.
 */
function mapFieldNameToFolder(fieldName) {
  if (fieldName === 'ownerPhotos') return 'ownerPhotos';
  if (fieldName === 'businessPhotos') return 'businessPhotos';
  if (fieldName === 'extraPhotos') return 'extraPhotos';
  if (fieldName.startsWith('ps_images_')) {
    const idx = Number(fieldName.replace('ps_images_', ''));
    return `product${idx + 1}Photos`;
  }
  if (fieldName.startsWith('lic_attachment_')) {
    const idx = Number(fieldName.replace('lic_attachment_', ''));
    return `licence${idx + 1}Attachments`;
  }
  return fieldName;
}

/**
 * Upload a single file buffer to Neon Object Storage.
 * Storage key: {merchantId}/{fieldName}/{originalFilename}
 * Returns { storageKey, storageUrl, mimeType, sizeBytes, fileType }.
 */
async function uploadFileToStorage(client, bucket, merchantId, fieldName, file) {
  const folderName = mapFieldNameToFolder(fieldName);
  const originalName = file.originalName || file.name || 'file';
  const storageKey = `${merchantId}/${folderName}/${originalName}`;
  const buffer = Buffer.from(file.data.split(',')[1], 'base64');

  await client.send(new PutObjectCommand({
    Bucket: bucket,
    Key: storageKey,
    Body: buffer,
    ContentType: file.mimeType || file.type || 'application/octet-stream'
  }));

  const storageUrl = buildPublicStorageUrl(
    process.env.ISO_ONBOARDING_STORAGE_ENDPOINT,
    bucket,
    storageKey
  );
  const fileType = mimeTypeToFileType(file.mimeType || file.type) || 'document';

  return {
    storageKey,
    storageUrl,
    mimeType: file.mimeType || file.type || null,
    sizeBytes: buffer.length,
    fileType,
    folderName
  };
}

/**
 * Submissions endpoint router.
 *
 * POST /api/submissions - validates the incoming submission payload,
 * uploads files to object storage, persists to Neon (submissions + submission_files),
 * and returns a consistent response with text identifiers.
 */
function createSubmissionsRouter({
  synchronizeSubmission = synchronizeSubmissionToGoogleSheets,
  storageClientFactory = createStorageClient,
  storageBucketProvider = getStorageBucket
} = {}) {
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

      // Generate Merchant ID (new for every submission, no reuse based on name/location)
      const normalizedName = normalizeBusinessName(businessName);
      const normalizedLocation = businessLocation
        ? normalizeBusinessLocation(businessLocation)
        : '';

      let merchantId;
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

      // Generate Submission ID atomically using PostgreSQL sequence
      const seqResult = await sql`SELECT nextval('submission_id_seq')`;
      const seqValue = seqResult[0].nextval;
      const submissionId = 'A' + toBase36(seqValue);

      const uploadedFiles = payload.submissionFiles || {};

      // Upload all files to object storage first
      const storageClient = storageClientFactory();
      const bucket = storageBucketProvider();

      const fileRecords = [];
      const photoUrls = {
        ownerPhotos: [],
        businessPhotos: [],
        extraPhotos: []
      };

      try {
        for (const [fieldName, files] of Object.entries(uploadedFiles)) {
          if (!Array.isArray(files) || files.length === 0) continue;

          for (const file of files) {
            if (file.error) continue;

            const uploaded = await uploadFileToStorage(storageClient, bucket, merchantId, fieldName, file);

            fileRecords.push({
              fieldName: uploaded.folderName,
              storageUrl: uploaded.storageUrl,
              originalName: file.originalName || file.name,
              mimeType: uploaded.mimeType || file.mimeType || file.type || 'application/octet-stream',
              fileType: uploaded.fileType,
              sizeBytes: uploaded.sizeBytes,
              storageKey: uploaded.storageKey
            });

            // Track photo URLs by group for column mapping
            if (fieldName === 'ownerPhotos') {
              photoUrls.ownerPhotos.push(uploaded.storageUrl);
            } else if (fieldName === 'businessPhotos') {
              photoUrls.businessPhotos.push(uploaded.storageUrl);
            } else if (fieldName === 'extraPhotos') {
              photoUrls.extraPhotos.push(uploaded.storageUrl);
            }
          }
        }

        const [ownerPhoto1, ownerPhoto2] = photoUrls.ownerPhotos;
        const [businessPhoto1, businessPhoto2, businessPhoto3, businessPhoto4] = photoUrls.businessPhotos;
        const [extraPhoto1, extraPhoto2, extraPhoto3, extraPhoto4] = photoUrls.extraPhotos;

        const productsServices = payload.productsServices || [];
        const licences = payload.licences || [];

        // Neon HTTP transaction keeps submission and file metadata atomic.
        await sql.transaction([
          sql`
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
              ${payload.otherContact || null}, ${businessPhoto1 || null}, ${businessPhoto2 || null}, ${businessPhoto3 || null}, ${businessPhoto4 || null},
              ${payload.website || null}, ${payload.socialMedia || null}, ${payload.marketplaces || null}, ${JSON.stringify(productsServices)}::jsonb,
              ${JSON.stringify(licences)}::jsonb, ${payload.story || null}, ${payload.colourPreference || null}, ${payload.favouriteBrands || null}, ${payload.referenceWebsite || null},
              ${extraPhoto1 || null}, ${extraPhoto2 || null}, ${extraPhoto3 || null}, ${extraPhoto4 || null},
              ${payload.submittedBy || 'business_owner_or_representative'}, NOW()
            )
            RETURNING submission_id
          `,
          ...fileRecords.map(f => sql`
            INSERT INTO submission_files (
              submission_id, merchant_id, field_name, storage_url, original_name, mime_type, file_type, size_bytes,
              storage_key, uploaded_at
            )
            VALUES (
              ${submissionId}, ${merchantId}, ${f.fieldName}, ${f.storageUrl}, ${f.originalName},
              ${f.mimeType}, ${f.fileType}, ${f.sizeBytes}, ${f.storageKey}, NOW()
            )
          `)
        ]);

        persistedMerchantId = merchantId;

        try {
          const persistedSubmissions = await sql`
            SELECT * FROM submissions WHERE submission_id = ${submissionId} LIMIT 1
          `;
          const persistedFiles = await sql`
            SELECT * FROM submission_files
            WHERE submission_id = ${submissionId}
            ORDER BY id
          `;

          if (!persistedSubmissions.length) {
            throw new Error('Committed submission could not be reloaded for synchronization.');
          }

          const syncResult = await synchronizeSubmission({
            submission: persistedSubmissions[0],
            files: persistedFiles
          });
          if (!syncResult?.success) {
            const failureDetails = syncResult?.failures?.map(failure => ({
              operation: failure.operation,
              errorName: failure.errorName || 'Error',
              ...(failure.statusCode ? { statusCode: failure.statusCode } : {}),
              ...(failure.httpStatus ? { httpStatus: failure.httpStatus } : {}),
              ...(failure.message ? { message: failure.message } : {})
            })) || [{ operation: 'unknown', errorName: 'Error' }];
            console.error('Google Sheets synchronization was incomplete after Neon persistence:', {
              failedOperations: failureDetails
            });
          }
        } catch (syncError) {
          console.error('Google Sheets synchronization failed after Neon persistence:', {
            errorName: syncError?.name || 'Error'
          });
        }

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
      } finally {
        storageClient?.destroy();
      }
    } catch (error) {
      console.error('Submission error:', {
        errorName: error?.name || 'Error',
        ...(error?.message ? { message: error.message } : {}),
        ...(error?.code ? { statusCode: error.code } : {})
      });
      return res.status(500).json({
        success: false,
        ...(persistedMerchantId ? {
          data: {
            merchantId: persistedMerchantId,
            merchantIdPersisted: true
          }
        } : {
          data: {
            merchantIdPersisted: false
          }
        }),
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
  flattenUploadedFiles,
  uploadFileToStorage,
  mapFieldNameToFolder
};