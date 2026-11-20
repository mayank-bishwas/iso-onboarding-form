/**
 * Local transcription server for development
 * 
 * This server runs alongside Vite and provides a local transcription endpoint
 * that uses the Gemini API key from .env (server-side only).
 * 
 * It is NOT pushed to Google Apps Script and does not affect production code.
 */

const express = require('express');
const dotenv = require('dotenv');

// Load environment variables
dotenv.config();

const path = require('path');
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '10mb' }));

// CORS for local development
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', 'http://localhost:3001');
  res.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'local-transcription' });
});

// Transcription endpoint
app.post('/api/transcribe', async (req, res) => {
  try {
    const { audio, mimeType } = req.body;
    
    if (!audio) {
      return res.status(400).json({ error: 'Audio data is required' });
    }
    
    const apiKey = process.env.GEMINI_API_KEY;
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-transcribe';
    
    if (!apiKey) {
      return res.status(500).json({ 
        error: 'GEMINI_API_KEY not configured in .env',
        transcript: '[LOCAL MOCK] GEMINI_API_KEY not configured. Please add it to .env file.'
      });
    }
    
    // Convert base64 to buffer
    const audioBuffer = Buffer.from(audio, 'base64');
    const audioBase64 = audioBuffer.toString('base64');
    
    // Call Gemini API
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    
    const payload = {
      contents: [{
        parts: [{
          inlineData: {
            mimeType: mimeType || 'audio/webm',
            data: audioBase64
          }
        }]
      }],
      generationConfig: {
        speechConfig: {
          languageCode: 'en-US'
        }
      }
    };
    
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    
    const responseJson = await response.json();
    
    if (!response.ok) {
      console.error('Gemini API error:', responseJson);
      return res.status(500).json({ 
        error: `Gemini API error: ${responseJson.error?.message || 'Unknown error'}`,
        transcript: '[LOCAL MOCK] Transcription failed. Check server logs.'
      });
    }
    
    if (responseJson.candidates && responseJson.candidates[0]?.content?.parts) {
      const transcript = responseJson.candidates[0].content.parts[0]?.text || '';
      return res.json({ transcript, success: true });
    }
    
    return res.status(500).json({ 
      error: 'No transcription returned from Gemini API',
      transcript: '[LOCAL MOCK] No transcription returned.'
    });
    
  } catch (error) {
    console.error('Transcription error:', error);
    return res.status(500).json({ 
      error: error.message,
      transcript: '[LOCAL MOCK] Transcription failed. Check server logs.'
    });
  }
});

const PORT = 3002;

app.listen(PORT, () => {
  console.log(`Local transcription server running on http://localhost:${PORT}`);
  console.log(`Using model: ${process.env.GEMINI_MODEL || 'gemini-3.5-transcribe'}`);
  console.log(`API Key configured: ${process.env.GEMINI_API_KEY ? 'Yes' : 'No'}`);
});