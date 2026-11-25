'use strict';

const express = require('express');

const { validateSubmission } = require('../validators/submission');

/**
 * Submissions endpoint router.
 *
 * POST /api/submissions - validates the incoming submission payload and
 * returns a consistent response. This endpoint does NOT persist to Neon,
 * upload files, or integrate with Google Sheets at this stage. It is a
 * validated API foundation that can be extended later.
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

      // At this point the payload has passed validation but we do NOT
      // persist to Neon, upload files, or integrate with Google Sheets.
      // This is a validated API foundation only.
      return res.status(202).json({
        success: true,
        data: {
          acknowledgementAccepted: validationResult.data?.acknowledgementAccepted,
          submittedAt: validationResult.data?.submittedAt
        },
        message: 'Submission received and validated. Processing pending.'
      });
    } catch (error) {
      console.error('Submission validation error:', error);
      return res.status(500).json({
        success: false,
        error: {
          code: 'INTERNAL_ERROR',
          message: 'An unexpected error occurred while validating the submission.'
        }
      });
    }
  });

  return router;
}

module.exports = { createSubmissionsRouter };