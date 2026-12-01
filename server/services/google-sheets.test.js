'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  GOOGLE_SHEETS_SCOPE,
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_SUBMISSIONS_TAB,
  DEFAULT_FILES_TAB,
  createGoogleSheetsClient,
  getGoogleSheetsSettings
} = require('./google-sheets');

const validEnv = {
  ISO_ONBOARDING_GOOGLE_SHEETS_SPREADSHEET_ID: 'test-spreadsheet-id',
  ISO_ONBOARDING_GOOGLE_SHEETS_SUBMISSIONS_TAB: 'Submissions',
  ISO_ONBOARDING_GOOGLE_SHEETS_FILES_TAB: 'Submission Files'
};

test('uses the approved spreadsheet ID and tab names when environment overrides are absent', () => {
  assert.deepEqual(getGoogleSheetsSettings({}), {
    spreadsheetId: DEFAULT_SPREADSHEET_ID,
    submissionsTab: DEFAULT_SUBMISSIONS_TAB,
    filesTab: DEFAULT_FILES_TAB
  });
});

test('allows spreadsheet ID and approved tab names to be overridden by environment settings', () => {
  assert.deepEqual(getGoogleSheetsSettings(validEnv), {
    spreadsheetId: 'test-spreadsheet-id',
    submissionsTab: 'Submissions',
    filesTab: 'Submission Files'
  });
});

test('creates Sheets API client with spreadsheet scope and optional key-file path', () => {
  let authOptions;
  let sheetsOptions;
  const mockAuth = { mocked: true };
  const mockSheets = { spreadsheets: { values: {} } };
  const googleApi = {
    auth: {
      GoogleAuth: class {
        constructor(options) {
          authOptions = options;
          return mockAuth;
        }
      }
    },
    sheets(options) {
      sheetsOptions = options;
      return mockSheets;
    }
  };
  const config = createGoogleSheetsClient({
    env: { ...validEnv, GOOGLE_APPLICATION_CREDENTIALS: '/nonexistent/test-key.json' },
    googleApi
  });

  assert.deepEqual(authOptions, {
    scopes: [GOOGLE_SHEETS_SCOPE],
    keyFile: '/nonexistent/test-key.json'
  });
  assert.equal(sheetsOptions.version, 'v4');
  assert.equal(sheetsOptions.auth, mockAuth);
  assert.deepEqual(config, {
    spreadsheetId: 'test-spreadsheet-id',
    submissionsTab: 'Submissions',
    filesTab: 'Submission Files',
    sheets: mockSheets
  });
});

test('uses Application Default Credentials when no key-file path is configured', () => {
  let authOptions;
  const googleApi = {
    auth: {
      GoogleAuth: class {
        constructor(options) {
          authOptions = options;
          return {};
        }
      }
    },
    sheets: () => ({})
  };

  createGoogleSheetsClient({ env: validEnv, googleApi });

  assert.deepEqual(authOptions, { scopes: [GOOGLE_SHEETS_SCOPE] });
});

test('uses GOOGLE_SERVICE_ACCOUNT_JSON credentials when provided', () => {
  let authOptions;
  let sheetsOptions;
  const mockCredentials = { client_email: 'test@test.com', private_key: 'test-key' };
  const mockAuth = { mocked: true };
  const mockSheets = { spreadsheets: { values: {} } };
  const googleApi = {
    auth: {
      GoogleAuth: class {
        constructor(options) {
          authOptions = options;
          return mockAuth;
        }
      }
    },
    sheets(options) {
      sheetsOptions = options;
      return mockSheets;
    }
  };

  const config = createGoogleSheetsClient({
    env: { ...validEnv, GOOGLE_SERVICE_ACCOUNT_JSON: JSON.stringify(mockCredentials) },
    googleApi
  });

  assert.deepEqual(authOptions, {
    scopes: [GOOGLE_SHEETS_SCOPE],
    credentials: mockCredentials
  });
  assert.equal(sheetsOptions.version, 'v4');
  assert.equal(sheetsOptions.auth, mockAuth);
  assert.deepEqual(config, {
    spreadsheetId: 'test-spreadsheet-id',
    submissionsTab: 'Submissions',
    filesTab: 'Submission Files',
    sheets: mockSheets
  });
});
