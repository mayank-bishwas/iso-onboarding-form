'use strict';

const express = require('express');

const { createHealthRouter } = require('./routes/health');
const { createSubmissionsRouter } = require('./routes/submissions');
const { createMerchantsRouter } = require('./routes/merchants');
const { createUploadsRouter } = require('./routes/uploads');

/**
 * Build the Express application.
 *
 * Routers are created through factory functions so each concern (health,
 * submissions, merchants, and future file uploads / Google Sheets sync) stays
 * isolated and independently testable.
 */
function createApp() {
  const app = express();

  app.use(express.json({ limit: '5mb' }));

  app.use('/api/health', createHealthRouter());
  app.use('/api/submissions', createSubmissionsRouter());
  app.use('/api/merchants', createMerchantsRouter());
  app.use('/api/uploads', createUploadsRouter());

  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: `Route not found: ${req.method} ${req.originalUrl}`
      }
    });
  });

  app.use((error, req, res, next) => {
    if (error?.type === 'entity.parse.failed') {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_JSON',
          message: 'Request body must be valid JSON.'
        }
      });
    }

    if (error?.type === 'entity.too.large') {
      return res.status(413).json({
        success: false,
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: 'Request body exceeds the allowed size limit.'
        }
      });
    }

    console.error('Unhandled API error:', error?.name || 'Error');
    return res.status(500).json({
      success: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: 'An unexpected error occurred while processing the request.'
      }
    });
  });

  return app;
}

module.exports = { createApp };