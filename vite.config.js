import express from 'express';
import { defineConfig, loadEnv } from 'vite';

function sendJson(response, statusCode, payload) {
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(payload));
}

function isGeminiQuotaLimitError(statusCode, providerError = {}) {
  return statusCode === 429 ||
    Number(providerError.code) === 429 ||
    /^(RESOURCE_EXHAUSTED|TOO_MANY_REQUESTS)$/i.test(providerError.status || '') ||
    /(quota|rate.?limit|too many requests)/i.test(providerError.message || '');
}

const TRANSCRIPTION_FAILURE_MESSAGE = 'Transcription service is temporarily unavailable.';

function parseProviderResponseBody(bodyText) {
  try {
    return JSON.parse(bodyText);
  } catch (_) {
    return bodyText;
  }
}

function redactProviderDiagnostic(value, env, key = '') {
  if (/api.?key|authorization|access.?token|refresh.?token|secret|input_audio|audio|base64|transcript|email|user|account|organization|workspace|session_id|^data$/i.test(key)) {
    return '[REDACTED]';
  }
  if (Array.isArray(value)) {
    return value.map(item => redactProviderDiagnostic(item, env));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([childKey, childValue]) => [
        childKey,
        redactProviderDiagnostic(childValue, env, childKey)
      ])
    );
  }
  if (typeof value !== 'string') return value;

  let safeValue = value;
  for (const secret of [env.GEMINI_API_KEY, env.OPENROUTER_API_KEY].filter(Boolean)) {
    safeValue = safeValue.split(secret).join('[REDACTED]');
  }
  return safeValue
    .replace(/Bearer\s+[^\s"',}]+/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:sk-or-v1-|AIza)[A-Za-z0-9_-]{20,}\b/g, '[REDACTED]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[REDACTED]')
    .replace(/[A-Za-z0-9+/]{160,}={0,2}/g, '[REDACTED]');
}

function logProviderFailure(provider, status, responseBody, env, error) {
  const diagnostic = {
    provider,
    ...(status ? { status } : {}),
    ...(responseBody !== undefined ? { response: redactProviderDiagnostic(responseBody, env) } : {}),
    ...(error ? {
      error: redactProviderDiagnostic({ name: error.name, message: error.message }, env)
    } : {})
  };
  console.error('[transcription diagnostic]', JSON.stringify(diagnostic));
}

function getAudioFormat(mimeType) {
  const mediaType = String(mimeType || '').split(';', 1)[0].trim().toLowerCase();
  if (!mediaType.startsWith('audio/')) return null;
  const subtype = mediaType.slice('audio/'.length);
  const formats = { mpeg: 'mp3', 'x-wav': 'wav', wave: 'wav' };
  return formats[subtype] || subtype;
}

async function transcribeWithOpenRouter({ env, audioBuffer, mimeType }) {
  if (!env.OPENROUTER_API_KEY) {
    logProviderFailure('OpenRouter', null, { error: 'API key is not configured' }, env);
    return {
      success: false,
      error: TRANSCRIPTION_FAILURE_MESSAGE
    };
  }
  const format = getAudioFormat(mimeType);
  if (!format) {
    logProviderFailure('OpenRouter', null, { error: 'Unsupported audio MIME type', mimeType }, env);
    return { success: false, error: TRANSCRIPTION_FAILURE_MESSAGE };
  }
  try {
    const response = await fetch('https://openrouter.ai/api/v1/audio/transcriptions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${env.OPENROUTER_API_KEY}`
      },
      body: JSON.stringify({
        model: env.OPENROUTER_MODEL || 'qwen/qwen3-asr-0.6b',
        input_audio: {
          data: audioBuffer.toString('base64'),
          format
        }
      }),
      signal: AbortSignal.timeout(60000)
    });
    const bodyText = await response.text();
    const result = parseProviderResponseBody(bodyText);
    if (!response.ok) {
      logProviderFailure('OpenRouter', response.status, result, env);
      return { success: false, error: TRANSCRIPTION_FAILURE_MESSAGE };
    }
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      logProviderFailure('OpenRouter', response.status, undefined, env, new Error('Invalid JSON response'));
      return { success: false, error: TRANSCRIPTION_FAILURE_MESSAGE };
    }
    const transcript = typeof result.text === 'string' ? result.text.trim() : '';
    if (!transcript) {
      return { success: false, code: 'NO_SPEECH', error: 'No speech was detected.' };
    }
    return { success: true, transcript };
  } catch (error) {
    logProviderFailure('OpenRouter', null, undefined, env, error);
    return {
      success: false,
      error: TRANSCRIPTION_FAILURE_MESSAGE
    };
  }
}

