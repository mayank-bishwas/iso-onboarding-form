'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  SUBMISSIONS_HEADERS,
  SUBMISSION_FILES_HEADERS,
  mapSubmissionToRow,
  mapSubmissionFileToRow,
  mapSubmissionFilesToRows
} = require('./submission-sheet-mapper');

const storageConfig = {
  endpoint: 'https://storage.example.test',
  bucket: 'onboarding-assets'
};

function getCell(row, header) {
  return row.cells[row.headers.indexOf(header)].userEnteredValue;
}

function makeFile(id, fieldName, originalName, storageKey, overrides = {}) {
  return {
    id,
    submission_id: 'A001',
    merchant_id: '1TESTBUSIN301126',
    field_name: fieldName,
    original_name: originalName,
    storage_key: storageKey,
    storage_url: `https://old-format.example.test/${storageKey}`,
    mime_type: 'image/jpeg',
    file_type: 'JPEG',
    size_bytes: 123,
    uploaded_at: '2026-11-30T00:00:00.000Z',
    ...overrides
  };
}

function makeSubmission(overrides = {}) {
  return {
    submission_id: 'A001',
    merchant_id: '1TESTBUSIN301126',
    submitted_at: '2026-11-30T00:00:00.000Z',
    contact_email: 'contact@example.test',
    full_name: 'Test Merchant',
    personal_email: 'personal@example.test',
    personal_phone: '+91 1111111111',
    business_name: 'Example Shop',
    business_about: 'A sample business',
    business_presence: 'Online-only business',
    business_location: 'Somewhere',
    business_map_link: 'https://maps.example.test/shop',
    service_areas: 'Worldwide',
    business_hours: '24/7',
    business_phone: '+91 2222222222',
    business_email: 'shop@example.test',
    business_whatsapp: '+91 3333333333',
    other_contact: 'Contact form',
    website: 'https://shop.example.test',
    social_media: 'Instagram: https://social.example.test/shop',
    marketplaces: 'Marketplace: https://market.example.test/shop',
    products_services: [
      {
        type: 'product',
        description: 'Sample product',
        images: [{ name: 'image.jpg', data: 'data:image/jpeg;base64,SECRETBASE64' }]
      },
      {
        type: 'service',
        description: 'Sample service',
        images: []
      }
    ],
    licences: [{
      description: 'Business registration',
      attachment: { data: 'data:application/pdf;base64,SECRETBASE64' },
      attachments: [{ data: 'data:application/pdf;base64,SECRETBASE64' }]
    }],
    story: 'A business story',
    colour_preference: 'Blue and gold',
    favourite_brands: 'Example Brand',
    reference_website: 'https://reference.example.test',
    submitted_by: 'business_owner_or_representative',
    ...overrides
  };
}

