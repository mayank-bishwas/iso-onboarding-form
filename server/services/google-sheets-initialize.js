'use strict';

const {
  createGoogleSheetsClient,
  DEFAULT_SUBMISSIONS_TAB,
  DEFAULT_FILES_TAB
} = require('./google-sheets');
const {
  SUBMISSIONS_HEADERS,
  SUBMISSION_FILES_HEADERS
} = require('./submission-sheet-mapper');
const {
  withSingleWriter,
  quoteTabName,
  getSpreadsheetSheets,
  findSheetId,
  ensureHeaderRow
} = require('./google-sheets-sync');

function createReport() {
  return {
    success: false,
    initialized: {
      submissions: false,
      files: false
    },
    headersWritten: {
      submissions: 0,
      files: 0
    },
    headers: {
      submissions: [],
      files: []
    },
    problems: [],
    failures: []
  };
}

function recordFailure(report, operation, error) {
  report.failures.push({
    operation,
    errorName: error?.name || 'Error'
  });
}

async function initializeHeaders({
  clientFactory = createGoogleSheetsClient
} = {}) {
  return withSingleWriter(async () => {
    const report = createReport();

    let sheetsConfig;
    try {
      sheetsConfig = await clientFactory();
    } catch (error) {
      recordFailure(report, 'client', error);
      return report;
    }

    const { sheets, spreadsheetId, submissionsTab, filesTab } = sheetsConfig;

    if (submissionsTab !== DEFAULT_SUBMISSIONS_TAB || filesTab !== DEFAULT_FILES_TAB) {
      report.problems.push({
        code: 'tab-configuration-mismatch',
        detail: { submissionsTab, filesTab }
      });
    }

    let sheetsMetadata;
    try {
      sheetsMetadata = await getSpreadsheetSheets(sheets, spreadsheetId);
    } catch (error) {
      recordFailure(report, 'spreadsheet-read', error);
      return report;
    }

    const submissionsSheetId = findSheetId(sheetsMetadata, submissionsTab);
    if (submissionsSheetId === undefined || submissionsSheetId === null) {
      report.problems.push({
        code: 'tab-missing',
        detail: submissionsTab
      });
    } else {
      try {
        await ensureHeaderRow(
          sheets,
          spreadsheetId,
          submissionsTab,
          submissionsSheetId,
          SUBMISSIONS_HEADERS
        );
        report.initialized.submissions = true;
        report.headersWritten.submissions = SUBMISSIONS_HEADERS.length;
        report.headers.submissions = [...SUBMISSIONS_HEADERS];
      } catch (error) {
        recordFailure(report, 'submissions-header', error);
      }
    }

    const filesSheetId = findSheetId(sheetsMetadata, filesTab);
    if (filesSheetId === undefined || filesSheetId === null) {
      report.problems.push({
        code: 'tab-missing',
        detail: filesTab
      });
    } else {
      try {
        await ensureHeaderRow(
          sheets,
          spreadsheetId,
          filesTab,
          filesSheetId,
          SUBMISSION_FILES_HEADERS
        );
        report.initialized.files = true;
        report.headersWritten.files = SUBMISSION_FILES_HEADERS.length;
        report.headers.files = [...SUBMISSION_FILES_HEADERS];
      } catch (error) {
        recordFailure(report, 'files-header', error);
      }
    }

    report.success = report.failures.length === 0 && report.problems.length === 0;
    return report;
  });
}

module.exports = {
  initializeHeaders
};