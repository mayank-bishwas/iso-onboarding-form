'use strict';

const path = require('node:path');
const { neon } = require('@neondatabase/serverless');

require('dotenv').config({ path: path.join(__dirname, '.env') });

function getSql() {
  const connectionString = process.env.ISO_ONBOARDING_DATABASE_URL;
  if (!connectionString) {
    throw new Error('Missing required environment variable: ISO_ONBOARDING_DATABASE_URL.');
  }

  return neon(connectionString);
}

module.exports = { getSql };
