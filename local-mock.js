/**
 * Local development mock for google.script.run
 * 
 * This file is ONLY for local development preview. It is NOT pushed to
 * Google Apps Script and does not affect production code.
 * 
 * It provides a minimal mock of the google.script.run API so the frontend
 * can render and its UI can be tested locally without a deployed Apps Script
 * project.
 * 
 * Features that work locally:
 *   - Section navigation
 *   - Form validation
 *   - Repeatable records (add/remove)
 *   - File selection and preview (no actual upload)
 *   - Voice recording UI (no actual transcription)
 *   - Review section rendering
 *   - Submission flow (mocked - no data sent anywhere)
 * 
 * Features that require Apps Script:
 *   - Gemini voice transcription
 *   - Supabase file uploads
 *   - Actual form submission to backend
 *   - Google Sheets register
 */

(function () {
  'use strict';

  // Mock storage for local preview
  const localStore = {
    transcriptions: {},
    uploads: {},
    submissions: [],
  };

  // Simulate async delay
  const delay = (ms = 600) => new Promise((resolve) => setTimeout(resolve, ms));

  // ===== Mock google.script.run API =====
  const mockScriptRun = {
    withSuccessHandler(callback) {
      this._successHandler = callback;
      return this;
    },
    withFailureHandler(callback) {
      this._failureHandler = callback;
      return this;
    },

    async handleTranscription(audioBase64, mimeType) {
      await delay(1500);
      // Return a placeholder transcript - clearly marked as mock
      const mockTranscript =
        '[LOCAL MOCK] This is a placeholder transcription. ' +
        'Real transcription requires Gemini API key configured in Apps Script ' +
        'Script Properties and a deployed backend. ' +
        'To enable real transcription, configure GEMINI_API_KEY in Apps Script Script Properties ' +
        'and deploy the backend, or run the local transcription server on port 3002.';
      if (this._successHandler) {
        this._successHandler({ success: true, transcript: mockTranscript });
      }
      return { success: true, transcript: mockTranscript };
    },

    async handleFileUpload(fileName, base64, contentType, bucket) {
      await delay(800);
      // Return a mock URL - no actual file is stored
      const mockUrl = `http://localhost:3001/mock-uploads/${encodeURIComponent(fileName)}`;
      if (this._successHandler) {
        this._successHandler({ url: mockUrl, path: `mock/${fileName}` });
      }
      return { url: mockUrl, path: `mock/${fileName}` };
    },

    async handleSubmission(data) {
      await delay(1000);
      const submissionId = 'mock-' + Date.now();
      localStore.submissions.push({ id: submissionId, data, receivedAt: new Date().toISOString() });
      if (this._successHandler) {
        this._successHandler({ success: true, id: submissionId });
      }
      return { success: true, id: submissionId };
    },
  };

  // Expose google.script.run globally (matches Apps Script global)
  window.google = window.google || {};
  window.google.script = window.google.script || {};
  window.google.script.run = mockScriptRun;

  // Console banner to make it clear this is a mock
  console.log('%c=== LOCAL DEVELOPMENT MOCK ACTIVE ===', 'color: #d93025; font-weight: bold;');
  console.log('%cgoogle.script.run is mocked. Voice transcription, file uploads, and submission do NOT call a real backend.', 'color: #5f6368;');
  console.log('%cConfigure Apps Script Script Properties and deploy for real backend integration.', 'color: #5f6368;');

})();
