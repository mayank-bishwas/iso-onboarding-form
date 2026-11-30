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
  findSheetId
} = require('./google-sheets-sync');
const { rowsMatch } = require('./google-sheets-reconcile');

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

function createDatasetPlan() {
  return {
    total: 0,
    insert: [],
    update: [],
    unchanged: [],
    failed: []
  };
}

function createReport() {
  return {
    success: false,
    dryRun: true,
    readOnly: true,
    spreadsheet: {
      spreadsheetId: null,
      submissionsTab: DEFAULT_SUBMISSIONS_TAB,
      filesTab: DEFAULT_FILES_TAB,
      availableTabs: []
    },
    neon: { submissions: 0, files: 0 },
    sheets: {
      submissions: { dataRows: 0, header: null },
      files: { dataRows: 0, header: null }
    },
    plan: {
      submissions: createDatasetPlan(),
      files: createDatasetPlan()
    },
    sheetsOnly: { submissions: [], files: [] },
    duplicates: { submissions: [], files: [] },
    problems: [],
    failures: []
  };
}

function addProblem(report, code, detail) {
  report.problems.push(detail === undefined ? { code } : { code, detail });
}

function recordFailure(report, operation, error) {
  report.failures.push({
    operation,
    errorName: error?.name || 'Error'
  });
}

async function readHeaderRow(sheets, spreadsheetId, tabName) {
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: `${quoteTabName(tabName)}!1:1`
  });
  return response.data?.values?.[0] || [];
}

async function readDataRows(sheets, spreadsheetId, tabName, headers) {
  const range = `${quoteTabName(tabName)}!A:${columnName(headers.length)}`;
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range,
    valueRenderOption: 'FORMULA'
  });
  return response.data?.values || [];
}

function compareHeaders(expected, actual) {
  const initialized = !(actual.length === 0 || actual.every(value => !value));
  const missing = expected.filter(header => !actual.includes(header));
  const extra = actual.filter(value => value !== '' && !expected.includes(value));
  const mismatched = [];
  const sharedLength = Math.min(expected.length, actual.length);
  for (let index = 0; index < sharedLength; index++) {
    if (actual[index] !== expected[index]) {
      mismatched.push({
        column: columnName(index + 1),
        index,
        expected: expected[index],
        actual: actual[index]
      });
    }
  }

  const compatible = initialized
    && actual.length >= expected.length
    && expected.every((header, index) => actual[index] === header)
    && extra.length === 0;

  return {
    initialized,
    compatible,
    expectedCount: expected.length,
    actualCount: actual.filter(value => value !== '').length,
    missing,
    extra,
    mismatched
  };
}

function indexRows(rows) {
  const existingById = new Map();
  const duplicates = [];
  for (let index = 1; index < rows.length; index++) {
    const identifier = normalizeIdentifier(rows[index]?.[0]);
    if (!identifier) continue;
    if (existingById.has(identifier)) {
      duplicates.push(identifier);
    } else {
      existingById.set(identifier, rows[index]);
    }
  }
  return { existingById, duplicates };
}

function buildPlan({
  records,
  identifierField,
  existingById,
  mapRow,
  associatedFiles,
  storageConfig
}) {
  const plan = createDatasetPlan();
  plan.total = records.length;
  const neonIds = new Set();

  for (const record of records) {
    const identifier = normalizeIdentifier(record?.[identifierField]);
    if (!identifier) {
      plan.failed.push({ id: null, reason: 'missing-identifier' });
      continue;
    }
    neonIds.add(identifier);

    let mappedRow;
    try {
      mappedRow = mapRow(record, associatedFiles, storageConfig);
    } catch (error) {
      plan.failed.push({ id: identifier, reason: error?.name || 'Error' });
      continue;
    }

    const existingRow = existingById.get(identifier);
    if (!existingRow) {
      plan.insert.push(identifier);
    } else if (rowsMatch(mappedRow, existingRow)) {
      plan.unchanged.push(identifier);
    } else {
      plan.update.push(identifier);
    }
  }

  const sheetsOnly = [...existingById.keys()].filter(identifier => !neonIds.has(identifier));
  return { plan, sheetsOnly };
}

