import express from 'express';
import { defineConfig, loadEnv } from 'vite';

function sendJson(response, statusCode, payload) {
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(payload));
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
          error: 'Gemini transcription is unavailable: GEMINI_API_KEY is not configured in .env.'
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
                      mimeType: mimeType || 'audio/webm',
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
        const result = await apiResponse.json();

        if (!apiResponse.ok) {
          const message = result.error?.message || 'Unknown Gemini API error';
          console.error(`Gemini transcription failed (${apiResponse.status}): ${message}`);
          return sendJson(response, 502, {
            success: false,
            error: `Gemini API request failed (${apiResponse.status}): ${message}`
          });
        }

        const transcript = result.candidates?.[0]?.content?.parts
          ?.map(part => part.text || '')
          .join('')
          .trim();
        if (!transcript) {
          return sendJson(response, 502, { success: false, error: 'Gemini returned an empty transcription.' });
        }

        return sendJson(response, 200, { success: true, transcript });
      } catch (error) {
        console.error('Transcription request failed:', error);
        return sendJson(response, 500, {
          success: false,
          error: `Transcription failed: ${error.message}`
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
