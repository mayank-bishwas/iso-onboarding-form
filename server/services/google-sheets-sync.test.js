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
    submission_id: 'A101',
    merchant_id: 'MERCHANT101',
    submitted_at: '2026-11-30T00:00:00.000Z',
    contact_email: 'owner@example.test',
    full_name: 'Initial Name',
    personal_email: 'owner@example.test',
    personal_phone: '1234567890',
    business_name: 'Example Business',
    business_about: 'Business description',
    business_presence: 'Online',
    business_location: 'Somewhere',
    service_areas: 'Worldwide',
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
    submission_id: 'A101',
    merchant_id: 'MERCHANT101',
    field_name: 'ownerPhotos',
    original_name: `owner-${id}.jpg`,
    storage_key: `MERCHANT101/ownerPhotos/owner-${id}.jpg`,
    storage_url: 'https://old-format.example.test/old',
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
  if (Object.hasOwn(value, 'numberValue')) return String(value.numberValue);
  if (Object.hasOwn(value, 'formulaValue')) return value.formulaValue;
  return '';
}

function rowValues(row) {
  return row.map(cellValue);
}

function createMockSheets({ failFileIds = [], delayMs = 0, failMetadata = false } = {}) {
  const tabs = new Map([
    [settings.submissionsTab, { id: 11, rows: [] }],
    [settings.filesTab, { id: 12, rows: [] }]
  ]);
  const failedIds = new Set(failFileIds.map(String));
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
          if (!tab) throw new Error('Unknown tab.');
          if (range.endsWith('!1:1')) {
            return { data: { values: tab.rows[0] ? [rowValues(tab.rows[0])] : [] } };
          }
          return {
            data: {
              values: tab.rows.map(row => [cellValue(row[0])])
            }
          };
        })
      },
      batchUpdate: async ({ requestBody }) => runRequest(async () => {
        for (const request of requestBody.requests) {
          if (request.updateCells) {
            const { range, rows } = request.updateCells;
            const tab = [...tabs.values()].find(item => item.id === range.sheetId);
            if (!tab) throw new Error('Unknown sheet ID.');
            const rowIndex = range.startRowIndex;
            const incomingRow = rows[0].values;
            const fileIdentifier = String(cellValue(incomingRow[0]));
            if (tab.id === 12 && failedIds.has(fileIdentifier)) {
              failedIds.delete(fileIdentifier);
              throw new Error('Mock file row update failure.');
            }
            tab.rows[rowIndex] = incomingRow.slice();
          } else if (request.appendCells) {
            const { sheetId, rows } = request.appendCells;
            const tab = [...tabs.values()].find(item => item.id === sheetId);
            if (!tab) throw new Error('Unknown sheet ID.');
            const incomingRow = rows[0].values;
            const fileIdentifier = String(cellValue(incomingRow[0]));
            if (tab.id === 12 && failedIds.has(fileIdentifier)) {
              failedIds.delete(fileIdentifier);
              throw new Error('Mock file row append failure.');
            }
            tab.rows.push(incomingRow.slice());
          }
        }
        return { data: {} };
      })
    }
  };

  return {
    sheets,
    tabs,
    get maxActiveRequests() {
      return maxActiveRequests;
    }
  };
}

function makeSynchronizer(mock) {
  return createGoogleSheetsSynchronizer({
    clientFactory: async () => ({
      sheets: mock.sheets,
      spreadsheetId: settings.spreadsheetId,
      submissionsTab: settings.submissionsTab,
      filesTab: settings.filesTab
    }),
    storageConfig: settings.storageConfig
  });
}

function findCell(row, headers, name) {
  return row[headers.indexOf(name)];
}

test('appends a submission and its file metadata to the two configured tabs', async () => {
  const mock = createMockSheets();
  const synchronize = makeSynchronizer(mock);
  const submission = makeSubmission();
  const files = [makeFile(301)];

  const result = await synchronize({ submission, files });

  assert.deepEqual(result, {
    success: true,
    submissionAction: 'appended',
    files: { total: 1, appended: 1, updated: 0, failed: 0 },
    failures: []
  });
  const submissionRows = mock.tabs.get(settings.submissionsTab).rows;
  const fileRows = mock.tabs.get(settings.filesTab).rows;
  assert.equal(submissionRows.length, 2);
  assert.equal(rowValues(submissionRows[0]).length, SUBMISSIONS_HEADERS.length);
  assert.equal(cellValue(findCell(submissionRows[1], SUBMISSIONS_HEADERS, 'submission_id')), 'A101');
  assert.equal(fileRows.length, 2);
  assert.equal(rowValues(fileRows[0]).length, SUBMISSION_FILES_HEADERS.length);
  assert.equal(cellValue(findCell(fileRows[1], SUBMISSION_FILES_HEADERS, 'id')), '301');
  assert.match(
    findCell(fileRows[1], SUBMISSION_FILES_HEADERS, 'open_file').userEnteredValue.formulaValue,
    /HYPERLINK/
  );
});

