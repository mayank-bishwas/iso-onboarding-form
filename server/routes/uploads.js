'use strict';

const express = require('express');
const { createStorageClient, getStorageBucket, buildPublicStorageUrl } = require('../../storage');
const { mimeTypeToFileType } = require('../utils/file-type');
const { getSql } = require('../../db');

/**
 * File upload endpoint router.
 *
 * POST /api/uploads - accepts base64-encoded file data, uploads it to
 * object storage, and records metadata in submission_files.
 */
function createUploadsRouter() {
  const router = express.Router();

  router.post('/', async (req, res) => {
    let client;
    try {
      const { fieldName, fileName, mimeType, base64Data, submissionId } = req.body;

      if (!fieldName || !fileName || !base64Data) {
        return res.status(400).json({
          success: false,
          error: {
            code: 'MISSING_FIELDS',
            message: 'fieldName, fileName, and base64Data are required.'
          }
        });
      }

      const buffer = Buffer.from(base64Data, 'base64');
      const storageKey = `onboarding-uploads/${submissionId || 'draft'}/${fieldName}/${fileName}`;

      client = createStorageClient();
      const bucket = getStorageBucket();

      const { PutObjectCommand } = require('@aws-sdk/client-s3');
      await client.send(new PutObjectCommand({
        Bucket: bucket,
        Key: storageKey,
        Body: buffer,
        ContentType: mimeType || 'application/octet-stream'
      }));

      const storageUrl = buildPublicStorageUrl(
        process.env.ISO_ONBOARDING_STORAGE_ENDPOINT,
        bucket,
        storageKey
      );

      let dbSubmissionId = submissionId;
      if (submissionId) {
        const sql = getSql();
        // Derive file_type label from MIME type (e.g., image/jpeg -> JPEG)
        const fileType = mimeTypeToFileType(mimeType);
        // Derive merchant_id from submissions table
        const rows = await sql`
          SELECT merchant_id FROM submissions WHERE submission_id = ${submissionId} LIMIT 1
        `;
        const merchantId = rows[0]?.merchant_id || null;
        await sql`
          INSERT INTO submission_files (
            submission_id, merchant_id, field_name, storage_url, original_name,
            file_type, size_bytes, storage_key, uploaded_at
          )
          VALUES (
            ${submissionId}, ${merchantId}, ${fieldName}, ${storageUrl}, ${fileName},
            ${fileType}, ${buffer.length}, ${storageKey}, NOW()
          )
        `;
      }

      return res.status(200).json({
        success: true,
        data: {
          fieldName,
          originalName: fileName,
          storageKey,
          storageUrl,
          mimeType: mimeType || null,
          sizeBytes: buffer.length,
          kind: mimeType && mimeType.startsWith('image/') ? 'image' : 'document'
        }
      });
    } catch (error) {
      console.error('Upload error:', error);
      return res.status(500).json({
        success: false,
        error: {
          code: 'UPLOAD_FAILED',
          message: 'Failed to upload file.'
        }
      });
    } finally {
      client?.destroy();
    }
  });

  return router;
}

module.exports = { createUploadsRouter };