test('maps all 38 submission columns in the approved form sequence', () => {
  const expectedHeaders = [
    'submission_id', 'merchant_id', 'submitted_at', 'contact_email',
    'full_name', 'personal_email', 'personal_phone', 'owner_photo_1', 'owner_photo_2',
    'business_name', 'business_about', 'business_presence', 'business_location', 'business_map_link',
    'service_areas', 'business_hours', 'business_phone', 'business_email', 'business_whatsapp', 'other_contact',
    'business_photo_1', 'business_photo_2', 'business_photo_3', 'business_photo_4',
    'website', 'social_media', 'marketplaces', 'products_services', 'licences',
    'story', 'colour_preference', 'favourite_brands', 'reference_website',
    'extra_photo_1', 'extra_photo_2', 'extra_photo_3', 'extra_photo_4', 'submitted_by'
  ];
  assert.deepEqual(SUBMISSIONS_HEADERS, expectedHeaders);

  const fileRecords = [
    makeFile(1, 'ownerPhotos', 'owner-1.jpg', '1TESTBUSIN301126/ownerPhotos/owner-1.jpg'),
    makeFile(2, 'ownerPhotos', 'owner-2.jpg', '1TESTBUSIN301126/ownerPhotos/owner-2.jpg'),
    makeFile(3, 'businessPhotos', 'business-1.jpg', '1TESTBUSIN301126/businessPhotos/business-1.jpg'),
    makeFile(4, 'businessPhotos', 'business-2.jpg', '1TESTBUSIN301126/businessPhotos/business-2.jpg'),
    makeFile(5, 'businessPhotos', 'business-3.jpg', '1TESTBUSIN301126/businessPhotos/business-3.jpg'),
    makeFile(6, 'businessPhotos', 'business-4.jpg', '1TESTBUSIN301126/businessPhotos/business-4.jpg'),
    makeFile(7, 'extraPhotos', 'extra-1.jpg', '1TESTBUSIN301126/extraPhotos/extra-1.jpg'),
    makeFile(8, 'extraPhotos', 'extra-2.jpg', '1TESTBUSIN301126/extraPhotos/extra-2.jpg'),
    makeFile(9, 'extraPhotos', 'extra-3.jpg', '1TESTBUSIN301126/extraPhotos/extra-3.jpg'),
    makeFile(10, 'extraPhotos', 'extra-4.jpg', '1TESTBUSIN301126/extraPhotos/extra-4.jpg')
  ];
  const row = mapSubmissionToRow(makeSubmission(), fileRecords, storageConfig);

  assert.equal(row.headers.length, 38);
  assert.equal(row.cells.length, 38);
  assert.deepEqual(row.headers, expectedHeaders);
  assert.equal(getCell(row, 'submission_id').stringValue, 'A001');
  assert.equal(getCell(row, 'merchant_id').stringValue, '1TESTBUSIN301126');
  assert.equal(getCell(row, 'submitted_at').stringValue, '2026-11-30T00:00:00.000Z');
  assert.equal(getCell(row, 'contact_email').stringValue, 'contact@example.test');
  assert.equal(getCell(row, 'full_name').stringValue, 'Test Merchant');
  assert.equal(getCell(row, 'personal_email').stringValue, 'personal@example.test');
  assert.equal(getCell(row, 'personal_phone').stringValue, '+91 1111111111');
  assert.match(getCell(row, 'owner_photo_1').formulaValue, /ownerPhotos\/owner-1\.jpg/);
  assert.match(getCell(row, 'owner_photo_2').formulaValue, /ownerPhotos\/owner-2\.jpg/);
  assert.equal(getCell(row, 'business_name').stringValue, 'Example Shop');
  assert.equal(getCell(row, 'business_about').stringValue, 'A sample business');
  assert.equal(getCell(row, 'business_presence').stringValue, 'Online-only business');
  assert.equal(getCell(row, 'business_location').stringValue, 'Somewhere');
  assert.equal(getCell(row, 'business_map_link').stringValue, 'https://maps.example.test/shop');
  assert.equal(getCell(row, 'service_areas').stringValue, 'Worldwide');
  assert.equal(getCell(row, 'business_hours').stringValue, '24/7');
  assert.equal(getCell(row, 'business_phone').stringValue, '+91 2222222222');
  assert.equal(getCell(row, 'business_email').stringValue, 'shop@example.test');
  assert.equal(getCell(row, 'business_whatsapp').stringValue, '+91 3333333333');
  assert.equal(getCell(row, 'other_contact').stringValue, 'Contact form');
  for (let index = 1; index <= 4; index++) {
    assert.match(getCell(row, `business_photo_${index}`).formulaValue, new RegExp(`business-${index}\\.jpg`));
    assert.match(getCell(row, `extra_photo_${index}`).formulaValue, new RegExp(`extra-${index}\\.jpg`));
  }
  assert.equal(getCell(row, 'website').stringValue, 'https://shop.example.test');
  assert.equal(getCell(row, 'social_media').stringValue, 'Instagram: https://social.example.test/shop');
  assert.equal(getCell(row, 'marketplaces').stringValue, 'Marketplace: https://market.example.test/shop');
  assert.equal(getCell(row, 'story').stringValue, 'A business story');
  assert.equal(getCell(row, 'colour_preference').stringValue, 'Blue and gold');
  assert.equal(getCell(row, 'favourite_brands').stringValue, 'Example Brand');
  assert.equal(getCell(row, 'reference_website').stringValue, 'https://reference.example.test');
  assert.equal(getCell(row, 'submitted_by').stringValue, 'business_owner_or_representative');
});

test('strips product image and licence attachment data while retaining text fields', () => {
  const row = mapSubmissionToRow(makeSubmission(), [], storageConfig);
  const productsServices = JSON.parse(getCell(row, 'products_services').stringValue);
  const licences = JSON.parse(getCell(row, 'licences').stringValue);

  assert.deepEqual(productsServices, [
    { type: 'product', description: 'Sample product' },
    { type: 'service', description: 'Sample service' }
  ]);
  assert.deepEqual(licences, [{ description: 'Business registration' }]);
  assert.doesNotMatch(JSON.stringify(productsServices), /SECRETBASE64|images/);
  assert.doesNotMatch(JSON.stringify(licences), /SECRETBASE64|attachment/);
});

