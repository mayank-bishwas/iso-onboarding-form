'use strict';

const { getSql } = require('../db');

function getSafeErrorMessage(error) {
  const message = error && typeof error.message === 'string'
    ? error.message
    : 'Unknown error';
  return message.replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, '[redacted database URL]');
}

async function testConnection() {
  try {
    const sql = getSql();
    const [row] = await sql`SELECT current_database() AS database_name;`;
    if (!row?.database_name) {
      throw new Error('The query succeeded but did not return a database name.');
    }

    console.log(`Database connection successful. Database: ${row.database_name}`);
  } catch (error) {
    console.error(`Database connection failed: ${getSafeErrorMessage(error)}`);
    process.exitCode = 1;
  }
}

testConnection();
