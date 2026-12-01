'use strict';

const path = require('node:path');
const { google } = require('googleapis');

require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const GOOGLE_SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const DEFAULT_SPREADSHEET_ID = '1KnFYpR37NTzHDY2HVqaR3qj2JWwTD1-iYXEyYlXNzp4';
const DEFAULT_SUBMISSIONS_TAB = 'Submissions';
const DEFAULT_FILES_TAB = 'Submission Files';

function getGoogleSheetsSettings(env = process.env) {
  const settings = {
    spreadsheetId: env.ISO_ONBOARDING_GOOGLE_SHEETS_SPREADSHEET_ID?.trim() || DEFAULT_SPREADSHEET_ID,
    submissionsTab: env.ISO_ONBOARDING_GOOGLE_SHEETS_SUBMISSIONS_TAB?.trim() || DEFAULT_SUBMISSIONS_TAB,
    filesTab: env.ISO_ONBOARDING_GOOGLE_SHEETS_FILES_TAB?.trim() || DEFAULT_FILES_TAB
  };

  return settings;
}

function createGoogleSheetsClient({ env = process.env, googleApi = google } = {}) {
  const settings = getGoogleSheetsSettings(env);
  const authOptions = { scopes: [GOOGLE_SHEETS_SCOPE] };
  if (env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    authOptions.credentials = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  } else if (env.GOOGLE_APPLICATION_CREDENTIALS) {
    authOptions.keyFile = env.GOOGLE_APPLICATION_CREDENTIALS;
  }

  const auth = new googleApi.auth.GoogleAuth(authOptions);
  const sheets = googleApi.sheets({ version: 'v4', auth });

  return { ...settings, sheets };
}

module.exports = {
  GOOGLE_SHEETS_SCOPE,
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_SUBMISSIONS_TAB,
  DEFAULT_FILES_TAB,
  getGoogleSheetsSettings,
  createGoogleSheetsClient
};
