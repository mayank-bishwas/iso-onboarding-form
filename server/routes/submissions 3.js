'use strict';

const express = require('express');

const { validateSubmission } = require('../validators/submission');

/**
 * Submissions endpoint router.
 *
 * POST /api/submissions - validates the incoming submission payload,
 * persists to Neon (merchants + submissions + submission_files), and
 * returns a consistent response.
 */
function createSubmissionsRouter() {
  const router = express.Router();

  router.post('/', async (req, res) => {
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

      // Extract form fields for merchant lookup
      const { fullName, email } = payload;

      // Check if merchant already exists by email
      const existingMerchant = await sql\`
        SELECT * FROM merchants WHERE email = \${email} LIMIT 1
      \`;

      let merchantId;
      let merchantNumber;

      if (existingMerchant && existingMerchant.length > 0) {
        // Reuse existing merchant
        merchantId = existingMerchant[0].id;
        merchantNumber = existingMerchant[0].merchant_number;
      } else {
        // Create new merchant
        merchant_number = `MHT-${Date.now().toString(36).substring(2, 8)}`;
        const result = await sql\`
          INSERT INTO merchants (
            merchant_number, full_name, email, created_at, updated_at
          )
          VALUES (
            ${merchant_number}, ${fullName}, ${email}, NOW(), NOW()
          )
        \`;
        merchantId = result.insertId || result[0]?.id;
        merchantNumber = merchant_number;
      }

      // Build products_services and licences arrays from form data
      // We'll extract these from the full payload if available
      const productsServices = payload.productsServices || [];
      const licences = payload.licences || [];

      // Build uploaded_files array from submitted files
      const uploadedFiles = payload.submissionFiles || [];

      // Insert submission
      const submissionNumber = `SUB-${Date.now().toString(36).substring(2, 8)}`;
      const result = await sql\`
        INSERT INTO submissions (
          submission_number, merchant_id, form_data, products_services, 
          licences, uploaded_files, acknowledgement_accepted, review_status, submitted_at, created_at
        )
        VALUES (
          ${submissionNumber}, ${merchantId}, 
          JSON_BUILD_OBJECT(
            'fullName', ${payload.fullName},
            'email', ${payload.email},
            'personalEmail', ${payload.personalEmail || null},
            'personalPhone', ${payload.personalPhone || null},
            'businessName', ${payload.businessName || null},
            'businessEmail', ${payload.businessEmail || null},
            'businessWhatsApp', ${payload.businessWhatsApp || null},
            'otherContact', ${payload.otherContact || null},
            'businessLocation', ${payload.businessLocation || null},
            'serviceAreas', ${payload.serviceAreas || null},
            'businessHours', ${payload.businessHours || null},
            'businessPhone', ${payload.businessPhone || null},
            'website', ${payload.website || null},
            'socialMedia', ${payload.socialMedia || null},
            'marketplaces', ${payload.marketplaces || null},
            'story', ${payload.story || null},
            'colourPreference', ${payload.colourPreference || null},
            'favouriteBrands', ${payload.favouriteBrands || null},
            'referenceWebsite', ${payload.referenceWebsite || null}
          ),
          ${JSON.stringify(productsServices)},
          ${JSON.stringify(licences)},
          ${JSON.stringify(uploadedFiles)},
          ${payload.acknowledgementAccepted || false},
          'New', NOW(), NOW()
        )
      \`;

      const submissionId = result.insertId || result[0]?.id;

      // Build submission_files entries from uploaded files
      const filesToInsert = (payload.submissionFiles || []).map(f => ({
        submission_id: submissionId,
        field_name: f.field_name || 'unknown',
        original_name: f.original_name || f.name || 'unknown',
        storage_key: f.storage_key || `${submissionId}/${f.field_name || 'unknown'}`,
        storage_url: f.storage_url || null,
        mime_type: f.mime_type || null,
        size_bytes: f.size_bytes || 0,
        kind: f.kind || 'document',
        compressed: f.compressed || false
      }));

      if (filesToInsert.length > 0) {
        for (const file of filesToInsert) {
          await sql\`
            INSERT INTO submission_files (
              submission_id, field_name, original_name, storage_key, storage_url, mime_type, size_bytes, kind, compressed, created_at
            )
            VALUES (
              ${submissionId}, ${file.field_name}, ${file.original_name}, ${file.storage_key}, ${file.storage_url}, ${file.mime_type}, ${file.size_bytes}, ${file.kind}, ${file.compressed}, NOW()
            )
          \`;
        }
      }

      return res.status(201).json({
        success: true,
        data: {
          acknowledgementAccepted: payload.acknowledgementAccepted,
          submittedAt: payload.submittedAt
        },
        message: 'Submission received, validated, and persisted to Neon.'
      });
    } catch (error) {
      console.error('Submission error:', error);
      return res.status(500).json({
        success: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred while processing the submission.'
        }
      });
    }
  });

  return router;
}

const { getSql } = require('../db');
module.exports = { createSubmissionsRouter };