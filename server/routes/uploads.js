'use strict';

const express = require('express');
const { createStorageClient, getStorageBucket } = require('../../storage');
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

      const storageUrl = `https://${bucket}.${new URL(process.env.ISO_ONBOARDING_STORAGE_ENDPOINT).hostname}/${storageKey}`;

      let dbSubmissionId = submissionId;
      if (submissionId) {
        const sql = getSql();
        await sql`
          INSERT INTO submission_files (
            submission_id, field_name, original_name, storage_key, storage_url,
            mime_type, size_bytes, kind, compressed, created_at
          )
          VALUES (
            ${submissionId}, ${fieldName}, ${fileName}, ${storageKey}, ${storageUrl},
            ${mimeType || null}, ${buffer.length}, ${mimeType && mimeType.startsWith('image/') ? 'image' : 'document'}, false, NOW()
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
