'use strict';

const {
  toBase36,
  toSubmissionId,
  normalizeBusinessName,
  normalizeBusinessLocation,
  generateMerchantId,
  validateSubmissionId,
  validateMerchantId
} = require('./id-generator');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    console.log(`✓ ${message}`);
    passed++;
  } else {
    console.error(`✗ ${message}`);
    failed++;
  }
}

function assertThrows(fn, message) {
  try {
    fn();
    console.error(`✗ ${message} (expected to throw)`);
    failed++;
  } catch (e) {
    console.log(`✓ ${message}`);
    passed++;
  }
}

// ---- toBase36 tests ----
assert(toBase36(1) === '001', 'toBase36(1) === 001');
assert(toBase36(2) === '002', 'toBase36(2) === 002');
assert(toBase36(9) === '009', 'toBase36(9) === 009');
assert(toBase36(10) === '00A', 'toBase36(10) === 00A');
assert(toBase36(35) === '00Z', 'toBase36(35) === 00Z');
assert(toBase36(36) === '010', 'toBase36(36) === 010');
assert(toBase36(46655) === 'ZZZ', 'toBase36(46655) === ZZZ');
assertThrows(() => toBase36(0), 'toBase36(0) throws');
assertThrows(() => toBase36(46656), 'toBase36(46656) throws');

// ---- toSubmissionId tests ----
assert(toSubmissionId(1) === 'A001', 'toSubmissionId(1) === A001');
assert(toSubmissionId(10) === 'A00A', 'toSubmissionId(10) === A00A');
assert(toSubmissionId(35) === 'A00Z', 'toSubmissionId(35) === A00Z');
assert(toSubmissionId(36) === 'A010', 'toSubmissionId(36) === A010');
assert(toSubmissionId(46655) === 'AZZZ', 'toSubmissionId(46655) === AZZZ');

// ---- normalizeBusinessName tests ----
assert(normalizeBusinessName('Shahi Meva') === 'SHAHIMEVA#', 'normalizeBusinessName(Shahi Meva) === SHAHIMEVA#');
assert(normalizeBusinessName("John's Cafe") === 'JOHNSCAFE#', 'normalizeBusinessName removes punctuation');
assert(normalizeBusinessName('shahimeva') === 'SHAHIMEVA#', 'normalizeBusinessName(shahimeva) === SHAHIMEVA#');
assert(normalizeBusinessName('Cafe') === 'CAFE######', 'normalizeBusinessName(Cafe) === CAFE######');
assert(normalizeBusinessName('VeryLongBusinessNameHere') === 'VERYLONGBU', 'normalizeBusinessName(VeryLongBusinessNameHere) === VERYLONGBU');

// ---- normalizeBusinessLocation tests ----
assert(normalizeBusinessLocation('Mumbai, India') === 'MUMBAIINDI', 'normalizeBusinessLocation(Mumbai, India) === MUMBAIINDI');

// ---- generateMerchantId tests ----
const id1 = generateMerchantId('Shahi Meva', '2025-11-26');
assert(id1 === '1SHAHIMEVA#261125', `generateMerchantId(Shahi Meva, 2025-11-26) === 1SHAHIMEVA#261125 (got ${id1})`);

const id2 = generateMerchantId('Shahi Meva', '2025-11-26', 2);
assert(id2 === '2SHAHIMEVA#261125', `generateMerchantId(Shahi Meva, 2025-11-26, 2) === 2SHAHIMEVA#261125 (got ${id2})`);

const id3 = generateMerchantId('Shahi Meva', '2025-11-26');
assert(id3.includes('SHAHIMEVA'), 'generateMerchantId contains normalized name');

// ---- validateSubmissionId tests ----
assert(validateSubmissionId('A001') === true, 'validateSubmissionId(A001) === true');
assert(validateSubmissionId('A00A') === true, 'validateSubmissionId(A00A) === true');
assert(validateSubmissionId('AZZZ') === true, 'validateSubmissionId(AZZZ) === true');
assert(validateSubmissionId('A01') === false, 'validateSubmissionId(A01) === false');
assert(validateSubmissionId('B001') === false, 'validateSubmissionId(B001) === false');
assert(validateSubmissionId('A00') === false, 'validateSubmissionId(A00) === false');
assert(validateSubmissionId('A0000') === false, 'validateSubmissionId(A0000) === false');

// ---- validateMerchantId tests ----
assert(validateMerchantId('1SHAHIMEVA#261126') === true, 'validateMerchantId(1SHAHIMEVA#261126) === true');
assert(validateMerchantId('2CAFE######261126') === true, 'validateMerchantId(2CAFE######261126) === true');
assert(validateMerchantId('SHAHIMEVA261126') === false, 'validateMerchantId(SHAHIMEVA261126) === false');
assert(validateMerchantId('1SHAHIMEVA26') === false, 'validateMerchantId(1SHAHIMEVA26) === false');
assert(validateMerchantId('1SHAHIMEVA26112') === false, 'validateMerchantId(1SHAHIMEVA26112) === false');

console.log(`\n--- Results: ${passed} passed, ${failed} failed ---`);
process.exit(failed > 0 ? 1 : 0);
