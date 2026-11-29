'use strict';

const { buildPublicStorageUrl } = require('../../storage');

const SUBMISSIONS_HEADERS = Object.freeze([
  'submission_id',
  'merchant_id',
  'submitted_at',
  'contact_email',
  'full_name',
  'personal_email',
  'personal_phone',
  'owner_photo_1',
  'owner_photo_2',
  'business_name',
  'business_about',
  'business_presence',
  'business_location',
  'business_map_link',
  'service_areas',
  'business_hours',
  'business_phone',
  'business_email',
  'business_whatsapp',
  'other_contact',
  'business_photo_1',
  'business_photo_2',
  'business_photo_3',
  'business_photo_4',
  'website',
  'social_media',
  'marketplaces',
  'products_services',
  'licences',
  'story',
  'colour_preference',
  'favourite_brands',
  'reference_website',
  'extra_photo_1',
  'extra_photo_2',
  'extra_photo_3',
  'extra_photo_4',
  'submitted_by'
]);

const SUBMISSION_FILES_HEADERS = Object.freeze([
  'id',
  'submission_id',
  'merchant_id',
  'field_name',
  'original_name',
  'storage_key',
  'storage_url',
  'mime_type',
  'file_type',
  'size_bytes',
  'uploaded_at',
  'open_file'
]);

const PHOTO_COLUMNS = Object.freeze([
  { column: 'owner_photo_1', fieldName: 'ownerPhotos', index: 0 },
  { column: 'owner_photo_2', fieldName: 'ownerPhotos', index: 1 },
  { column: 'business_photo_1', fieldName: 'businessPhotos', index: 0 },
  { column: 'business_photo_2', fieldName: 'businessPhotos', index: 1 },
  { column: 'business_photo_3', fieldName: 'businessPhotos', index: 2 },
  { column: 'business_photo_4', fieldName: 'businessPhotos', index: 3 },
  { column: 'extra_photo_1', fieldName: 'extraPhotos', index: 0 },
  { column: 'extra_photo_2', fieldName: 'extraPhotos', index: 1 },
  { column: 'extra_photo_3', fieldName: 'extraPhotos', index: 2 },
  { column: 'extra_photo_4', fieldName: 'extraPhotos', index: 3 }
]);

function compareText(left, right) {
  const leftText = String(left ?? '');
  const rightText = String(right ?? '');
  return leftText < rightText ? -1 : leftText > rightText ? 1 : 0;
}

function compareFileIds(left, right) {
  const leftId = left.id == null ? null : String(left.id);
  const rightId = right.id == null ? null : String(right.id);
  if (leftId !== null && rightId !== null && /^\d+$/.test(leftId) && /^\d+$/.test(rightId)) {
    const leftBigInt = BigInt(leftId);
    const rightBigInt = BigInt(rightId);
    if (leftBigInt !== rightBigInt) return leftBigInt < rightBigInt ? -1 : 1;
  } else {
    const idOrder = compareText(leftId, rightId);
    if (idOrder) return idOrder;
  }

  return compareText(
    `${left.uploaded_at ?? ''}\u0000${left.storage_key ?? ''}\u0000${left.original_name ?? ''}`,
    `${right.uploaded_at ?? ''}\u0000${right.storage_key ?? ''}\u0000${right.original_name ?? ''}`
  );
}

function makeStringCell(value) {
  if (value === null || value === undefined) {
    return { userEnteredValue: { stringValue: '' } };
  }

  const stringValue = value instanceof Date ? value.toISOString() : String(value);
  return { userEnteredValue: { stringValue } };
}

function makeSizeCell(value) {
  if (value === null || value === undefined || value === '') {
    return makeStringCell('');
  }

  const numericValue = Number(value);
  if (Number.isSafeInteger(numericValue)) {
    return { userEnteredValue: { numberValue: numericValue } };
  }
  return makeStringCell(value);
}

function makeFormulaCell(formula) {
  return { userEnteredValue: { formulaValue: formula } };
}

function escapeFormulaText(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/"/g, '""');
}

function makeFileLinkFormula(url, originalName) {
  return `=HYPERLINK("${escapeFormulaText(url)}","${escapeFormulaText(originalName || 'Open file')}")`;
}

function canonicalFileUrl(file, storageConfig) {
  if (!file.storage_key) {
    throw new TypeError('submission_files.storage_key is required to build a public file URL.');
  }
  if (!storageConfig?.endpoint || !storageConfig?.bucket) {
    throw new TypeError('Storage endpoint and bucket are required to build a public file URL.');
  }

  return buildPublicStorageUrl(
    storageConfig.endpoint,
    storageConfig.bucket,
    file.storage_key
  );
}

function parseJsonRecords(value, columnName) {
  if (value === null || value === undefined) return null;

  let records = value;
  if (typeof records === 'string') {
    try {
      records = JSON.parse(records);
    } catch {
      throw new TypeError(`${columnName} must contain a JSON array.`);
    }
  }
  if (!Array.isArray(records)) {
    throw new TypeError(`${columnName} must contain a JSON array.`);
  }

  return records.map((record, index) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      throw new TypeError(`${columnName}[${index}] must be an object.`);
    }
    return record;
  });
}

function serializeProductServices(value) {
  const records = parseJsonRecords(value, 'products_services');
  if (records === null) return '';

  return JSON.stringify(records.map(record => ({
    type: record.type ?? null,
    description: record.description ?? null
  })));
}

