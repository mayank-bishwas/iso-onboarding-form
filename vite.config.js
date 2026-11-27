import express from 'express';
import { defineConfig, loadEnv } from 'vite';

function sendJson(response, statusCode, payload) {
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(payload));
}

const TRANSCRIPTION_FAILURE_MESSAGE = "Oops! That didn't work. Try again or just type your response.";
const NO_SPEECH_MESSAGE = "It seems you didn't speak anything. Press mic and try again.";
const DEFAULT_OPENROUTER_ASR_MODELS = [
  'openai/whisper-large-v3-turbo',
  'nvidia/nemotron-3.5-asr-streaming-multilingual-0.6b',
  'qwen/qwen3-asr-0.6b'
];
let openRouterAsrRotationIndex = 0;

function parseProviderResponseBody(bodyText) {
  try {
    return JSON.parse(bodyText);
  } catch (_) {
    return bodyText;
  }
}

function redactProviderDiagnostic(value, env, key = '') {
  if (/api.?key|authorization|access.?token|refresh.?token|secret|input_audio|audio|base64|transcript|text|content|parts|inlineData|email|user|account|organization|workspace|session_id|^data$/i.test(key)) {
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

function logProviderEvent(provider, model, outcome, status) {
  console.info('[transcription]', JSON.stringify({
    provider,
    model,
    outcome,
    ...(status ? { status } : {})
  }));
}

function logProviderFailure(provider, model, status, responseBody, env, error) {
  const diagnostic = {
    provider,
    model,
    ...(status ? { status } : {}),
    ...(responseBody !== undefined ? { response: redactProviderDiagnostic(responseBody, env) } : {}),
    ...(error ? {
      error: redactProviderDiagnostic({ name: error.name, message: error.message }, env)
    } : {})
  };
  console.error('[transcription diagnostic]', JSON.stringify(diagnostic));
}

function getOpenRouterAsrModels(env) {
  const configuredModels = String(env.OPENROUTER_ASR_MODELS || '')
    .split(',')
    .map(model => model.trim())
    .filter(Boolean);
  return configuredModels.length ? configuredModels : DEFAULT_OPENROUTER_ASR_MODELS;
}

function selectOpenRouterAsrModel(env) {
  const models = getOpenRouterAsrModels(env);
  const model = models[openRouterAsrRotationIndex % models.length];
  openRouterAsrRotationIndex = (openRouterAsrRotationIndex + 1) % models.length;
  return model;
}

function getAudioFormat(mimeType) {
  const mediaType = String(mimeType || '').split(';', 1)[0].trim().toLowerCase();
  if (!mediaType.startsWith('audio/')) return null;
  const subtype = mediaType.slice('audio/'.length);
  const formats = { mpeg: 'mp3', 'x-wav': 'wav', wave: 'wav' };
  return formats[subtype] || subtype;
}

async function transcribeWithGemini({ env, audioBuffer, mimeType }) {
  const model = env.GEMINI_TRANSCRIBE_MODEL || env.GEMINI_MODEL || 'gemini-3.5-transcribe';
  logProviderEvent('Gemini', model, 'attempted');
  if (!env.GEMINI_API_KEY) {
    logProviderFailure('Gemini', model, null, { error: 'API key is not configured' }, env);
    return { success: false };
  }

  try {
    const response = await fetch(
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
    const result = parseProviderResponseBody(await response.text());

    if (!response.ok) {
      logProviderFailure('Gemini', model, response.status, result, env);
      return { success: false };
    }

    const parts = result?.candidates?.[0]?.content?.parts;
    const transcript = Array.isArray(parts)
      ? parts.map(part => part.text || '').join('').trim()
      : '';
    if (!transcript) {
      if (Array.isArray(parts)) {
        logProviderEvent('Gemini', model, 'no-speech', response.status);
        return { success: false, code: 'NO_SPEECH', error: NO_SPEECH_MESSAGE };
      }
      logProviderFailure('Gemini', model, response.status, { error: 'No transcript in successful response' }, env);
      return { success: false };
    }

    logProviderEvent('Gemini', model, 'succeeded', response.status);
    return { success: true, transcript };
  } catch (error) {
    logProviderFailure('Gemini', model, null, undefined, env, error);
    return { success: false };
  }
}

async function transcribeWithOpenRouter({ env, model, audioBuffer, mimeType }) {
  logProviderEvent('OpenRouter', model, 'attempted');
  if (!env.OPENROUTER_API_KEY) {
    logProviderFailure('OpenRouter', model, null, { error: 'API key is not configured' }, env);
    return {
      success: false,
      error: TRANSCRIPTION_FAILURE_MESSAGE
    };
  }
  const format = getAudioFormat(mimeType);
  if (!format) {
    logProviderFailure('OpenRouter', model, null, { error: 'Unsupported audio MIME type', mimeType }, env);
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
        model,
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
      logProviderFailure('OpenRouter', model, response.status, result, env);
      return { success: false, error: TRANSCRIPTION_FAILURE_MESSAGE };
    }
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      logProviderFailure('OpenRouter', model, response.status, undefined, env, new Error('Invalid JSON response'));
      return { success: false, error: TRANSCRIPTION_FAILURE_MESSAGE };
    }
    const transcript = typeof result.text === 'string' ? result.text.trim() : '';
    if (!transcript) {
      logProviderEvent('OpenRouter', model, 'no-speech', response.status);
      return { success: false, code: 'NO_SPEECH', error: NO_SPEECH_MESSAGE };
    }
    logProviderEvent('OpenRouter', model, 'succeeded', response.status);
    return { success: true, transcript };
  } catch (error) {
    logProviderFailure('OpenRouter', model, null, undefined, env, error);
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
        return sendJson(response, 400, { success: false, error: TRANSCRIPTION_FAILURE_MESSAGE });
      }

      const { audio, mimeType } = request.body || {};
      if (typeof audio !== 'string') {
        return sendJson(response, 400, { success: false, error: TRANSCRIPTION_FAILURE_MESSAGE });
      }

      const audioBuffer = Buffer.from(audio, 'base64');
      if (!audioBuffer.length) {
        return sendJson(response, 422, {
          success: false,
          code: 'NO_SPEECH',
          error: NO_SPEECH_MESSAGE
        });
      }

      const gemini = await transcribeWithGemini({ env, audioBuffer, mimeType });
      if (gemini.success) {
        return sendJson(response, 200, gemini);
      }
      if (gemini.code === 'NO_SPEECH') {
        return sendJson(response, 422, gemini);
      }

      const model = selectOpenRouterAsrModel(env);
      logProviderEvent('OpenRouter', model, 'selected');
      const fallback = await transcribeWithOpenRouter({ env, model, audioBuffer, mimeType });
      if (fallback.success) {
        return sendJson(response, 200, fallback);
      }
      if (fallback.code === 'NO_SPEECH') {
        return sendJson(response, 422, fallback);
      }
      return sendJson(response, 502, {
        success: false,
        error: TRANSCRIPTION_FAILURE_MESSAGE
      });
    });
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [{
      name: 'local-gemini-transcription',
      transformIndexHtml(html, context) {
        const requestPath = new URL(context.originalUrl || context.path, 'http://localhost').pathname;
        if (!context.server) return html;
        const previewFlags = {
          '/success': 'window.__ONFORM_SUCCESS_PREVIEW__ = true;',
          '/failure-with-id': "window.__ONFORM_FAILURE_PREVIEW__ = { type: 'with-id' };",
          '/failure': "window.__ONFORM_FAILURE_PREVIEW__ = { type: 'without-id' };"
        };
        const previewFlag = previewFlags[requestPath];
        if (!previewFlag) return html;
        return html.replace(
          '<head>',
          `<head>\n  <script>${previewFlag}</script>`
        );
      },
      configureServer(server) {
        server.middlewares.use('/api/transcribe', createTranscriptionMiddleware(env));
      }
    }],
    server: {
      port: 3001,
      strictPort: true,
      open: false
    },
    base: './',
    root: '.',
    publicDir: false,
  };
});
