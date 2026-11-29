'use strict';

const { getSql } = require('../../db');
const {
  createGoogleSheetsClient,
  DEFAULT_SUBMISSIONS_TAB,
  DEFAULT_FILES_TAB
} = require('./google-sheets');
const {
  SUBMISSIONS_HEADERS,
  SUBMISSION_FILES_HEADERS,
  mapSubmissionToRow,
  mapSubmissionFileToRow
} = require('./submission-sheet-mapper');
const {
  withSingleWriter,
  quoteTabName,
  getSpreadsheetSheets,
  findSheetId,
  ensureHeaderRow,
  upsertRow
} = require('./google-sheets-sync');

function columnName(columnNumber) {
  let number = columnNumber;
  let name = '';
  while (number > 0) {
    const remainder = (number - 1) % 26;
    name = String.fromCharCode(65 + remainder) + name;
    number = Math.floor((number - 1) / 26);
  }
  return name;
}

function normalizeIdentifier(value) {
  if (value === null || value === undefined) return null;
  const identifier = String(value).trim();
  return identifier || null;
}

function createDatasetReport() {
  return {
    total: 0,
    appended: 0,
    updated: 0,
    unchanged: 0,
    failed: 0,
    existingRowsNotInNeon: 0,
    duplicateRows: 0
  };
}

function createReport() {
  return {
    success: false,
    submissions: createDatasetReport(),
    files: createDatasetReport(),
    setupRequired: [],
    createdTabs: [],
    failures: []
  };
}

function recordFailure(report, operation, error) {
  report.failures.push({
    operation,
    errorName: error?.name || 'Error'
  });
}

function getEnteredValue(cell) {
  return cell?.userEnteredValue || {};
}

function cellMatches(expectedCell, actualValue) {
  const enteredValue = getEnteredValue(expectedCell);
  if (Object.hasOwn(enteredValue, 'stringValue')) {
    return String(actualValue ?? '') === enteredValue.stringValue;
  }
  if (Object.hasOwn(enteredValue, 'formulaValue')) {
    return String(actualValue ?? '') === enteredValue.formulaValue;
  }
  if (Object.hasOwn(enteredValue, 'numberValue')) {
    return Number(actualValue) === enteredValue.numberValue;
  }
  if (Object.hasOwn(enteredValue, 'boolValue')) {
    return Boolean(actualValue) === enteredValue.boolValue;
  }
  return actualValue === null || actualValue === undefined || actualValue === '';
}

function rowsMatch(expectedRow, actualRow) {
  return expectedRow.cells.every((cell, index) => cellMatches(cell, actualRow?.[index]));
}

async function readExistingRows(sheets, spreadsheetId, tabName, headers) {
  const range = `${quoteTabName(tabName)}!A:${columnName(headers.length)}`;
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range,
    valueRenderOption: 'FORMULA'
  });
  return response.data?.values || [];
}

function indexExistingRows(rows, identifierColumn) {
  const existingById = new Map();
  let duplicateRows = 0;
  for (let index = 1; index < rows.length; index++) {
    const identifier = normalizeIdentifier(rows[index]?.[identifierColumn]);
    if (!identifier) continue;
    if (existingById.has(identifier)) {
      duplicateRows++;
    } else {
      existingById.set(identifier, rows[index]);
    }
  }
  return { existingById, duplicateRows };
}

async function addMissingFilesTab(sheets, spreadsheetId, filesTab) {
  const response = await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: {
      requests: [{
        addSheet: {
          properties: { title: filesTab }
        }
      }]
    }
  });
  return response.data?.replies?.[0]?.addSheet?.properties?.sheetId;
}

async function reconcileDataset({
  report,
  datasetReport,
  operation,
  records,
  identifierField,
  identifierColumn,
  tabName,
  sheetId,
  headers,
  mapRow,
  sheets,
  spreadsheetId,
  storageConfig,
  associatedFiles = []
}) {
  datasetReport.total = records.length;
  try {
    await ensureHeaderRow(sheets, spreadsheetId, tabName, sheetId, headers);
    const existingRows = await readExistingRows(sheets, spreadsheetId, tabName, headers);
    const { existingById, duplicateRows } = indexExistingRows(existingRows, identifierColumn);
    datasetReport.duplicateRows = duplicateRows;

    const neonIds = new Set();
    for (const record of records) {
      try {
        const identifier = normalizeIdentifier(record?.[identifierField]);
        if (!identifier) throw new TypeError(`Missing ${identifierField}.`);
        neonIds.add(identifier);
        const mappedRow = mapRow(record, associatedFiles, storageConfig);
        const existingRow = existingById.get(identifier);

        if (existingRow && rowsMatch(mappedRow, existingRow)) {
          datasetReport.unchanged++;
          continue;
        }

        const action = await upsertRow({
          sheetsClient: sheets,
          spreadsheetId,
          tabName,
          sheetId,
          headers,
          identifier,
          row: mappedRow
        });
        datasetReport[action]++;
      } catch (error) {
        datasetReport.failed++;
        recordFailure(report, operation, error);
      }
    }

    datasetReport.existingRowsNotInNeon = [...existingById.keys()]
      .filter(identifier => !neonIds.has(identifier)).length;
  } catch (error) {
    datasetReport.failed += records.length;
    recordFailure(report, operation, error);
  }
}