function serializeLicences(value) {
  const records = parseJsonRecords(value, 'licences');
  if (records === null) return '';

  return JSON.stringify(records.map(record => ({
    description: record.description ?? null
  })));
}

function makeRow(headers, cells) {
  if (headers.length !== cells.length) {
    throw new Error('Mapped row length does not match its header count.');
  }
  return { headers, cells };
}

function mapSubmissionToRow(submission, fileRecords = [], storageConfig = {}) {
  if (!submission || typeof submission !== 'object' || Array.isArray(submission)) {
    throw new TypeError('A persisted submission object is required.');
  }
  if (!Array.isArray(fileRecords)) {
    throw new TypeError('Submission file records must be an array.');
  }

  const submissionId = submission.submission_id;
  const submissionFiles = fileRecords
    .filter(file => file?.submission_id === submissionId)
    .slice()
    .sort(compareFileIds);
  const filesByField = new Map();
  for (const file of submissionFiles) {
    if (!filesByField.has(file.field_name)) filesByField.set(file.field_name, []);
    filesByField.get(file.field_name).push(file);
  }

  const photoCells = new Map();
  for (const photo of PHOTO_COLUMNS) {
    const file = filesByField.get(photo.fieldName)?.[photo.index];
    photoCells.set(
      photo.column,
      file
        ? makeFormulaCell(makeFileLinkFormula(
          canonicalFileUrl(file, storageConfig),
          file.original_name
        ))
        : makeStringCell('')
    );
  }

  const values = {
    submission_id: submission.submission_id,
    merchant_id: submission.merchant_id,
    submitted_at: submission.submitted_at,
    contact_email: submission.contact_email,
    full_name: submission.full_name,
    personal_email: submission.personal_email,
    personal_phone: submission.personal_phone,
    owner_photo_1: photoCells.get('owner_photo_1'),
    owner_photo_2: photoCells.get('owner_photo_2'),
    business_name: submission.business_name,
    business_about: submission.business_about,
    business_presence: submission.business_presence,
    business_location: submission.business_location,
    business_map_link: submission.business_map_link,
    service_areas: submission.service_areas,
    business_hours: submission.business_hours,
    business_phone: submission.business_phone,
    business_email: submission.business_email,
    business_whatsapp: submission.business_whatsapp,
    other_contact: submission.other_contact,
    business_photo_1: photoCells.get('business_photo_1'),
    business_photo_2: photoCells.get('business_photo_2'),
    business_photo_3: photoCells.get('business_photo_3'),
    business_photo_4: photoCells.get('business_photo_4'),
    website: submission.website,
    social_media: submission.social_media,
    marketplaces: submission.marketplaces,
    products_services: serializeProductServices(submission.products_services),
    licences: serializeLicences(submission.licences),
    story: submission.story,
    colour_preference: submission.colour_preference,
    favourite_brands: submission.favourite_brands,
    reference_website: submission.reference_website,
    extra_photo_1: photoCells.get('extra_photo_1'),
    extra_photo_2: photoCells.get('extra_photo_2'),
    extra_photo_3: photoCells.get('extra_photo_3'),
    extra_photo_4: photoCells.get('extra_photo_4'),
    submitted_by: submission.submitted_by
  };

  const cells = SUBMISSIONS_HEADERS.map(header => {
    const value = values[header];
    return value && typeof value === 'object' && value.userEnteredValue
      ? value
      : makeStringCell(value);
  });
  return makeRow(SUBMISSIONS_HEADERS, cells);
}

function mapSubmissionFileToRow(file, storageConfig = {}) {
  if (!file || typeof file !== 'object' || Array.isArray(file)) {
    throw new TypeError('A persisted submission file object is required.');
  }

  const storageUrl = canonicalFileUrl(file, storageConfig);
  const values = {
    id: makeStringCell(file.id),
    submission_id: makeStringCell(file.submission_id),
    merchant_id: makeStringCell(file.merchant_id),
    field_name: makeStringCell(file.field_name),
    original_name: makeStringCell(file.original_name),
    storage_key: makeStringCell(file.storage_key),
    storage_url: makeStringCell(storageUrl),
    mime_type: makeStringCell(file.mime_type),
    file_type: makeStringCell(file.file_type),
    size_bytes: makeSizeCell(file.size_bytes),
    uploaded_at: makeStringCell(file.uploaded_at),
    open_file: makeFormulaCell(makeFileLinkFormula(storageUrl, file.original_name))
  };

  return makeRow(
    SUBMISSION_FILES_HEADERS,
    SUBMISSION_FILES_HEADERS.map(header => values[header])
  );
}

function mapSubmissionFilesToRows(fileRecords, storageConfig = {}) {
  if (!Array.isArray(fileRecords)) {
    throw new TypeError('Submission file records must be an array.');
  }

  return fileRecords
    .slice()
    .sort((left, right) => (
      compareText(left.submission_id, right.submission_id)
      || compareFileIds(left, right)
    ))
    .map(file => mapSubmissionFileToRow(file, storageConfig));
}

module.exports = {
  SUBMISSIONS_HEADERS,
  SUBMISSION_FILES_HEADERS,
  mapSubmissionToRow,
  mapSubmissionFileToRow,
  mapSubmissionFilesToRows
};
