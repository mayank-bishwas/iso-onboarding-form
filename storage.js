'use strict';

const path = require('node:path');
const { S3Client } = require('@aws-sdk/client-s3');

require('dotenv').config({ path: path.join(__dirname, '.env') });

class StorageConfigurationError extends Error {
  constructor(missingVariables) {
    super(`Missing required storage environment variable(s): ${missingVariables.join(', ')}.`);
    this.name = 'StorageConfigurationError';
  }
}

function getStorageSettings() {
  const settings = {
    endpoint: process.env.ISO_ONBOARDING_STORAGE_ENDPOINT,
    region: process.env.ISO_ONBOARDING_STORAGE_REGION,
    bucket: process.env.ISO_ONBOARDING_STORAGE_BUCKET,
    accessKey: process.env.ISO_ONBOARDING_STORAGE_ACCESS_KEY,
    secretKey: process.env.ISO_ONBOARDING_STORAGE_SECRET_KEY
  };
  const variableNames = {
    endpoint: 'ISO_ONBOARDING_STORAGE_ENDPOINT',
    region: 'ISO_ONBOARDING_STORAGE_REGION',
    bucket: 'ISO_ONBOARDING_STORAGE_BUCKET',
    accessKey: 'ISO_ONBOARDING_STORAGE_ACCESS_KEY',
    secretKey: 'ISO_ONBOARDING_STORAGE_SECRET_KEY'
  };
  const missingVariables = Object.entries(settings)
    .filter(([, value]) => !value || !value.trim())
    .map(([key]) => variableNames[key]);

  if (missingVariables.length) {
    throw new StorageConfigurationError(missingVariables);
  }

  return settings;
}

function createStorageClient() {
  const settings = getStorageSettings();
  return new S3Client({
    endpoint: settings.endpoint,
    region: settings.region,
    credentials: {
      accessKeyId: settings.accessKey,
      secretAccessKey: settings.secretKey
    },
    forcePathStyle: true
  });
}

function getStorageBucket() {
  return getStorageSettings().bucket;
}

module.exports = { createStorageClient, getStorageBucket };
