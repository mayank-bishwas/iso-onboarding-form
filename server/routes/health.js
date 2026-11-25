'use strict';

const express = require('express');

const { getSql } = require('../../db');

/**
 * Health endpoint router.
 *
 * GET /api/health - verifies that the API server is running and that the
 * database connection works by executing a harmless query. Returns 200 when
 * healthy and 503 when the database is unreachable. Credentials are never
 * exposed in the response.
 */
function createHealthRouter() {
  const router = express.Router();

  router.get('/', async (req, res) => {
    try {
      const sql = getSql();
      const [row] = await sql`SELECT current_database() AS database_name;`;

      return res.status(200).json({
        success: true,
        status: 'healthy',
        database: row?.database_name || null,
        timestamp: new Date().toISOString()
      });
    } catch (error) {
      console.error('Health check failed:', error?.name || 'Error');
      return res.status(503).json({
        success: false,
        status: 'unhealthy',
        error: {
          code: 'DB_CONNECTION_FAILED',
          message: 'Database connection failed.'
        }
      });
    }
  });

  return router;
}

module.exports = { createHealthRouter };