test('maps all file metadata columns and derives clickable canonical URL from storage_key', () => {
  const file = makeFile(
    21,
    'product1Photos',
    'Satoshi & Co #1 (front).jpg',
    '1TESTBUSIN301126/product1Photos/Satoshi & Co #1 (front).jpg'
  );
  const row = mapSubmissionFileToRow(file, storageConfig);

  assert.deepEqual(SUBMISSION_FILES_HEADERS, [
    'id', 'submission_id', 'merchant_id', 'field_name', 'original_name',
    'storage_key', 'storage_url', 'mime_type', 'file_type', 'size_bytes',
    'uploaded_at', 'open_file'
  ]);
  assert.equal(row.headers.length, 12);
  assert.equal(row.cells.length, 12);
  assert.equal(getCell(row, 'id').stringValue, '21');
  assert.equal(getCell(row, 'submission_id').stringValue, 'A001');
  assert.equal(getCell(row, 'merchant_id').stringValue, '1TESTBUSIN301126');
  assert.equal(getCell(row, 'field_name').stringValue, 'product1Photos');
  assert.equal(getCell(row, 'original_name').stringValue, 'Satoshi & Co #1 (front).jpg');
  assert.equal(getCell(row, 'storage_key').stringValue, file.storage_key);
  assert.equal(
    getCell(row, 'storage_url').stringValue,
    'https://storage.example.test/onboarding-assets/1TESTBUSIN301126/product1Photos/Satoshi%20%26%20Co%20%231%20%28front%29.jpg'
  );
  assert.equal(getCell(row, 'mime_type').stringValue, 'image/jpeg');
  assert.equal(getCell(row, 'file_type').stringValue, 'JPEG');
  assert.equal(getCell(row, 'size_bytes').numberValue, 123);
  assert.equal(getCell(row, 'uploaded_at').stringValue, file.uploaded_at);
  assert.equal(
    getCell(row, 'open_file').formulaValue,
    '=HYPERLINK("https://storage.example.test/onboarding-assets/1TESTBUSIN301126/product1Photos/Satoshi%20%26%20Co%20%231%20%28front%29.jpg","Satoshi & Co #1 (front).jpg")'
  );
  assert.doesNotMatch(getCell(row, 'open_file').formulaValue, /old-format/);
});

test('keeps multiple file rows deterministic and ordered by stable file ID', () => {
  const files = [
    makeFile(3, 'ownerPhotos', 'third.jpg', 'm/ownerPhotos/third.jpg'),
    makeFile(1, 'ownerPhotos', 'first.jpg', 'm/ownerPhotos/first.jpg'),
    makeFile(2, 'ownerPhotos', 'second.jpg', 'm/ownerPhotos/second.jpg')
  ];

  const rows = mapSubmissionFilesToRows(files, storageConfig);

  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map(row => getCell(row, 'id').stringValue), ['1', '2', '3']);
  assert.deepEqual(rows.map(row => getCell(row, 'original_name').stringValue), [
    'first.jpg', 'second.jpg', 'third.jpg'
  ]);
  assert.deepEqual(
    mapSubmissionFilesToRows(files.slice().reverse(), storageConfig),
    rows
  );
});

test('uses canonical file links in photo slots and orders same-field files by ID', () => {
  const files = [
    makeFile(2, 'ownerPhotos', 'owner-second.jpg', 'm/ownerPhotos/owner-second.jpg'),
    makeFile(1, 'ownerPhotos', 'owner-first.jpg', 'm/ownerPhotos/owner-first.jpg')
  ];
  const row = mapSubmissionToRow(makeSubmission(), files, storageConfig);

  assert.equal(
    getCell(row, 'owner_photo_1').formulaValue,
    '=HYPERLINK("https://storage.example.test/onboarding-assets/m/ownerPhotos/owner-first.jpg","owner-first.jpg")'
  );
  assert.equal(
    getCell(row, 'owner_photo_2').formulaValue,
    '=HYPERLINK("https://storage.example.test/onboarding-assets/m/ownerPhotos/owner-second.jpg","owner-second.jpg")'
  );
});

test('keeps user text beginning with equals as a literal string cell', () => {
  const row = mapSubmissionToRow(makeSubmission({
    full_name: '=HYPERLINK("https://example.test","not a formula")'
  }), [], storageConfig);
  const cell = getCell(row, 'full_name');

  assert.equal(cell.stringValue, '=HYPERLINK("https://example.test","not a formula")');
  assert.equal(Object.hasOwn(cell, 'formulaValue'), false);
});

test('preserves empty optional values as blank cells', () => {
  const row = mapSubmissionToRow(makeSubmission({
    business_email: null,
    business_map_link: undefined,
    products_services: null,
    licences: null,
    story: ''
  }));

  assert.equal(getCell(row, 'business_email').stringValue, '');
  assert.equal(getCell(row, 'business_map_link').stringValue, '');
  assert.equal(getCell(row, 'products_services').stringValue, '');
  assert.equal(getCell(row, 'licences').stringValue, '');
  assert.equal(getCell(row, 'story').stringValue, '');
  assert.equal(getCell(row, 'owner_photo_1').stringValue, '');
});

test('escapes filename quotes in generated hyperlink formulas', () => {
  const row = mapSubmissionFileToRow(makeFile(
    5,
    'extraPhotos',
    'name"),HYPERLINK("https://evil.test","bad").pdf',
    'm/extraPhotos/name"),HYPERLINK("https://evil.test","bad").pdf'
  ), storageConfig);

  assert.equal(
    getCell(row, 'open_file').formulaValue,
    '=HYPERLINK("https://storage.example.test/onboarding-assets/m/extraPhotos/name%22%29%2CHYPERLINK%28%22https%3A//evil.test%22%2C%22bad%22%29.pdf","name""),HYPERLINK(""https://evil.test"",""bad"").pdf")'
  );
});
