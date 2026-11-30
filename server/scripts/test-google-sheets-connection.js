'use strict';

const path = require('node:path');
const { google } = require('googleapis');
const fs = require('node:fs');

const { createGoogleSheetsClient } = require('../services/google-sheets');

async function testGoogleSheetsConnection() {
  try {
    const env = process.env;
    const credentialsPath = env.GOOGLE_APPLICATION_CREDENTIALS;
    
    if (credentialsPath) {
      if (!fs.existsSync(credentialsPath)) {
        throw new Error(`Credentials file not found at ${credentialsPath}`);
      }
      console.log(`Using credentials file: ${credentialsPath}`);
    } else {
      console.log('No explicit credentials file specified. Using Application Default Credentials.');
    }
    
    // Create Sheets client
    const { sheets } = createGoogleSheetsClient({ env });
    
    // Get spreadsheet metadata
    const response = await sheets.spreadsheets.get({
      spreadsheetId: process.env.ISO_ONBOARDING_GOOGLE_SHEETS_SPREADSHEET_ID,
      fields: 'properties(title),sheets.properties(title)'
    });
    
    const spreadsheet = response.data;
    const spreadsheetId = spreadsheet.spreadsheetId || env.ISO_ONBOARDING_GOOGLE_SHEETS_SPREADSHEET_ID;
    const title = spreadsheet.properties.title;
    const sheetList = spreadsheet.sheets;

    console.log(`✅ Authentication successful`);
    console.log(`📊 Spreadsheet ID: ${spreadsheetId}`);
    console.log(`📝 Spreadsheet Title: ${title}`);
    console.log('📄 Available tabs:');

    if (sheetList && Array.isArray(sheetList)) {
      sheetList.forEach(sheet => {
        const tabName = sheet.properties.title;
        const tabIndex = sheet.properties.sheetId;
        console.log(`  - ${tabName} (ID: ${tabIndex})`);
      });

      const submissionsTabExists = sheetList.some(sheet => sheet.properties.title === 'Submissions');
      const filesTabExists = sheetList.some(sheet => sheet.properties.title === 'Submission Files');

      console.log(`\n🔍 Verification:`);
      console.log(`✅ Submissions tab exists: ${submissionsTabExists}`);
      console.log(`✅ Submission Files tab exists: ${filesTabExists}`);

      if (!submissionsTabExists) {
        console.warn('⚠️  WARNING: "Submissions" tab not found. This may need to be created later.');
      }

      if (!filesTabExists) {
        console.warn('⚠️  WARNING: "Submission Files" tab not found. This may need to be created later.');
      }

      return {
        success: true,
        spreadsheetId,
        title,
        submissionsTabExists,
        filesTabExists,
        sheets: sheetList.map(sheet => ({
          title: sheet.properties.title,
          sheetId: sheet.properties.sheetId
        }))
      };
    } else {
      console.error('❌ No sheets found in spreadsheet response');
      process.exitCode = 1;
      return {
        success: false,
        error: 'No sheets found in spreadsheet response'
      };
    }

  } catch (error) {
    console.error(`❌ Google Sheets connection test failed: ${error.message}`);
    if (error.name === 'GoogleAuthError' || error.name === 'AuthError') {
      console.warn('💡 Suggested fix: Verify GOOGLE_APPLICATION_CREDENTIALS is set and the service account has access to the spreadsheet');
    }
    process.exitCode = 1;
    return {
      success: false,
      error: error.message,
      details: error
    };
  }
}

// Run the test
testGoogleSheetsConnection();