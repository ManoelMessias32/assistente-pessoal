// Gera voz natural em português com o Gemini TTS e devolve áudio WAV.
// Roda só no servidor (Vercel); a chave vem da variável de ambiente
// GEMINI_API_KEY, nunca do código.
const {
  sendError, readJsonBody, guardRequest, callGeminiWithFallback, voiceModels, sendGeminiError
} = require('./_gemini');

const MAX_BODY_BYTES = 64 * 1024;
const MAX_TEXT_CHARS = 600;
const VALID_VOICES = ['Kore', 'Aoede', 'Puck', 'Charon', 'Fenrir', 'Leda', 'Orus', 'Zephyr'];
const DEFAULT_VOICE = 'Kore';

// O Gemini TTS devolve PCM cru (16-bit, mono, 24 kHz). Navegador não toca
// PCM cru, então montamos o cabeçalho WAV (RIFF) aqui no servidor.
function pcmToWav(pcmBuffer, sampleRate) {
  const rate = sampleRate || 24000;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + pcmBuffer.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // tamanho do bloco fmt
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28); // bytes por segundo (16-bit mono)
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits por amostra
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(pcmBuffer.length, 40);
  return Buffer.concat([header, pcmBuffer]);
}

function parseSampleRate(mimeType) {
  const match = /rate=(\d+)/.exec(String(mimeType || ''));
  const rate = match ? parseInt(match[1], 10) : NaN;
  return Number.isFinite(rate) && rate > 0 ? rate : 24000;
}

function extractAudio(geminiResponse) {
  const candidates = geminiResponse && geminiResponse.candidates;
  if (!Array.isArray(candidates) || !candidates.length) return null;
  const parts = candidates[0] && candidates[0].content && candidates[0].content.parts;
  if (!Array.isArray(parts)) return null;
  for (const part of parts) {
    const inline = part && (part.inlineData || part.inline_data);
    if (inline && inline.data) {
      return { data: inline.data, mimeType: inline.mimeType || inline.mime_type || '' };
    }
  }
  return null;
}

function sendAudio(res, buffer, contentType) {
  res.statusCode = 200;
  if (typeof res.setHeader === 'function') {
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(buffer.length));
    res.setHeader('Cache-Control', 'no-store');
  }
  if (typeof res.end === 'function') return res.end(buffer);
  if (typeof res.send === 'function') return res.send(buffer);
  return undefined;
}

async function handler(req, res) {
  if (!guardRequest(req, res, 'voz')) return;

  let body;
  try {
    body = await readJsonBody(req, MAX_BODY_BYTES);
  } catch (e) {
    if (e && e.code === 'payload_grande') {
      return sendError(res, 413, 'payload_grande', 'O texto ficou grande demais para falar de uma vez.');
    }
    return sendError(res, 400, 'texto_invalido', 'Não consegui receber o texto para falar.');
  }

  const text = typeof body.text === 'string' ? body.text.trim() : '';
  if (!text) {
    return sendError(res, 400, 'texto_invalido', 'Não há texto para falar.');
  }
  if (text.length > MAX_TEXT_CHARS) {
    return sendError(res, 413, 'texto_longo',
      'O texto é longo demais para a voz da nuvem (máximo de ' + MAX_TEXT_CHARS + ' caracteres por vez).');
  }
  const voice = VALID_VOICES.includes(body.voice) ? body.voice : DEFAULT_VOICE;

  let geminiResponse;
  try {
    const call = await callGeminiWithFallback(voiceModels(), {
      contents: [{
        parts: [{
          text: 'Leia em português brasileiro, com voz natural, clara e amigável, '
            + 'exatamente o texto a seguir, sem acrescentar, resumir nem comentar nada: "'
            + text.replace(/"/g, "'") + '"'
        }]
      }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice }
          }
        }
      }
    });
    geminiResponse = call.result;
  } catch (e) {
    return sendGeminiError(res, e);
  }

  const audio = extractAudio(geminiResponse);
  if (!audio) {
    return sendError(res, 502, 'resposta_invalida',
      'A IA de voz não devolveu áudio desta vez. Tente de novo.');
  }

  const buffer = Buffer.from(audio.data, 'base64');
  const mimeType = String(audio.mimeType || '').toLowerCase();
  if (mimeType.includes('wav') || mimeType.includes('mpeg') || mimeType.includes('mp3')
      || mimeType.includes('ogg') || mimeType.includes('webm')) {
    // Já veio em formato que o navegador toca: repassa como está.
    return sendAudio(res, buffer, audio.mimeType);
  }
  // PCM cru (audio/L16 ou sem tipo): embrulha em WAV.
  return sendAudio(res, pcmToWav(buffer, parseSampleRate(audio.mimeType)), 'audio/wav');
}

module.exports = handler;
// Equivalente CommonJS de `export const config = { maxDuration: 60 }`
// para função Node na Vercel; não quebra require/testes locais.
module.exports.config = { maxDuration: 60 };
module.exports._test = { pcmToWav, parseSampleRate, extractAudio, VALID_VOICES, MAX_TEXT_CHARS };
