'use strict';

/**
 * Convert a MIME type to a simple uppercase file type label.
 * Examples: image/jpeg -> JPEG, image/png -> PNG, application/pdf -> PDF, video/mp4 -> MP4
 * @param {string} mimeType - MIME type string (e.g., 'image/jpeg')
 * @returns {string|null} - Simple label (e.g., 'JPEG') or null if no mime type
 */
function mimeTypeToFileType(mimeType) {
  if (!mimeType) return null;
  const sub = mimeType.split('/').pop().toUpperCase();
  // Common normalizations
  if (sub === 'SVG+XML') return 'SVG';
  if (sub === 'X-MPEG' || sub === 'MPEG') return 'MPG';
  if (sub === 'X-MSVIDEO') return 'AVI';
  if (sub === 'QUICKTIME') return 'MOV';
  if (sub === 'X-WAV' || sub === 'WAV') return 'WAV';
  if (sub === 'X-PNG') return 'PNG';
  return sub;
}

module.exports = { mimeTypeToFileType };