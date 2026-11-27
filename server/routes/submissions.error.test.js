'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const express = require('express');
const db = require('../../db');

let existingRows = [];
const sql = strings => {
  const query = strings.join(' ');
  if (query.includes('SELECT merchant_id, business_location FROM submissions')) return existingRows;
  if (query.includes('SELECT 1 FROM submissions WHERE merchant_id =')) return [];
  if (query.includes("SELECT nextval('submission_id_seq')")) return [{ nextval: 1 }];
  return [];
};
sql.transaction = async () => {
  throw new Error('Controlled transaction failure');
};
db.getSql = () => sql;

const { createSubmissionsRouter } = require('./submissions');

test('only confirms a previously persisted Merchant ID when submission saving fails', async () => {
  const app = express();
  app.use(express.json());
  app.use('/api/submissions', createSubmissionsRouter());
  const server = app.listen(0);
  const originalConsoleError = console.error;
  console.error = () => {};

  const payload = {
    fullName: 'Test User',
    email: 'test@example.com',
    personalEmail: 'person@example.com',
    personalPhone: '1234567890',
    businessName: 'Test Business',
    businessAbout: 'Test',
    businessLocation: 'Test address',
    serviceAreas: 'Local',
    businessHours: 'Daytime',
    businessPhone: '1234567890'
  };

  try {
    const endpoint = `http://127.0.0.1:${server.address().port}/api/submissions`;
    existingRows = [{
      merchant_id: '1TESTBUSINE281126',
      business_location: payload.businessLocation
    }];
    const existingIdResponse = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const existingIdBody = await existingIdResponse.json();

    assert.equal(existingIdResponse.status, 500);
    assert.deepEqual(existingIdBody.data, {
      merchantId: '1TESTBUSINE281126',
      merchantIdPersisted: true
    });

    existingRows = [];
    const generatedIdResponse = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const generatedIdBody = await generatedIdResponse.json();

    assert.equal(generatedIdResponse.status, 500);
    assert.equal(Object.hasOwn(generatedIdBody, 'data'), false);
  } finally {
    console.error = originalConsoleError;
    await new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
    });
  }
});
