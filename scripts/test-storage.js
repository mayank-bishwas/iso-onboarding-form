'use strict';

const { HeadBucketCommand } = require('@aws-sdk/client-s3');
const { createStorageClient, getStorageBucket } = require('../storage');

async function testStorageAccess() {
  let client;

  try {
    client = createStorageClient();
    await client.send(new HeadBucketCommand({ Bucket: getStorageBucket() }));
    console.log('Object storage bucket access verified.');
  } catch (error) {
    if (error?.name === 'StorageConfigurationError') {
      console.error(`Object storage configuration failed: ${error.message}`);
    } else {
      const errorType = /^[A-Za-z0-9_-]+$/.test(error?.name || '')
        ? error.name
        : 'UnknownError';
      console.error(`Object storage access failed (${errorType}). Check bucket access and connectivity.`);
    }
    process.exitCode = 1;
  } finally {
    client?.destroy();
  }
}

testStorageAccess();
