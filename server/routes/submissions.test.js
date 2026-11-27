'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { getOwnerPhotoUrls, flattenUploadedFiles } = require('./submissions');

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
      storageUrl: 'https://storage/owner.jpg',
      originalName: 'owner.jpg',
      fileType: 'JPEG',
      sizeBytes: 123,
      storageKey: 'draft/ownerPhotos/owner.jpg'
    },
    {
      fieldName: 'businessPhotos',
      storageUrl: 'https://storage/business.png',
      originalName: 'business.png',
      fileType: 'PNG',
      sizeBytes: 456,
      storageKey: 'draft/businessPhotos/business.png'
    }
  ]);
});
