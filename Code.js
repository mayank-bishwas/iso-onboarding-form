/**
 * iSellOnline Merchant Onboarding Form - Backend
 * Google Apps Script V8
 */

// ===== CONFIGURATION =====
const CONFIG = {
  GEMINI_API_KEY: PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY'),
  SUPABASE_URL: PropertiesService.getScriptProperties().getProperty('SUPABASE_URL'),
  SUPABASE_SERVICE_ROLE_KEY: PropertiesService.getScriptProperties().getProperty('SUPABASE_SERVICE_ROLE_KEY'),
  SHEETS_SPREADSHEET_ID: PropertiesService.getScriptProperties().getProperty('SHEETS_SPREADSHEET_ID'),
};

// ===== WEB APP ENTRY POINT =====
function doGet() {
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('iSellOnline - Pilot Merchant Onboarding')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  const action = e.parameter.action;
  
  switch (action) {
    case 'transcribe':
      return handleTranscription(e);
    case 'upload':
      return handleFileUpload(e);
    case 'submit':
      return handleSubmission(e);
    default:
      return ContentService
        .createTextOutput(JSON.stringify({ error: 'Unknown action' }))
        .setMimeType(ContentService.MimeType.JSON);
  }
}

// ===== GEMINI TRANSCRIPTION =====
function handleTranscription(e) {
  try {
    const audioBase64 = e.parameter.audio;
    const mimeType = e.parameter.mimeType || 'audio/webm';
    
    if (!audioBase64) {
      return createErrorResponse('Audio data is required');
    }
    
    const audioBytes = Utilities.base64Decode(audioBase64);
    const audioBlob = Utilities.newBlob([audioBytes], mimeType, 'recording.webm');
    
    const response = callGeminiTranscription(audioBlob);
    
    return ContentService
      .createTextOutput(JSON.stringify(response))
      .setMimeType(ContentService.MimeType.JSON);
      
  } catch (error) {
    return createErrorResponse('Transcription failed: ' + error.toString());
  }
}

function callGeminiTranscription(audioBlob) {
  const model = CONFIG.GEMINI_MODEL || 'gemini-3.5-transcribe';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${CONFIG.GEMINI_API_KEY}`;
  
  const payload = {
    contents: [{
      parts: [{
        inlineData: {
          mimeType: audioBlob.getContentType(),
          data: audioBlob.getBytes().toString('base64')
        }
      }]
    }],
    config: {
      speechConfig: {
        languageCode: 'en-US'
      }
    }
  };
  
  const options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload)
  };
  
  const response = UrlFetchApp.fetch(url, options);
  const responseJson = JSON.parse(response.getContentText());
  
  if (responseJson.candidates && responseJson.candidates[0]?.content?.parts) {
    const transcript = responseJson.candidates[0].content.parts[0]?.text || '';
    return { transcript, success: true };
  }
  
  throw new Error('No transcription returned from Gemini API');
}

// ===== FILE UPLOAD TO SUPABASE =====
function handleFileUpload(e) {
  try {
    const fileName = e.parameter.fileName;
    const fileData = e.parameter.fileData;
    const contentType = e.parameter.contentType || 'application/octet-stream';
    const bucketName = e.parameter.bucket || 'onboarding-uploads';
    
    if (!fileName || !fileData) {
      return createErrorResponse('File data is required');
    }
    
    const fileBytes = Utilities.base64Decode(fileData);
    const fileBlob = Utilities.newBlob([fileBytes], contentType, fileName);
    
    const uploadResult = uploadToSupabase(fileBlob, bucketName);
    
    return ContentService
      .createTextOutput(JSON.stringify(uploadResult))
      .setMimeType(ContentService.MimeType.JSON);
      
  } catch (error) {
    return createErrorResponse('Upload failed: ' + error.toString());
  }
}

function uploadToSupabase(fileBlob, bucketName) {
  const uploadUrl = `${CONFIG.SUPABASE_URL}/storage/v1/object/${bucketName}/${encodeURIComponent(fileBlob.getName())}`;
  
  const headers = {
    'Authorization': `Bearer ${CONFIG.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': fileBlob.getContentType(),
    'x-upsert': 'true'
  };
  
  const response = UrlFetchApp.fetch(uploadUrl, {
    method: 'post',
    headers: headers,
    payload: fileBlob.getBytes(),
    muteHttpExceptions: true
  });
  
  if (response.getResponseCode() >= 400) {
    throw new Error('Supabase upload failed: ' + response.getContentText());
  }
  
  const publicUrl = `${CONFIG.SUPABASE_URL}/storage/v1/object/public/${bucketName}/${encodeURIComponent(fileBlob.getName())}`;
  
  return { url: publicUrl, path: fileBlob.getName() };
}

// ===== SUBMISSION HANDLING =====
function handleSubmission(e) {
  try {
    const submissionData = JSON.parse(e.parameter.data);
    
    // Store submission in Supabase
    const submissionResult = storeSubmission(submissionData);
    
    // Add row to Google Sheets if configured
    if (CONFIG.SHEETS_SPREADSHEET_ID) {
      addSubmissionToSheet(submissionData);
    }
    
    return ContentService
      .createTextOutput(JSON.stringify({ success: true, id: submissionResult.id }))
      .setMimeType(ContentService.MimeType.JSON);
      
  } catch (error) {
    return createErrorResponse('Submission failed: ' + error.toString());
  }
}

function storeSubmission(submissionData) {
  // Store in Supabase database
  // Implementation depends on Supabase schema
  // Return submission ID
  return { id: Utilities.getUuid() };
}

function addSubmissionToSheet(submissionData) {
  // Add to Google Sheets
  // Implementation depends on spreadsheet ID
}

// ===== HELPER FUNCTIONS =====
function createErrorResponse(message) {
  return ContentService
    .createTextOutput(JSON.stringify({ error: message }))
    .setMimeType(ContentService.MimeType.JSON);
}

function include(fileName) {
  return HtmlService.createHtmlOutputFromFile(fileName);
}
