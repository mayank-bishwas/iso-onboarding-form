/**
 * iSellOnline Merchant Onboarding Form - Backend
 * Google Apps Script V8
 */

// ===== CONFIGURATION =====
const CONFIG = {
  GEMINI_API_KEY: PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY'),
  GEMINI_MODEL: PropertiesService.getScriptProperties().getProperty('GEMINI_MODEL'),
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
    const response = transcribeAudio(e.parameter.audio, e.parameter.mimeType);
    
    return ContentService
      .createTextOutput(JSON.stringify(response))
      .setMimeType(ContentService.MimeType.JSON);
      
  } catch (error) {
    return createErrorResponse('Transcription failed: ' + error.toString());
  }
}

function transcribeAudio(audioBase64, mimeType) {
  if (!audioBase64) {
    throw new Error('Audio data is required');
  }

  const audioBytes = Utilities.base64Decode(audioBase64);
  const audioBlob = Utilities.newBlob(audioBytes, mimeType || 'audio/webm', 'recording');
  return callGeminiTranscription(audioBlob);
}

function callGeminiTranscription(audioBlob) {
  const model = CONFIG.GEMINI_MODEL || 'gemini-3.5-transcribe';
  if (!CONFIG.GEMINI_API_KEY) {
    throw new Error('GEMINI_API_KEY is not configured in Apps Script Properties');
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  
  const payload = {
    contents: [{
      parts: [{
        text: 'Transcribe the audio verbatim. Return only the spoken words, without commentary.'
      }, {
        inlineData: {
          mimeType: audioBlob.getContentType(),
          data: Utilities.base64Encode(audioBlob.getBytes())
        }
      }]
    }],
    generationConfig: {
      temperature: 0
    }
  };
  
  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-goog-api-key': CONFIG.GEMINI_API_KEY
    },
    muteHttpExceptions: true,
    payload: JSON.stringify(payload)
  };
  
  const response = UrlFetchApp.fetch(url, options);
  const responseJson = JSON.parse(response.getContentText());
  if (response.getResponseCode() >= 400) {
    throw new Error(`Gemini API request failed (${response.getResponseCode()}): ${responseJson.error?.message || 'Unknown error'}`);
  }
  
  if (responseJson.candidates && responseJson.candidates[0]?.content?.parts) {
    const transcript = responseJson.candidates[0].content.parts
      .map(part => part.text || '')
      .join('')
      .trim();
    if (!transcript) {
      throw new Error('Gemini returned an empty transcription');
    }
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
