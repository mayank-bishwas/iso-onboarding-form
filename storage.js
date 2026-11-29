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

function buildPublicStorageUrl(endpoint, bucket, storageKey) {
  const endpointUrl = new URL(endpoint);
  if (endpointUrl.protocol !== 'https:') {
    throw new Error('Public storage endpoint must use HTTPS.');
  }
  if (endpointUrl.username || endpointUrl.password || endpointUrl.search || endpointUrl.hash) {
    throw new Error('Public storage endpoint must not contain credentials, query, or fragment.');
  }

  const basePath = endpointUrl.pathname.replace(/\/+$/, '');
  const encodePathSegment = segment => encodeURIComponent(segment)
    .replace(/[!'()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  const encodedKey = storageKey.split('/').map(encodePathSegment).join('/');

  return `${endpointUrl.origin}${basePath}/${encodePathSegment(bucket)}/${encodedKey}`;
}

module.exports = { createStorageClient, getStorageBucket, buildPublicStorageUrl };
