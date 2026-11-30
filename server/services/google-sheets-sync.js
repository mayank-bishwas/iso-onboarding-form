'use strict';

const { createGoogleSheetsClient } = require('./google-sheets');
const {
  SUBMISSIONS_HEADERS,
  SUBMISSION_FILES_HEADERS,
  mapSubmissionToRow,
  mapSubmissionFileToRow
} = require('./submission-sheet-mapper');

let writerQueue = Promise.resolve();

function withSingleWriter(operation) {
  const result = writerQueue.then(operation, operation);
  writerQueue = result.then(() => undefined, () => undefined);
  return result;
}

function quoteTabName(tabName) {
  return `'${String(tabName).replace(/'/g, "''")}'`;
}

function makeStringCell(value) {
  return { userEnteredValue: { stringValue: value } };
}

function normalizeIdentifier(value) {
  if (value === null || value === undefined) return null;
  const identifier = String(value).trim();
  return identifier || null;
}

function findSheetId(sheets, title) {
  return sheets.find(sheet => sheet.properties?.title === title)?.properties?.sheetId;
}

async function getSheetIds(sheetsClient, spreadsheetId, tabNames) {
  const sheets = await getSpreadsheetSheets(sheetsClient, spreadsheetId);
  const ids = new Map();

  for (const tabName of tabNames) {
    const sheetId = findSheetId(sheets, tabName);
    if (sheetId === undefined || sheetId === null) {
      throw new Error(`Configured Google Sheets tab is missing: ${tabName}`);
    }
    ids.set(tabName, sheetId);
  }

  return ids;
}

async function getSpreadsheetSheets(sheetsClient, spreadsheetId) {
  const response = await sheetsClient.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties(sheetId,title)'
  });
  return response.data?.sheets || [];
}

async function ensureHeaderRow(sheetsClient, spreadsheetId, tabName, sheetId, headers) {
  const range = `${quoteTabName(tabName)}!1:1`;
  const response = await sheetsClient.spreadsheets.values.get({
    spreadsheetId,
    range
  });
  const currentHeaders = response.data?.values?.[0] || [];

  if (currentHeaders.length === 0 || currentHeaders.every(value => !value)) {
    // First, ensure the sheet has enough columns
    const sheetMetadata = await sheetsClient.spreadsheets.get({
      spreadsheetId,
      ranges: [tabName],
      fields: 'sheets.properties(sheetId,title,gridProperties(columnCount))'
    });
    const sheet = sheetMetadata.data?.sheets?.[0];
    const currentColumnCount = sheet?.properties?.gridProperties?.columnCount || 0;
    
    const requests = [];
    
    if (currentColumnCount < headers.length) {
      requests.push({
        insertDimension: {
          range: {
            sheetId,
            dimension: 'COLUMNS',
            startIndex: 0,
            endIndex: headers.length
          }
        }
      });
    }
    
    requests.push({
      updateCells: {
        range: {
          sheetId,
          startRowIndex: 0,
          endRowIndex: 1,
          startColumnIndex: 0,
          endColumnIndex: headers.length
        },
        rows: [{ values: headers.map(makeStringCell) }],
        fields: 'userEnteredValue'
      }
    });

    await sheetsClient.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: { requests }
    });
    return;
  }

  const matches = headers.every((header, index) => currentHeaders[index] === header);
  const hasUnexpectedNonemptyHeader = currentHeaders
    .slice(headers.length)
    .some(value => value !== '');
  if (!matches || hasUnexpectedNonemptyHeader) {
    throw new Error(`Configured Google Sheets tab has an unexpected header row: ${tabName}`);
  }
}

async function readIdentifiers(sheetsClient, spreadsheetId, tabName) {
  const response = await sheetsClient.spreadsheets.values.get({
    spreadsheetId,
    range: `${quoteTabName(tabName)}!A:A`
  });
  return response.data?.values || [];
}

async function upsertRow({
  sheetsClient,
  spreadsheetId,
  tabName,
  sheetId,
  headers,
  identifier,
  row
}) {
  const normalizedId = normalizeIdentifier(identifier);
  if (!normalizedId) throw new TypeError(`A stable identifier is required for ${tabName}.`);

  const existingRows = await readIdentifiers(sheetsClient, spreadsheetId, tabName);
  const existingIndex = existingRows.findIndex((cells, index) => (
    index > 0 && normalizeIdentifier(cells[0]) === normalizedId
  ));

  if (existingIndex >= 0) {
    await sheetsClient.spreadsheets.batchUpdate({
      spreadsheetId,
      requestBody: {
        requests: [{
          updateCells: {
            range: {
              sheetId,
              startRowIndex: existingIndex,
              endRowIndex: existingIndex + 1,
              startColumnIndex: 0,
              endColumnIndex: headers.length
            },
            rows: [{ values: row.cells }],
            fields: 'userEnteredValue'
          }
        }]
      }
    });
    return 'updated';
  }

  await sheetsClient.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [{
        appendCells: {
          sheetId,
          rows: [{ values: row.cells }],
          fields: 'userEnteredValue'
        }
      }]
    }
  });
  return 'appended';
}

