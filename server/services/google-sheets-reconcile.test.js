'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  SUBMISSIONS_HEADERS,
  SUBMISSION_FILES_HEADERS,
  mapSubmissionToRow,
  mapSubmissionFileToRow
} = require('./submission-sheet-mapper');
const { createGoogleSheetsSynchronizer } = require('./google-sheets-sync');
const { createGoogleSheetsReconciler } = require('./google-sheets-reconcile');

const settings = {
  spreadsheetId: 'mock-spreadsheet',
  submissionsTab: 'Submissions',
  filesTab: 'Submission Files',
  storageConfig: {
    endpoint: 'https://storage.example.test',
    bucket: 'onboarding-assets'
  }
};

function makeSubmission(overrides = {}) {
  return {
    submission_id: 'A201',
    merchant_id: 'MERCHANT201',
    submitted_at: '2026-11-30T00:00:00.000Z',
    contact_email: 'owner@example.test',
    full_name: 'Merchant 201',
    personal_email: 'owner@example.test',
    personal_phone: '1234567890',
    business_name: 'Business 201',
    business_about: 'Business description',
    business_presence: 'Online',
    business_location: 'Somewhere',
    service_areas: 'Local',
    business_hours: 'Weekdays',
    business_phone: '1234567890',
    products_services: [],
    licences: [],
    submitted_by: 'business_owner_or_representative',
    ...overrides
  };
}

function makeFile(id, overrides = {}) {
  return {
    id,
    submission_id: 'A201',
    merchant_id: 'MERCHANT201',
    field_name: 'ownerPhotos',
    original_name: `owner-${id}.jpg`,
    storage_key: `MERCHANT201/ownerPhotos/owner-${id}.jpg`,
    storage_url: 'https://historical.example.test/old',
    mime_type: 'image/jpeg',
    file_type: 'JPEG',
    size_bytes: 123,
    uploaded_at: '2026-11-30T00:00:00.000Z',
    ...overrides
  };
}

function cellValue(cell) {
  const value = cell?.userEnteredValue || {};
  if (Object.hasOwn(value, 'stringValue')) return value.stringValue;
  if (Object.hasOwn(value, 'numberValue')) return value.numberValue;
  if (Object.hasOwn(value, 'formulaValue')) return value.formulaValue;
  return '';
}

function rowValues(row) {
  return row.map(cellValue);
}

function createMockSheets({
  includeFilesTab = true,
  failMetadata = false,
  failWriteIdentifiers = [],
  delayMs = 0
} = {}) {
  const tabs = new Map([
    [settings.submissionsTab, { id: 21, rows: [] }]
  ]);
  if (includeFilesTab) {
    tabs.set(settings.filesTab, { id: 22, rows: [] });
  }
  const failedIdentifiers = new Set(failWriteIdentifiers.map(String));
  const writes = [];
  let nextSheetId = 23;
  let activeRequests = 0;
  let maxActiveRequests = 0;

  async function runRequest(callback) {
    activeRequests++;
    maxActiveRequests = Math.max(maxActiveRequests, activeRequests);
    try {
      if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
      return await callback();
    } finally {
      activeRequests--;
    }
  }

  function getTabName(range) {
    const match = range.match(/^'((?:[^']|'')+)'!/);
    if (!match) throw new Error('Expected quoted A1 range.');
    return match[1].replace(/''/g, "'");
  }

  function findTabById(sheetId) {
    return [...tabs.values()].find(tab => tab.id === sheetId);
  }

  function failIfRequested(tab, row) {
    const identifier = String(cellValue(row[0]));
    if (failedIdentifiers.has(identifier)) {
      failedIdentifiers.delete(identifier);
      throw new Error('Mock Sheets write failure.');
    }
    return identifier;
  }

  const sheets = {
    spreadsheets: {
      get: async () => runRequest(async () => {
        if (failMetadata) throw new Error('Mock metadata failure.');
        return {
          data: {
            sheets: [...tabs].map(([title, tab]) => ({
              properties: { title, sheetId: tab.id }
            }))
          }
        };
      }),
      values: {
        get: async ({ range }) => runRequest(async () => {
          const tab = tabs.get(getTabName(range));
          if (!tab) throw new Error('Mock tab is missing.');
          if (range.endsWith('!1:1')) {
            return { data: { values: tab.rows[0] ? [rowValues(tab.rows[0])] : [] } };
          }
          if (range.endsWith('!A:A')) {
            return { data: { values: tab.rows.map(row => [cellValue(row[0])]) } };
          }
          return {
            data: {
              values: tab.rows.map(row => rowValues(row))
            }
          };
        })
      },
      batchUpdate: async ({ requestBody }) => runRequest(async () => {
        const replies = [];
        for (const request of requestBody.requests) {
          if (request.addSheet) {
            const title = request.addSheet.properties.title;
            if (tabs.has(title)) throw new Error('Mock tab already exists.');
            const sheetId = nextSheetId++;
            tabs.set(title, { id: sheetId, rows: [] });
            replies.push({ addSheet: { properties: { sheetId, title } } });
          } else if (request.updateCells) {
            const { range, rows } = request.updateCells;
            const tab = findTabById(range.sheetId);
            if (!tab) throw new Error('Unknown mock sheet ID.');
            const row = rows[0].values;
            const identifier = failIfRequested(tab, row);
            tab.rows[range.startRowIndex] = row.slice();
            writes.push({ action: 'updated', sheetId: range.sheetId, identifier });
          } else if (request.appendCells) {
            const { sheetId, rows } = request.appendCells;
            const tab = findTabById(sheetId);
            if (!tab) throw new Error('Unknown mock sheet ID.');
            const row = rows[0].values;
            const identifier = failIfRequested(tab, row);
            tab.rows.push(row.slice());
            writes.push({ action: 'appended', sheetId, identifier });
          }
        }
        return { data: { replies } };
      })
    }
  };

  return {
    sheets,
    tabs,
    writes,
    get maxActiveRequests() {
      return maxActiveRequests;
    }
  };
}