async function inspectDataset({
  report,
  datasetKey,
  tabName,
  headers,
  records,
  identifierField,
  mapRow,
  associatedFiles,
  storageConfig,
  sheets,
  spreadsheetId,
  sheetId
}) {
  const datasetReport = report.sheets[datasetKey];
  const plan = report.plan[datasetKey];
  plan.total = records.length;

  if (sheetId === undefined || sheetId === null) {
    addProblem(report, 'tab-missing', tabName);
    return;
  }

  let headerRow;
  try {
    headerRow = await readHeaderRow(sheets, spreadsheetId, tabName);
  } catch (error) {
    recordFailure(report, `${datasetKey}-header-read`, error);
    return;
  }

  const headerComparison = compareHeaders(headers, headerRow);
  datasetReport.header = headerComparison;

  if (!headerComparison.initialized) {
    addProblem(report, 'header-not-initialized', tabName);
  } else if (!headerComparison.compatible) {
    addProblem(report, 'header-incompatible', tabName);
  }

  let dataRows;
  try {
    dataRows = await readDataRows(sheets, spreadsheetId, tabName, headers);
  } catch (error) {
    recordFailure(report, `${datasetKey}-rows-read`, error);
    return;
  }

  datasetReport.dataRows = Math.max(dataRows.length - 1, 0);
  const { existingById, duplicates } = indexRows(dataRows);
  report.duplicates[datasetKey] = duplicates;

  const { plan: computedPlan, sheetsOnly } = buildPlan({
    records,
    identifierField,
    existingById,
    mapRow,
    associatedFiles,
    storageConfig
  });

  report.plan[datasetKey] = computedPlan;
  report.sheetsOnly[datasetKey] = sheetsOnly;
}

function createGoogleSheetsPreflight({
  clientFactory = createGoogleSheetsClient,
  sqlFactory = getSql,
  storageConfig = {
    endpoint: process.env.ISO_ONBOARDING_STORAGE_ENDPOINT,
    bucket: process.env.ISO_ONBOARDING_STORAGE_BUCKET
  }
} = {}) {
  return function preflightGoogleSheets({ sql: providedSql } = {}) {
    return withSingleWriter(async () => {
      const report = createReport();

      if (!storageConfig?.endpoint || !storageConfig?.bucket) {
        addProblem(report, 'storage-configuration-missing');
      }

      let sheetsConfig;
      try {
        sheetsConfig = await clientFactory();
      } catch (error) {
        recordFailure(report, 'client', error);
        return report;
      }

      const { sheets, spreadsheetId, submissionsTab, filesTab } = sheetsConfig;
      report.spreadsheet.spreadsheetId = spreadsheetId;
      report.spreadsheet.submissionsTab = submissionsTab;
      report.spreadsheet.filesTab = filesTab;

      if (submissionsTab !== DEFAULT_SUBMISSIONS_TAB || filesTab !== DEFAULT_FILES_TAB) {
        addProblem(report, 'tab-configuration-mismatch', { submissionsTab, filesTab });
      }

      let sql;
      try {
        sql = providedSql || sqlFactory();
      } catch (error) {
        recordFailure(report, 'database', error);
        return report;
      }

      let submissions = [];
      let files = [];
      try {
        submissions = await sql`
          SELECT * FROM submissions ORDER BY submitted_at, submission_id
        `;
        report.neon.submissions = submissions.length;
      } catch (error) {
        recordFailure(report, 'submissions-read', error);
      }
      try {
        files = await sql`
          SELECT * FROM submission_files ORDER BY submission_id, id
        `;
        report.neon.files = files.length;
      } catch (error) {
        recordFailure(report, 'files-read', error);
      }

      let sheetsMetadata;
      try {
        sheetsMetadata = await getSpreadsheetSheets(sheets, spreadsheetId);
      } catch (error) {
        recordFailure(report, 'spreadsheet-read', error);
        return report;
      }
      report.spreadsheet.availableTabs = sheetsMetadata
        .map(sheet => sheet.properties?.title)
        .filter(Boolean);

      await inspectDataset({
        report,
        datasetKey: 'submissions',
        tabName: submissionsTab,
        headers: SUBMISSIONS_HEADERS,
        records: submissions,
        identifierField: 'submission_id',
        mapRow: (submission, fileRecords, config) => mapSubmissionToRow(
          submission,
          fileRecords,
          config
        ),
        associatedFiles: files,
        storageConfig,
        sheets,
        spreadsheetId,
        sheetId: findSheetId(sheetsMetadata, submissionsTab)
      });

      await inspectDataset({
        report,
        datasetKey: 'files',
        tabName: filesTab,
        headers: SUBMISSION_FILES_HEADERS,
        records: files,
        identifierField: 'id',
        mapRow: (file, _fileRecords, config) => mapSubmissionFileToRow(file, config),
        associatedFiles: [],
        storageConfig,
        sheets,
        spreadsheetId,
        sheetId: findSheetId(sheetsMetadata, filesTab)
      });

      report.success = report.problems.length === 0 && report.failures.length === 0;
      return report;
    });
  };
}

const preflightGoogleSheets = createGoogleSheetsPreflight();

module.exports = {
  createGoogleSheetsPreflight,
  preflightGoogleSheets,
  compareHeaders
};