function createReport(fileCount) {
  return {
    success: false,
    submissionAction: null,
    files: {
      total: fileCount,
      appended: 0,
      updated: 0,
      failed: 0
    },
    failures: []
  };
}

function sanitizeErrorDetails(error) {
  if (!error) return {};
  const details = {};
  if (error.message) details.message = error.message;
  if (error.code) details.statusCode = error.code;
  if (error.status) details.httpStatus = error.status;
  if (error.errors && Array.isArray(error.errors)) {
    details.googleErrors = error.errors
      .map(err => ({
        reason: err.reason,
        message: err.message,
        location: err.location
      }))
      .filter(err => err.reason || err.message);
  }
  return details;
}

function recordFailure(report, operation, error) {
  report.failures.push({
    operation,
    errorName: error?.name || 'Error',
    ...sanitizeErrorDetails(error)
  });
}

function createGoogleSheetsSynchronizer({
  clientFactory = createGoogleSheetsClient,
  storageConfig = {
    endpoint: process.env.ISO_ONBOARDING_STORAGE_ENDPOINT,
    bucket: process.env.ISO_ONBOARDING_STORAGE_BUCKET
  }
} = {}) {
  return function synchronizeSubmission({ submission, files = [] } = {}) {
    return withSingleWriter(async () => {
      const fileRecords = Array.isArray(files) ? files : [];
      const report = createReport(fileRecords.length);
      if (!submission || typeof submission !== 'object' || Array.isArray(submission)) {
        recordFailure(report, 'submission', new TypeError());
        return report;
      }
      if (!Array.isArray(files)) {
        recordFailure(report, 'files', new TypeError());
        report.files.failed = 1;
        return report;
      }

      let sheetsConfig;
      try {
        sheetsConfig = await clientFactory();
      } catch (error) {
        recordFailure(report, 'client', error);
        report.files.failed = fileRecords.length;
        return report;
      }

      const { sheets, spreadsheetId, submissionsTab, filesTab } = sheetsConfig;
      let sheetIds;
      try {
        sheetIds = await getSheetIds(sheets, spreadsheetId, [submissionsTab, filesTab]);
      } catch (error) {
        recordFailure(report, 'spreadsheet', error);
        report.files.failed = fileRecords.length;
        return report;
      }

      try {
        await ensureHeaderRow(
          sheets,
          spreadsheetId,
          submissionsTab,
          sheetIds.get(submissionsTab),
          SUBMISSIONS_HEADERS
        );
        const row = mapSubmissionToRow(submission, fileRecords, storageConfig);
        report.submissionAction = await upsertRow({
          sheetsClient: sheets,
          spreadsheetId,
          tabName: submissionsTab,
          sheetId: sheetIds.get(submissionsTab),
          headers: SUBMISSIONS_HEADERS,
          identifier: submission.submission_id,
          row
        });
      } catch (error) {
        recordFailure(report, 'submission', error);
      }

      try {
        await ensureHeaderRow(
          sheets,
          spreadsheetId,
          filesTab,
          sheetIds.get(filesTab),
          SUBMISSION_FILES_HEADERS
        );
        for (const file of fileRecords) {
          try {
            const row = mapSubmissionFileToRow(file, storageConfig);
            const action = await upsertRow({
              sheetsClient: sheets,
              spreadsheetId,
              tabName: filesTab,
              sheetId: sheetIds.get(filesTab),
              headers: SUBMISSION_FILES_HEADERS,
              identifier: file.id,
              row
            });
            report.files[action]++;
          } catch (error) {
            report.files.failed++;
            recordFailure(report, 'files', error);
          }
        }
      } catch (error) {
        report.files.failed = fileRecords.length;
        recordFailure(report, 'files', error);
      }

      report.success = report.failures.length === 0;
      return report;
    });
  };
}

const synchronizeSubmissionToGoogleSheets = createGoogleSheetsSynchronizer();

module.exports = {
  createGoogleSheetsSynchronizer,
  synchronizeSubmissionToGoogleSheets,
  withSingleWriter,
  quoteTabName,
  getSpreadsheetSheets,
  findSheetId,
  ensureHeaderRow,
  upsertRow
};
