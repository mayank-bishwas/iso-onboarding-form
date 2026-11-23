/**
 * iSellOnline Merchant Onboarding Form - Backend
 * Google Apps Script V8
 */

// ===== CONFIGURATION =====
const CONFIG = {
  GEMINI_API_KEY: PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY'),
  GEMINI_TRANSCRIBE_MODEL: PropertiesService.getScriptProperties().getProperty('GEMINI_TRANSCRIBE_MODEL'),
  GEMINI_MODEL: PropertiesService.getScriptProperties().getProperty('GEMINI_MODEL'),
  OPENROUTER_API_KEY: PropertiesService.getScriptProperties().getProperty('OPENROUTER_API_KEY'),
  OPENROUTER_ASR_MODELS: PropertiesService.getScriptProperties().getProperty('OPENROUTER_ASR_MODELS'),
  OPENROUTER_MODEL: PropertiesService.getScriptProperties().getProperty('OPENROUTER_MODEL'),
  SUPABASE_URL: PropertiesService.getScriptProperties().getProperty('SUPABASE_URL'),
  SUPABASE_SERVICE_ROLE_KEY: PropertiesService.getScriptProperties().getProperty('SUPABASE_SERVICE_ROLE_KEY'),
  SHEETS_SPREADSHEET_ID: PropertiesService.getScriptProperties().getProperty('SHEETS_SPREADSHEET_ID'),
};
const DEFAULT_OPENROUTER_ASR_MODELS = [
  'openai/whisper-large-v3-turbo',
  'nvidia/nemotron-3.5-asr-streaming-multilingual-0.6b',
  'qwen/qwen3-asr-0.6b'
];
const TRANSCRIPTION_FAILURE_MESSAGE = "Oops! That didn't work. Try again or just type your response.";
const NO_SPEECH_MESSAGE = "It seems you didn't speak anything. Press mic and try again.";
var OPENROUTER_ASR_ROTATION_INDEX = 0;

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
    logTranscriptionProviderFailure('Transcription', null, null, undefined, error);
    return createErrorResponse(TRANSCRIPTION_FAILURE_MESSAGE);
  }
}