function createMockNeon({ submissions = [], files = [], failFilesRead = false } = {}) {
  const queries = [];
  const sql = strings => {
    const query = strings.join(' ').replace(/\s+/g, ' ').trim();
    queries.push(query);
    if (query.includes('FROM submissions')) return Promise.resolve(submissions);
    if (query.includes('FROM submission_files')) {
      if (failFilesRead) return Promise.reject(new Error('Mock Neon file read failure.'));
      return Promise.resolve(files);
    }
    throw new Error('Unexpected non-read-only query.');
  };
  return { sql, queries };
}

function createReconciler(mockSheets, neon, options = {}) {
  return createGoogleSheetsReconciler({
    clientFactory: async () => ({
      sheets: mockSheets.sheets,
      spreadsheetId: settings.spreadsheetId,
      submissionsTab: settings.submissionsTab,
      filesTab: settings.filesTab
    }),
    sqlFactory: () => neon.sql,
    storageConfig: settings.storageConfig,
    ...options
  });
}

function seedCurrentRows(mockSheets, submission, files) {
  mockSheets.tabs.get(settings.submissionsTab).rows = [
    SUBMISSIONS_HEADERS.map(value => ({ userEnteredValue: { stringValue: value } })),
    mapSubmissionToRow(submission, files, settings.storageConfig).cells
  ];
  mockSheets.tabs.get(settings.filesTab).rows = [
    SUBMISSION_FILES_HEADERS.map(value => ({ userEnteredValue: { stringValue: value } })),
    ...files.map(file => mapSubmissionFileToRow(file, settings.storageConfig).cells)
  ];
}

test('inserts missing submission and file rows from read-only Neon datasets', async () => {
  const submission = makeSubmission();
  const files = [makeFile(901)];
  const mockSheets = createMockSheets();
  const neon = createMockNeon({ submissions: [submission], files });

  const report = await createReconciler(mockSheets, neon)();

  assert.equal(report.success, true);
  assert.deepEqual(report.submissions, {
    total: 1, appended: 1, updated: 0, unchanged: 0, failed: 0,
    existingRowsNotInNeon: 0, duplicateRows: 0
  });
  assert.deepEqual(report.files, {
    total: 1, appended: 1, updated: 0, unchanged: 0, failed: 0,
    existingRowsNotInNeon: 0, duplicateRows: 0
  });
  assert.equal(mockSheets.tabs.get(settings.submissionsTab).rows.length, 2);
  assert.equal(mockSheets.tabs.get(settings.filesTab).rows.length, 2);
  assert.equal(neon.queries.length, 2);
  assert.ok(neon.queries.every(query => query.startsWith('SELECT')));
});

test('updates outdated submission and file rows by their stable identifiers', async () => {
  const submission = makeSubmission({ full_name: 'Current Name' });
  const file = makeFile(902, { original_name: 'current.jpg' });
  const mockSheets = createMockSheets();
  seedCurrentRows(
    mockSheets,
    makeSubmission({ full_name: 'Old Name' }),
    [makeFile(902, { original_name: 'old.jpg' })]
  );
  const neon = createMockNeon({ submissions: [submission], files: [file] });

  const report = await createReconciler(mockSheets, neon)();

  assert.equal(report.success, true);
  assert.equal(report.submissions.updated, 1);
  assert.equal(report.files.updated, 1);
  assert.deepEqual(mockSheets.writes.map(write => write.action), ['updated', 'updated']);
  assert.equal(
    cellValue(mockSheets.tabs.get(settings.submissionsTab).rows[1][SUBMISSIONS_HEADERS.indexOf('full_name')]),
    'Current Name'
  );
  assert.equal(
    cellValue(mockSheets.tabs.get(settings.filesTab).rows[1][SUBMISSION_FILES_HEADERS.indexOf('original_name')]),
    'current.jpg'
  );
});