test('updates existing submission and file rows instead of appending duplicates', async () => {
  const mock = createMockSheets();
  const submission = makeSubmission({ full_name: 'Updated Name' });
  const file = makeFile(302, { original_name: 'updated-owner.jpg' });
  mock.tabs.get(settings.submissionsTab).rows = [
    SUBMISSIONS_HEADERS.map(value => ({ userEnteredValue: { stringValue: value } })),
    mapSubmissionToRow(makeSubmission({ full_name: 'Old Name' }), [], settings.storageConfig).cells
  ];
  mock.tabs.get(settings.filesTab).rows = [
    SUBMISSION_FILES_HEADERS.map(value => ({ userEnteredValue: { stringValue: value } })),
    mapSubmissionFileToRow(makeFile(302, { original_name: 'old-owner.jpg' }), settings.storageConfig).cells
  ];
  const synchronize = makeSynchronizer(mock);

  const result = await synchronize({ submission, files: [file] });

  assert.equal(result.success, true);
  assert.equal(result.submissionAction, 'updated');
  assert.deepEqual(result.files, { total: 1, appended: 0, updated: 1, failed: 0 });
  assert.equal(mock.tabs.get(settings.submissionsTab).rows.length, 2);
  assert.equal(mock.tabs.get(settings.filesTab).rows.length, 2);
  assert.equal(
    cellValue(findCell(mock.tabs.get(settings.submissionsTab).rows[1], SUBMISSIONS_HEADERS, 'full_name')),
    'Updated Name'
  );
  assert.equal(
    cellValue(findCell(mock.tabs.get(settings.filesTab).rows[1], SUBMISSION_FILES_HEADERS, 'original_name')),
    'updated-owner.jpg'
  );
});

test('initializes the files tab headers and writes no file rows for an empty list', async () => {
  const mock = createMockSheets();
  const result = await makeSynchronizer(mock)({
    submission: makeSubmission(),
    files: []
  });

  assert.equal(result.success, true);
  assert.deepEqual(result.files, { total: 0, appended: 0, updated: 0, failed: 0 });
  const fileRows = mock.tabs.get(settings.filesTab).rows;
  assert.equal(fileRows.length, 1);
  assert.deepEqual(rowValues(fileRows[0]), SUBMISSION_FILES_HEADERS);
});

test('continues syncing other rows after an individual file write fails', async () => {
  const mock = createMockSheets({ failFileIds: [401] });
  const result = await makeSynchronizer(mock)({
    submission: makeSubmission(),
    files: [makeFile(401), makeFile(402)]
  });

  assert.equal(result.success, false);
  assert.equal(result.submissionAction, 'appended');
  assert.deepEqual(result.files, { total: 2, appended: 1, updated: 0, failed: 1 });
  assert.deepEqual(result.failures, [{ operation: 'files', errorName: 'Error', message: 'Mock file row append failure.' }]);
  const fileRows = mock.tabs.get(settings.filesTab).rows;
  assert.equal(fileRows.length, 2);
  assert.equal(cellValue(fileRows[1][0]), '402');
});

test('reports Google API failures without throwing from the sync stage', async () => {
  const mock = createMockSheets({ failMetadata: true });
  const result = await makeSynchronizer(mock)({
    submission: makeSubmission(),
    files: [makeFile(501)]
  });

  assert.equal(result.success, false);
  assert.deepEqual(result.failures, [{ operation: 'spreadsheet', errorName: 'Error', message: 'Mock metadata failure.' }]);
  assert.equal(result.files.failed, 1);
});

test('serializes simultaneous syncs and updates instead of duplicating a submission row', async () => {
  const mock = createMockSheets({ delayMs: 2 });
  const synchronize = makeSynchronizer(mock);

  const [first, second] = await Promise.all([
    synchronize({ submission: makeSubmission() }),
    synchronize({ submission: makeSubmission({ full_name: 'Second Sync' }) })
  ]);

  assert.equal(first.success, true);
  assert.equal(second.success, true);
  assert.deepEqual([first.submissionAction, second.submissionAction], ['appended', 'updated']);
  assert.equal(mock.tabs.get(settings.submissionsTab).rows.length, 2);
  assert.equal(mock.maxActiveRequests, 1);
});
