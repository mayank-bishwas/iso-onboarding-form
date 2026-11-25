'use strict';

const express = require('express');

const { validateSubmission } = require('../validators/submission');
const { getSql } = require('../../db');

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

      const { fullName, email } = payload;

      const existingMerchant = await sql`SELECT * FROM merchants WHERE email = ${email} LIMIT 1`;

      let merchantId;

      if (existingMerchant && existingMerchant.length > 0) {
        merchantId = existingMerchant[0].id;
      } else {
        const merchantNumber = `MHT-${Date.now().toString(36).substring(2, 8)}`;
        const result = await sql`
          INSERT INTO merchants (
            merchant_number, full_name, email, personal_email, personal_phone,
            business_name, business_email, business_whatsapp, other_contact, business_location,
            service_areas, business_hours, business_phone, website, social_media, marketplaces, story, colour_preference, favourite_brands, reference_website, created_at, updated_at
          )
          VALUES (
            ${merchantNumber}, ${fullName}, ${email}, ${payload.personalEmail || null}, ${payload.personalPhone || null},
            ${payload.businessName || fullName}, ${payload.businessEmail || null}, ${payload.businessWhatsApp || null}, ${payload.otherContact || null}, ${payload.businessLocation || null},
            ${payload.serviceAreas || null}, ${payload.businessHours || null}, ${payload.businessPhone || null}, ${payload.website || null}, ${payload.socialMedia || null}, ${payload.marketplaces || null}, ${payload.story || null}, ${payload.colourPreference || null}, ${payload.favouriteBrands || null}, ${payload.referenceWebsite || null}, NOW(), NOW()
          )
          RETURNING id
        `;
        merchantId = result[0].id;
      }

      const productsServices = payload.productsServices || [];
      const licences = payload.licences || [];
      const uploadedFiles = payload.submissionFiles || [];

      const submissionNumber = `SUB-${Date.now().toString(36).substring(2, 8)}`;
      const insertedSubmission = await sql`
        INSERT INTO submissions (
          submission_number, merchant_id, form_data, products_services,
          licences, uploaded_files, acknowledgement_accepted, review_status, submitted_at, created_at
        )
        VALUES (
          ${submissionNumber}, ${merchantId},
          ${JSON.stringify({
            fullName: payload.fullName,
            email: payload.email,
            submitted_by: payload.submitted_by,
            personalEmail: payload.personalEmail || null,
            personalPhone: payload.personalPhone || null,
            businessName: payload.businessName || null,
            businessEmail: payload.businessEmail || null,
            businessWhatsApp: payload.businessWhatsApp || null,
            otherContact: payload.otherContact || null,
            businessLocation: payload.businessLocation || null,
            serviceAreas: payload.serviceAreas || null,
            businessHours: payload.businessHours || null,
            businessPhone: payload.businessPhone || null,
            website: payload.website || null,
            socialMedia: payload.socialMedia || null,
            marketplaces: payload.marketplaces || null,
            story: payload.story || null,
            colourPreference: payload.colourPreference || null,
            favouriteBrands: payload.favouriteBrands || null,
            referenceWebsite: payload.referenceWebsite || null
          })}::jsonb,
          ${JSON.stringify(productsServices)}::jsonb,
          ${JSON.stringify(licences)}::jsonb,
          ${JSON.stringify(uploadedFiles)}::jsonb,
          ${payload.acknowledgementAccepted || false},
          'New', NOW(), NOW()
        )
        RETURNING id
      `;

      const submissionId = insertedSubmission[0].id;

      for (const f of uploadedFiles) {
        await sql`
          INSERT INTO submission_files (
            submission_id, field_name, original_name, storage_key, storage_url,
            mime_type, size_bytes, kind, compressed, created_at
          )
          VALUES (
            ${submissionId}, ${f.field_name || 'unknown'}, ${f.original_name || f.name || 'unknown'},
            ${f.storage_key || `${submissionId}/${f.field_name || 'unknown'}`},
            ${f.storage_url || null}, ${f.mime_type || null}, ${f.size_bytes || 0},
            ${f.kind || 'document'}, ${f.compressed || false}, NOW()
          )
        `;
      }

      return res.status(201).json({
        success: true,
        data: {
          submissionId,
          merchantId,
          submissionNumber,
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

module.exports = { createSubmissionsRouter };