test('leaves matching submission and file rows untouched', async () => {
  const submission = makeSubmission();
  const files = [makeFile(903)];
  const mockSheets = createMockSheets();
  seedCurrentRows(mockSheets, submission, files);
  const neon = createMockNeon({ submissions: [submission], files });

  const report = await createReconciler(mockSheets, neon)();

  assert.equal(report.success, true);
  assert.equal(report.submissions.unchanged, 1);
  assert.equal(report.files.unchanged, 1);
  assert.deepEqual(mockSheets.writes, []);
});

test('handles empty Neon datasets without deleting existing spreadsheet rows', async () => {
  const mockSheets = createMockSheets();
  seedCurrentRows(mockSheets, makeSubmission(), [makeFile(904)]);
  const neon = createMockNeon();

  const report = await createReconciler(mockSheets, neon)();

  assert.equal(report.success, true);
  assert.equal(report.submissions.total, 0);
  assert.equal(report.files.total, 0);
  assert.equal(report.submissions.existingRowsNotInNeon, 1);
  assert.equal(report.files.existingRowsNotInNeon, 1);
  assert.deepEqual(mockSheets.writes, []);
  assert.equal(mockSheets.tabs.get(settings.submissionsTab).rows.length, 2);
  assert.equal(mockSheets.tabs.get(settings.filesTab).rows.length, 2);
});

test('reports a missing Submission Files tab as requiring setup when creation is disabled', async () => {
  const mockSheets = createMockSheets({ includeFilesTab: false });
  const neon = createMockNeon({
    submissions: [makeSubmission()],
    files: [makeFile(905)]
  });

  const report = await createReconciler(mockSheets, neon, {
    createMissingFilesTab: false
  })();

  assert.equal(report.success, false);
  assert.deepEqual(report.setupRequired, ['Submission Files']);
  assert.deepEqual(report.failures, [{
    operation: 'files-tab-setup-required',
    errorName: 'Error'
  }]);
  assert.equal(mockSheets.tabs.has(settings.filesTab), false);
  assert.equal(report.submissions.appended, 1);
});

test('can prepare the missing Submission Files tab through the mocked API', async () => {
  const mockSheets = createMockSheets({ includeFilesTab: false });
  const neon = createMockNeon({ files: [makeFile(906)] });

  const report = await createReconciler(mockSheets, neon)();

  assert.equal(report.success, true);
  assert.deepEqual(report.createdTabs, ['Submission Files']);
  assert.equal(mockSheets.tabs.get(settings.filesTab).rows.length, 2);
  assert.equal(mockSheets.tabs.get(settings.filesTab).rows[0].length, SUBMISSION_FILES_HEADERS.length);
});

test('continues reconciling other rows when one file row write fails', async () => {
  const firstFile = makeFile(907, { original_name: 'new-name.jpg' });
  const secondFile = makeFile(908);
  const mockSheets = createMockSheets({ failWriteIdentifiers: [907] });
  seedCurrentRows(
    mockSheets,
    makeSubmission(),
    [makeFile(907, { original_name: 'old-name.jpg' })]
  );
  const neon = createMockNeon({
    submissions: [makeSubmission()],
    files: [firstFile, secondFile]
  });

  const report = await createReconciler(mockSheets, neon)();

  assert.equal(report.success, false);
  assert.equal(report.submissions.updated, 1);
  assert.equal(report.files.failed, 1);
  assert.equal(report.files.appended, 1);
  assert.deepEqual(report.failures, [{ operation: 'files', errorName: 'Error' }]);
  assert.equal(mockSheets.tabs.get(settings.filesTab).rows.length, 3);
  assert.equal(cellValue(mockSheets.tabs.get(settings.filesTab).rows[2][0]), '908');
});

test('reports Sheets API failures without exposing error details', async () => {
  const mockSheets = createMockSheets({ failMetadata: true });
  const neon = createMockNeon({ submissions: [makeSubmission()] });

  const report = await createReconciler(mockSheets, neon)();

  assert.equal(report.success, false);
  assert.deepEqual(report.failures, [{ operation: 'spreadsheet-read', errorName: 'Error' }]);
  assert.equal(JSON.stringify(report).includes('Mock metadata failure'), false);
});

test('serializes reconciliation and normal sync writes through the shared writer queue', async () => {
  const mockSheets = createMockSheets({ delayMs: 2 });
  const submission = makeSubmission();
  const files = [];
  const neon = createMockNeon({ submissions: [submission], files });
  const reconcile = createReconciler(mockSheets, neon);
  const synchronize = createGoogleSheetsSynchronizer({
    clientFactory: async () => ({
      sheets: mockSheets.sheets,
      spreadsheetId: settings.spreadsheetId,
      submissionsTab: settings.submissionsTab,
      filesTab: settings.filesTab
    }),
    storageConfig: settings.storageConfig
  });

  const [reconcileReport, syncReport] = await Promise.all([
    reconcile(),
    synchronize({ submission, files })
  ]);

  assert.equal(reconcileReport.success, true);
  assert.equal(syncReport.success, true);
  assert.equal(mockSheets.tabs.get(settings.submissionsTab).rows.length, 2);
  assert.equal(mockSheets.maxActiveRequests, 1);
});
