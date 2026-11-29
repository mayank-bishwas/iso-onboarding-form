'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { getOwnerPhotoUrls, flattenUploadedFiles, mapFieldNameToFolder } = require('./submissions');
const { validateSubmission } = require('../validators/submission');
const { buildPublicStorageUrl } = require('../../storage');

test('builds a path-style public URL and encodes each object key segment', () => {
  const url = buildPublicStorageUrl(
    'https://storage.example.test',
    'onboarding-assets',
    'M123/ownerPhotos/Satoshi & Co #1 (front).jpg'
  );

  assert.equal(
    url,
    'https://storage.example.test/onboarding-assets/M123/ownerPhotos/Satoshi%20%26%20Co%20%231%20%28front%29.jpg'
  );
});

test('maps successful owner photo URLs by upload slot order', () => {
  const uploadedFiles = {
    ownerPhotos: [
      {
        storageUrl: 'https://storage/owner-1.jpg',
        storageKey: 'draft/ownerPhotos/owner-1.jpg'
      },
      {
        error: 'upload failed',
        originalName: 'failed.jpg'
      },
      {
        storageUrl: 'https://storage/owner-2.jpg',
        storageKey: 'draft/ownerPhotos/owner-2.jpg'
      }
    ]
  };

  assert.deepEqual(getOwnerPhotoUrls(uploadedFiles), [
    'https://storage/owner-1.jpg',
    'https://storage/owner-2.jpg'
  ]);
});

test('flattens successful metadata from each uploaded field and excludes failures', () => {
  const uploadedFiles = {
    ownerPhotos: [{
      originalName: 'owner.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 123,
      storageUrl: 'https://storage/owner.jpg',
      storageKey: 'draft/ownerPhotos/owner.jpg'
    }],
    businessPhotos: [{
      originalName: 'business.png',
      mimeType: 'image/png',
      sizeBytes: 456,
      storageUrl: 'https://storage/business.png',
      storageKey: 'draft/businessPhotos/business.png'
    }, {
      originalName: 'failed.png',
      error: 'upload failed'
    }]
  };

  assert.deepEqual(flattenUploadedFiles(uploadedFiles), [
    {
      fieldName: 'ownerPhotos',
      mimeType: 'image/jpeg',
      storageUrl: 'https://storage/owner.jpg',
      originalName: 'owner.jpg',
      fileType: 'JPEG',
      sizeBytes: 123,
      storageKey: 'draft/ownerPhotos/owner.jpg'
    },
    {
      fieldName: 'businessPhotos',
      mimeType: 'image/png',
      storageUrl: 'https://storage/business.png',
      originalName: 'business.png',
      fileType: 'PNG',
      sizeBytes: 456,
      storageKey: 'draft/businessPhotos/business.png'
    }
  ]);
});

test('validator accepts frontend files property and extracts submissionFiles', () => {
  const mockReqBody = {
    fullName: 'Test User',
    email: 'test@example.com',
    personalEmail: 'person@example.com',
    personalPhone: '1234567890',
    businessName: 'Test Business',
    businessAbout: 'Test',
    businessLocation: 'Test address',
    serviceAreas: 'Local',
    businessHours: 'Daytime',
    businessPhone: '1234567890',
    // Frontend sends files under 'files' property
    files: {
      ownerPhotos: [
        {
          name: 'owner1.jpg',
          type: 'image/jpeg',
          size: 12345,
          data: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD',
          lastModified: Date.now(),
          slotIndex: 0
        }
      ],
      businessPhotos: [
        {
          name: 'business1.png',
          type: 'image/png',
          size: 23456,
          data: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJ',
          lastModified: Date.now(),
          slotIndex: 0
        }
      ]
    }
  };

  const result = validateSubmission(mockReqBody);

  assert.equal(result.success, true);
  assert.ok(result.data.submissionFiles);
  assert.ok(result.data.submissionFiles.ownerPhotos);
  assert.ok(result.data.submissionFiles.businessPhotos);
  assert.equal(result.data.submissionFiles.ownerPhotos.length, 1);
  assert.equal(result.data.submissionFiles.businessPhotos.length, 1);
  // Verify the file objects have the expected structure
  assert.equal(result.data.submissionFiles.ownerPhotos[0].originalName, 'owner1.jpg');
  assert.equal(result.data.submissionFiles.ownerPhotos[0].mimeType, 'image/jpeg');
  assert.equal(result.data.submissionFiles.ownerPhotos[0].sizeBytes, 12345);
  assert.ok(result.data.submissionFiles.ownerPhotos[0].data.startsWith('data:image/jpeg;base64,'));
});

test('flattenUploadedFiles preserves a real MIME type from the type property', () => {
  const uploadedFiles = [{
    field_name: 'ownerPhotos',
    type: 'image/png',
    data: 'data:image/png;base64,AAAA',
    storageUrl: 'https://storage/owner.png',
    storageKey: 'M1/ownerPhotos/owner.png',
    originalName: 'owner.png',
    sizeBytes: 42
  }];

  const [record] = flattenUploadedFiles(uploadedFiles);

  assert.equal(record.mimeType, 'image/png');
  assert.equal(record.fileType, 'PNG');
});

test('flattenUploadedFiles falls back to octet-stream when no MIME type is present', () => {
  const uploadedFiles = [{
    field_name: 'extraPhotos',
    storageUrl: 'https://storage/extra.bin',
    storageKey: 'M1/extraPhotos/extra.bin',
    originalName: 'extra.bin',
    sizeBytes: 7
  }];

  const [record] = flattenUploadedFiles(uploadedFiles);

  assert.equal(record.mimeType, 'application/octet-stream');
});

test('mapFieldNameToFolder maps zero-based product and licence fields', () => {
  assert.equal(mapFieldNameToFolder('ownerPhotos'), 'ownerPhotos');
  assert.equal(mapFieldNameToFolder('businessPhotos'), 'businessPhotos');
  assert.equal(mapFieldNameToFolder('extraPhotos'), 'extraPhotos');
  assert.equal(mapFieldNameToFolder('ps_images_0'), 'product1Photos');
  assert.equal(mapFieldNameToFolder('ps_images_1'), 'product2Photos');
  assert.equal(mapFieldNameToFolder('ps_images_2'), 'product3Photos');
  assert.equal(mapFieldNameToFolder('ps_images_8'), 'product9Photos');
  assert.equal(mapFieldNameToFolder('lic_attachment_0'), 'licence1Attachments');
  assert.equal(mapFieldNameToFolder('lic_attachment_5'), 'licence6Attachments');
  assert.equal(mapFieldNameToFolder('lic_attachment_8'), 'licence9Attachments');
  assert.equal(mapFieldNameToFolder('unmappedField'), 'unmappedField');
});
