'use strict';

const { preflightGoogleSheets } = require('../services/google-sheets-preflight');

async function runPreflight() {
  const report = await preflightGoogleSheets();
  console.log(JSON.stringify(report, null, 2));
  if (!report.success) process.exitCode = 1;
}

if (require.main === module) {
  runPreflight().catch(error => {
    console.error('Google Sheets preflight failed:', {
      errorName: error?.name || 'Error'
    });
    process.exitCode = 1;
  });
}

module.exports = { runPreflight };
