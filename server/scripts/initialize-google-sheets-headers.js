'use strict';

const { initializeHeaders } = require('../services/google-sheets-initialize');

async function runInitialization() {
  const report = await initializeHeaders();
  console.log(JSON.stringify(report, null, 2));
  if (!report.success) process.exitCode = 1;
}

if (require.main === module) {
  runInitialization().catch(error => {
    console.error('Google Sheets header initialization failed:', {
      errorName: error?.name || 'Error'
    });
    process.exitCode = 1;
  });
}

module.exports = { runInitialization };