function createTranscriptionMiddleware(env) {
  const parseJson = express.json({ limit: '10mb' });

  return (request, response, next) => {
    if (request.method !== 'POST') return next();

    parseJson(request, response, async parseError => {
      if (parseError) {
        return sendJson(response, 400, { success: false, error: 'Invalid or oversized JSON request.' });
      }

      const { audio, mimeType } = request.body || {};
      if (typeof audio !== 'string' || !audio) {
        return sendJson(response, 400, { success: false, error: 'Audio data is required.' });
      }

      if (!env.GEMINI_API_KEY) {
        logProviderFailure('Gemini', null, { error: 'API key is not configured' }, env);
        return sendJson(response, 503, {
          success: false,
          error: TRANSCRIPTION_FAILURE_MESSAGE
        });
      }

      const audioBuffer = Buffer.from(audio, 'base64');
      if (!audioBuffer.length) {
        return sendJson(response, 400, { success: false, error: 'The recording is empty.' });
      }

      try {
        const model = env.GEMINI_MODEL || 'gemini-3.5-transcribe';
        const apiResponse = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': env.GEMINI_API_KEY
            },
            body: JSON.stringify({
              contents: [{
                parts: [
                  { text: 'Transcribe the audio verbatim. Return only the spoken words, without commentary.' },
                  {
                    inlineData: {
                      mimeType: (mimeType || 'audio/webm').split(';', 1)[0],
                      data: audioBuffer.toString('base64')
                    }
                  }
                ]
              }],
              generationConfig: { temperature: 0 }
            }),
            signal: AbortSignal.timeout(60000)
          }
        );
        const result = parseProviderResponseBody(await apiResponse.text());

        if (!apiResponse.ok) {
          logProviderFailure('Gemini', apiResponse.status, result, env);
          if (isGeminiQuotaLimitError(apiResponse.status, result.error)) {
            const fallback = await transcribeWithOpenRouter({ env, audioBuffer, mimeType });
            const statusCode = fallback.success ? 200 : fallback.code === 'NO_SPEECH' ? 422 : 502;
            return sendJson(response, statusCode, fallback);
          }
          return sendJson(response, 502, {
            success: false,
            error: TRANSCRIPTION_FAILURE_MESSAGE
          });
        }

        const transcript = result.candidates?.[0]?.content?.parts
          ?.map(part => part.text || '')
          .join('')
          .trim();
        if (!transcript) {
          const hasTranscriptParts = Array.isArray(result.candidates?.[0]?.content?.parts);
          if (!hasTranscriptParts) {
            logProviderFailure('Gemini', apiResponse.status, { error: 'No transcript in successful response' }, env);
          }
          return sendJson(response, hasTranscriptParts ? 422 : 502, {
            success: false,
            ...(hasTranscriptParts ? { code: 'NO_SPEECH' } : {}),
            error: hasTranscriptParts ? 'No speech was detected.' : TRANSCRIPTION_FAILURE_MESSAGE
          });
        }

        return sendJson(response, 200, { success: true, transcript });
      } catch (error) {
        logProviderFailure('Gemini', null, undefined, env, error);
        return sendJson(response, 502, {
          success: false,
          error: TRANSCRIPTION_FAILURE_MESSAGE
        });
      }
    });
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [{
      name: 'local-gemini-transcription',
      configureServer(server) {
        server.middlewares.use('/api/transcribe', createTranscriptionMiddleware(env));
      }
    }],
    server: {
      port: 3001,
      strictPort: true,
      open: false
    },
    root: '.',
    publicDir: false,
  };
});