function createGoogleSheetsReconciler({
  clientFactory = createGoogleSheetsClient,
  sqlFactory = getSql,
  storageConfig = {
    endpoint: process.env.ISO_ONBOARDING_STORAGE_ENDPOINT,
    bucket: process.env.ISO_ONBOARDING_STORAGE_BUCKET
  },
  createMissingFilesTab = true
} = {}) {
  return function reconcileGoogleSheets({ sql: providedSql } = {}) {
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
        report.setupRequired.push(DEFAULT_SUBMISSIONS_TAB, DEFAULT_FILES_TAB);
        recordFailure(report, 'tab-configuration', new Error());
        return report;
      }

      let sql;
      let submissions = [];
      let files = [];
      let submissionsRead = true;
      let filesRead = true;
      try {
        sql = providedSql || sqlFactory();
      } catch (error) {
        recordFailure(report, 'database', error);
        return report;
      }

      try {
        submissions = await sql`
          SELECT * FROM submissions ORDER BY submitted_at, submission_id
        `;
      } catch (error) {
        submissionsRead = false;
        report.submissions.failed = 1;
        recordFailure(report, 'submissions-read', error);
      }
      try {
        files = await sql`
          SELECT * FROM submission_files ORDER BY submission_id, id
        `;
      } catch (error) {
        filesRead = false;
        report.files.failed = 1;
        recordFailure(report, 'files-read', error);
      }

      let sheetsMetadata;
      try {
        sheetsMetadata = await getSpreadsheetSheets(sheets, spreadsheetId);
      } catch (error) {
        report.submissions.total = submissions.length;
        report.files.total = files.length;
        if (submissionsRead) report.submissions.failed = submissions.length || 1;
        if (filesRead) report.files.failed = files.length || 1;
        recordFailure(report, 'spreadsheet-read', error);
        return report;
      }

      let submissionsSheetId = findSheetId(sheetsMetadata, submissionsTab);
      if (submissionsSheetId === undefined || submissionsSheetId === null) {
        report.setupRequired.push(submissionsTab);
        report.submissions.total = submissions.length;
        report.submissions.failed = submissions.length || (submissionsRead ? 0 : 1);
        recordFailure(report, 'submissions-tab');
      }

      let filesSheetId = findSheetId(sheetsMetadata, filesTab);
      if (filesSheetId === undefined || filesSheetId === null) {
        if (!createMissingFilesTab) {
          report.setupRequired.push(filesTab);
          report.files.total = files.length;
          report.files.failed = files.length || (filesRead ? 0 : 1);
          recordFailure(report, 'files-tab-setup-required');
        } else {
          try {
            filesSheetId = await addMissingFilesTab(sheets, spreadsheetId, filesTab);
            if (filesSheetId === undefined || filesSheetId === null) {
              sheetsMetadata = await getSpreadsheetSheets(sheets, spreadsheetId);
              filesSheetId = findSheetId(sheetsMetadata, filesTab);
            }
            if (filesSheetId === undefined || filesSheetId === null) {
              throw new Error('Created Google Sheets tab could not be verified.');
            }
            report.createdTabs.push(filesTab);
          } catch (error) {
            report.setupRequired.push(filesTab);
            report.files.total = files.length;
            report.files.failed = files.length || (filesRead ? 0 : 1);
            recordFailure(report, 'files-tab-create', error);
          }
        }
      }

      if (submissionsSheetId !== undefined && submissionsSheetId !== null) {
        if (submissionsRead) {
          await reconcileDataset({
            report,
            datasetReport: report.submissions,
            operation: 'submissions',
            records: submissions,
            identifierField: 'submission_id',
            identifierColumn: 0,
            tabName: submissionsTab,
            sheetId: submissionsSheetId,
            headers: SUBMISSIONS_HEADERS,
            mapRow: (submission, fileRecords, config) => mapSubmissionToRow(
              submission,
              fileRecords,
              config
            ),
            sheets,
            spreadsheetId,
            storageConfig,
            associatedFiles: files
          });
        } else {
          report.submissions.total = 0;
        }
      }

      if (filesSheetId !== undefined && filesSheetId !== null) {
        if (filesRead) {
          await reconcileDataset({
            report,
            datasetReport: report.files,
            operation: 'files',
            records: files,
            identifierField: 'id',
            identifierColumn: 0,
            tabName: filesTab,
            sheetId: filesSheetId,
            headers: SUBMISSION_FILES_HEADERS,
            mapRow: (file, _fileRecords, config) => mapSubmissionFileToRow(file, config),
            sheets,
            spreadsheetId,
            storageConfig
          });
        } else {
          report.files.total = 0;
        }
      }

      report.success = report.failures.length === 0 && report.setupRequired.length === 0;
      return report;
    });
  };
}

const reconcileGoogleSheets = createGoogleSheetsReconciler();

module.exports = {
  createGoogleSheetsReconciler,
  reconcileGoogleSheets,
  rowsMatch
};
