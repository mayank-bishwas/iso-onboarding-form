'use strict';

const { reconcileGoogleSheets } = require('../services/google-sheets-reconcile');

async function runManualReconciliation() {
  const report = await reconcileGoogleSheets();
  console.log(JSON.stringify(report, null, 2));
  if (!report.success) process.exitCode = 1;
}

if (require.main === module) {
  runManualReconciliation().catch(error => {
    console.error('Manual Google Sheets reconciliation failed:', {
      errorName: error?.name || 'Error'
    });
    process.exitCode = 1;
  });
}

module.exports = { runManualReconciliation };
