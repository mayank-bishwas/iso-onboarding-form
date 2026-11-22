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

function getAudioFormat(mimeType) {
  const mediaType = String(mimeType || '').split(';', 1)[0].trim().toLowerCase();
  if (!mediaType.startsWith('audio/')) return null;
  const subtype = mediaType.slice('audio/'.length);
  const formats = { mpeg: 'mp3', 'x-wav': 'wav', wave: 'wav' };
  return formats[subtype] || subtype;
}

async function transcribeWithOpenRouter({ env, audioBuffer, mimeType }) {
  if (!env.OPENROUTER_API_KEY) {
    return { success: false, error: 'Transcription service is temporarily unavailable.' };
  }
  const format = getAudioFormat(mimeType);
  if (!format) {
    return { success: false, error: 'The recording format is not supported for transcription.' };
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
    if (!response.ok) {
      return { success: false, error: 'Transcription service is temporarily unavailable.' };
    }
    const result = await response.json();
    const transcript = typeof result.text === 'string' ? result.text.trim() : '';
    if (!transcript) {
      return { success: false, code: 'NO_SPEECH', error: 'No speech was detected.' };
    }
    return { success: true, transcript };
  } catch (_) {
    return { success: false, error: 'Transcription service is temporarily unavailable.' };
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
        return sendJson(response, 503, {
          success: false,
          error: 'Transcription service is temporarily unavailable.'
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
        let result = {};
        try {
          result = await apiResponse.json();
        } catch (_) {}

        if (!apiResponse.ok) {
          if (isGeminiQuotaLimitError(apiResponse.status, result.error)) {
            const fallback = await transcribeWithOpenRouter({ env, audioBuffer, mimeType });
            const statusCode = fallback.success ? 200 : fallback.code === 'NO_SPEECH' ? 422 : 502;
            return sendJson(response, statusCode, fallback);
          }
          return sendJson(response, 502, {
            success: false,
            error: 'Transcription service is temporarily unavailable.'
          });
        }

        const transcript = result.candidates?.[0]?.content?.parts
          ?.map(part => part.text || '')
          .join('')
          .trim();
        if (!transcript) {
          const hasTranscriptParts = Array.isArray(result.candidates?.[0]?.content?.parts);
          return sendJson(response, hasTranscriptParts ? 422 : 502, {
            success: false,
            ...(hasTranscriptParts ? { code: 'NO_SPEECH' } : {}),
            error: hasTranscriptParts ? 'No speech was detected.' : 'Transcription service is temporarily unavailable.'
          });
        }

        return sendJson(response, 200, { success: true, transcript });
      } catch (error) {
        return sendJson(response, 500, {
          success: false,
          error: 'Transcription service is temporarily unavailable.'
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