function redactTranscriptionDiagnostic(value, key) {
  if (/(api.?key|authorization|access.?token|refresh.?token|secret|input_audio|audio|base64|transcript|text|content|parts|inlineData|email|user|account|organization|workspace|session_id|^data$)/i.test(key || '')) {
    return '[REDACTED]';
  }
  if (Array.isArray(value)) {
    return value.map(item => redactTranscriptionDiagnostic(item, ''));
  }
  if (value && typeof value === 'object') {
    const redacted = {};
    Object.keys(value).forEach(childKey => {
      redacted[childKey] = redactTranscriptionDiagnostic(value[childKey], childKey);
    });
    return redacted;
  }
  if (typeof value !== 'string') return value;

  let safeValue = value;
  [CONFIG.GEMINI_API_KEY, CONFIG.OPENROUTER_API_KEY].filter(Boolean).forEach(secret => {
    safeValue = safeValue.split(secret).join('[REDACTED]');
  });
  return safeValue
    .replace(/Bearer\s+[^\s"',}]+/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:sk-or-v1-|AIza)[A-Za-z0-9_-]{20,}\b/g, '[REDACTED]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED]')
    .replace(/[A-Za-z0-9+/]{160,}={0,2}/g, '[REDACTED]');
}

function logTranscriptionProviderEvent(provider, model, outcome, status) {
  console.info('[transcription]', JSON.stringify({
    provider: provider,
    model: model,
    outcome: outcome,
    status: status || undefined
  }));
}

function logTranscriptionProviderFailure(provider, model, status, responseBody, error) {
  const diagnostic = {
    provider: provider,
    model: model,
    status: status || undefined,
    response: responseBody === undefined
      ? undefined
      : redactTranscriptionDiagnostic(responseBody, ''),
    error: error
      ? redactTranscriptionDiagnostic({ name: error.name, message: error.message }, '')
      : undefined
  };
  console.error('[transcription diagnostic]', JSON.stringify(diagnostic));
}

function transcribeAudio(audioBase64, mimeType) {
  if (typeof audioBase64 !== 'string') {
    throw new Error('Audio data is required');
  }

  const audioBytes = Utilities.base64Decode(audioBase64);
  if (!audioBytes.length) {
    return { success: false, code: 'NO_SPEECH', error: NO_SPEECH_MESSAGE };
  }
  const audioBlob = Utilities.newBlob(audioBytes, mimeType || 'audio/webm', 'recording');
  try {
    const result = callGeminiTranscription(audioBlob);
    if (result.success || result.code === 'NO_SPEECH') return result;
  } catch (error) {
    // Any Gemini failure proceeds to exactly one selected paid fallback.
  }

  const model = selectOpenRouterAsrModel();
  logTranscriptionProviderEvent('OpenRouter', model, 'selected');
  try {
    return callOpenRouterTranscription(audioBlob, model);
  } catch (fallbackError) {
    logTranscriptionProviderFailure('OpenRouter', model, null, undefined, fallbackError);
    throw new Error(TRANSCRIPTION_FAILURE_MESSAGE);
  }
}

function callGeminiTranscription(audioBlob) {
  const model = CONFIG.GEMINI_TRANSCRIBE_MODEL || CONFIG.GEMINI_MODEL || 'gemini-3.5-transcribe';
  logTranscriptionProviderEvent('Gemini', model, 'attempted');
  if (!CONFIG.GEMINI_API_KEY) {
    logTranscriptionProviderFailure('Gemini', model, null, { error: 'API key is not configured' }, null);
    throw new Error(TRANSCRIPTION_FAILURE_MESSAGE);
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  
  const payload = {
    contents: [{
      parts: [{
        text: 'Transcribe the audio verbatim. Return only the spoken words, without commentary.'
      }, {
        inlineData: {
          mimeType: audioBlob.getContentType().split(';', 1)[0],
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
  
  let response;
  try {
    response = UrlFetchApp.fetch(url, options);
  } catch (error) {
    logTranscriptionProviderFailure('Gemini', model, null, undefined, error);
    throw error;
  }
  const responseText = response.getContentText();
  let responseJson;
  try {
    responseJson = JSON.parse(responseText);
  } catch (_) {
    responseJson = responseText;
  }
  if (response.getResponseCode() >= 400) {
    logTranscriptionProviderFailure(
      'Gemini',
      model,
      response.getResponseCode(),
      responseJson,
      null
    );
    const error = new Error('Gemini transcription failed.');
    error.statusCode = response.getResponseCode();
    error.providerError = responseJson && typeof responseJson === 'object'
      ? responseJson.error || {}
      : {};
    throw error;
  }
  
  if (responseJson && responseJson.candidates && responseJson.candidates[0]?.content?.parts) {
    const transcript = responseJson.candidates[0].content.parts
      .map(part => part.text || '')
      .join('')
      .trim();
    if (!transcript) {
      logTranscriptionProviderEvent('Gemini', model, 'no-speech', response.getResponseCode());
      return { success: false, code: 'NO_SPEECH', error: NO_SPEECH_MESSAGE };
    }
    logTranscriptionProviderEvent('Gemini', model, 'succeeded', response.getResponseCode());
    return { transcript, success: true };
  }
  
  const error = new Error('No transcription returned from Gemini API');
  logTranscriptionProviderFailure('Gemini', model, response.getResponseCode(), { error: error.message }, null);
  throw error;
}

function selectOpenRouterAsrModel() {
  const configuredModels = String(CONFIG.OPENROUTER_ASR_MODELS || '')
    .split(',')
    .map(model => model.trim())
    .filter(Boolean);
  const models = configuredModels.length ? configuredModels : DEFAULT_OPENROUTER_ASR_MODELS;
  const model = models[OPENROUTER_ASR_ROTATION_INDEX % models.length];
  OPENROUTER_ASR_ROTATION_INDEX = (OPENROUTER_ASR_ROTATION_INDEX + 1) % models.length;
  return model;
}

function getAudioFormat(mimeType) {
  const mediaType = String(mimeType || '').split(';', 1)[0].trim().toLowerCase();
  if (!mediaType.startsWith('audio/')) {
    throw new Error('The recording format is not supported for transcription.');
  }
  const subtype = mediaType.slice('audio/'.length);
  const formats = {
    mpeg: 'mp3',
    'x-wav': 'wav',
    wave: 'wav'
  };
  return formats[subtype] || subtype;
}

function callOpenRouterTranscription(audioBlob, model) {
  logTranscriptionProviderEvent('OpenRouter', model, 'attempted');
  if (!CONFIG.OPENROUTER_API_KEY) {
    logTranscriptionProviderFailure('OpenRouter', model, null, { error: 'API key is not configured' }, null);
    throw new Error(TRANSCRIPTION_FAILURE_MESSAGE);
  }
  const payload = {
    model: model,
    input_audio: {
      data: Utilities.base64Encode(audioBlob.getBytes()),
      format: getAudioFormat(audioBlob.getContentType())
    }
  };
  let response;
  try {
    response = UrlFetchApp.fetch('https://openrouter.ai/api/v1/audio/transcriptions', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: `Bearer ${CONFIG.OPENROUTER_API_KEY}`
      },
      muteHttpExceptions: true,
      payload: JSON.stringify(payload)
    });
  } catch (error) {
    logTranscriptionProviderFailure('OpenRouter', model, null, undefined, error);
    throw error;
  }
  const responseBody = response.getContentText();
  let responseJson = {};
  try {
    responseJson = JSON.parse(responseBody);
  } catch (_) {
    responseJson = null;
  }
  if (response.getResponseCode() >= 400) {
    logTranscriptionProviderFailure(
      'OpenRouter',
      model,
      response.getResponseCode(),
      responseJson === null ? responseBody : responseJson,
      null
    );
    throw new Error('Transcription service is temporarily unavailable.');
  }
  if (!responseJson || typeof responseJson !== 'object' || Array.isArray(responseJson)) {
    logTranscriptionProviderFailure(
      'OpenRouter',
      model,
      response.getResponseCode(),
      undefined,
      new Error('Invalid JSON response')
    );
    throw new Error('Transcription service is temporarily unavailable.');
  }
  const transcript = String(responseJson.text || '').trim();
  if (!transcript) {
    logTranscriptionProviderEvent('OpenRouter', model, 'no-speech', response.getResponseCode());
    return { success: false, code: 'NO_SPEECH', error: NO_SPEECH_MESSAGE };
  }
  logTranscriptionProviderEvent('OpenRouter', model, 'succeeded', response.getResponseCode());
  return { transcript, success: true };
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
