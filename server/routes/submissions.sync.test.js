'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const express = require('express');
const db = require('../../db');

let transactionCommitted = false;
let persistedSubmissionId;
const persistedSubmission = {
  merchant_id: 'PERSISTED-MERCHANT',
  contact_email: 'persisted@example.test',
  full_name: 'Persisted Merchant',
  personal_email: 'personal@example.test',
  personal_phone: '1234567890',
  business_name: 'Persisted Business',
  business_about: 'Business description',
  business_location: 'Somewhere',
  service_areas: 'Local',
  business_hours: 'Weekdays',
  business_phone: '1234567890',
  products_services: [],
  licences: [],
  submitted_by: 'business_owner_or_representative',
  submitted_at: new Date('2026-11-30T00:00:00.000Z')
};
const persistedFile = {
  id: 700,
  submission_id: 'A700',
  merchant_id: 'PERSISTED-MERCHANT',
  field_name: 'ownerPhotos',
  original_name: 'persisted.jpg',
  storage_key: 'PERSISTED-MERCHANT/ownerPhotos/persisted.jpg',
  storage_url: 'https://storage.example.test/onboarding-assets/PERSISTED-MERCHANT/ownerPhotos/persisted.jpg',
  mime_type: 'image/jpeg',
  file_type: 'JPEG',
  size_bytes: 64,
  uploaded_at: new Date('2026-11-30T00:00:00.000Z')
};
const sql = (strings, ...values) => {
  const query = strings.join(' ');
  if (query.includes('SELECT 1 FROM submissions WHERE merchant_id =')) return [];
  if (query.includes("SELECT nextval('submission_id_seq')")) return [{ nextval: 1 }];
  if (query.includes('SELECT * FROM submissions WHERE submission_id =')) {
    persistedSubmissionId = values[0];
    return [{ ...persistedSubmission, submission_id: persistedSubmissionId }];
  }
  if (query.includes('SELECT * FROM submission_files')) {
    return [{ ...persistedFile, submission_id: persistedSubmissionId }];
  }
  return [];
};
sql.transaction = async () => {
  transactionCommitted = true;
};
db.getSql = () => sql;

const { createSubmissionsRouter } = require('./submissions');

test('returns HTTP 201 when Google sync fails after Neon commit and syncs reloaded Neon rows', async () => {
  transactionCommitted = false;
  let syncInvocation;
  const loggedErrors = [];
  const originalConsoleError = console.error;
  console.error = (...args) => loggedErrors.push(args);

  const app = express();
  app.use(express.json());
  app.use('/api/submissions', createSubmissionsRouter({
    storageClientFactory: () => ({ destroy() {} }),
    storageBucketProvider: () => 'mock-bucket',
    synchronizeSubmission: async payload => {
      assert.equal(transactionCommitted, true);
      syncInvocation = payload;
      throw new Error('Sensitive details from a mock Sheets API error.');
    }
  }));
  const server = app.listen(0);

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/submissions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Request Merchant',
        email: 'request@example.test',
        personalEmail: 'personal@example.test',
        personalPhone: '1234567890',
        businessName: 'Request Business',
        businessAbout: 'Business description',
        businessLocation: 'Somewhere',
        serviceAreas: 'Local',
        businessHours: 'Weekdays',
        businessPhone: '1234567890'
      })
    });
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.success, true);
    assert.equal(body.data.submissionId, 'A001');
    assert.equal(syncInvocation.submission.full_name, 'Persisted Merchant');
    assert.equal(syncInvocation.submission.submission_id, 'A001');
    assert.equal(syncInvocation.files.length, 1);
    assert.equal(syncInvocation.files[0].id, 700);
    assert.equal(loggedErrors.length, 1);
    assert.equal(loggedErrors[0][0], 'Google Sheets synchronization failed after Neon persistence:');
    assert.deepEqual(loggedErrors[0][1], { errorName: 'Error' });
    assert.equal(JSON.stringify(loggedErrors).includes('Sensitive details'), false);
  } finally {
    console.error = originalConsoleError;
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
});
