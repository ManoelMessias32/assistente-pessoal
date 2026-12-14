// Helpers compartilhados das funções da Vercel (api/ler-nota.js e api/voz.js).
// Arquivo com "_" no nome não vira rota pública na Vercel.
// A chave do Gemini NUNCA fica no código: ela é lida de process.env
// (variável de ambiente GEMINI_API_KEY configurada no painel da Vercel).

const RATE_LIMIT_MAX = 20; // requisições por IP por minuto, por rota
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const rateLimitBuckets = new Map();

function sendJson(res, status, payload) {
  res.statusCode = status;
  if (typeof res.setHeader === 'function') {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
  }
  const body = JSON.stringify(payload);
  if (typeof res.end === 'function') return res.end(body);
  if (typeof res.send === 'function') return res.send(body);
  return undefined;
}

function sendError(res, status, code, message) {
  return sendJson(res, status, { error: code, message });
}

// Só aceita chamada vinda do próprio app (mesmo host) ou de localhost.
// Sem Origin/Referer (ex.: teste direto) não bloqueia; com Origin de outro
// site, bloqueia — assim outro site não usa a chave do Manoel de graça.
function isAllowedOrigin(req) {
  const headers = req.headers || {};
  const origin = headers.origin || headers.Origin;
  const referer = headers.referer || headers.Referer;
  const source = origin || referer;
  if (!source) return true;
  let url;
  try {
    url = new URL(source);
  } catch (e) {
    return false;
  }
  const host = String(headers.host || headers.Host || '').toLowerCase();
  if (host && url.host.toLowerCase() === host) return true;
  const hostname = url.hostname.toLowerCase();
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

function clientIp(req) {
  const headers = req.headers || {};
  const forwarded = headers['x-forwarded-for'] || headers['X-Forwarded-For'];
  if (forwarded) return String(forwarded).split(',')[0].trim();
  if (req.socket && req.socket.remoteAddress) return req.socket.remoteAddress;
  if (req.connection && req.connection.remoteAddress) return req.connection.remoteAddress;
  return 'desconhecido';
}

function isRateLimited(req, route) {
  const now = Date.now();
  const key = route + ':' + clientIp(req);
  let bucket = rateLimitBuckets.get(key);
  if (!bucket || now - bucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
    bucket = { windowStart: now, count: 0 };
    rateLimitBuckets.set(key, bucket);
  }
  bucket.count += 1;
  // Limpeza ocasional para o Map não crescer sem fim.
  if (rateLimitBuckets.size > 500) {
    for (const [k, v] of rateLimitBuckets) {
      if (now - v.windowStart >= RATE_LIMIT_WINDOW_MS) rateLimitBuckets.delete(k);
    }
  }
  return bucket.count > RATE_LIMIT_MAX;
}

// Lê o corpo JSON aceitando req.body já parseado (Vercel) ou stream cru,
// sempre com limite de tamanho para não aceitar payload gigante.
async function readJsonBody(req, maxBytes) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
      const err = new Error('payload-grande');
      err.code = 'payload_grande';
      throw err;
    }
    return req.body.trim() ? JSON.parse(req.body) : {};
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      const err = new Error('payload-grande');
      err.code = 'payload_grande';
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw.trim() ? JSON.parse(raw) : {};
}

// Checagens comuns: método, origem, limite por IP e chave configurada.
// Retorna true se pode continuar; se false, a resposta já foi enviada.
function guardRequest(req, res, route) {
  if (req.method !== 'POST') {
    sendError(res, 405, 'metodo_nao_permitido', 'Use POST para chamar esta função.');
    return false;
  }
  if (!isAllowedOrigin(req)) {
    sendError(res, 403, 'origem_nao_permitida', 'Esta função só aceita chamadas do próprio app.');
    return false;
  }
  if (isRateLimited(req, route)) {
    sendError(res, 429, 'muitas_requisicoes', 'Muitas chamadas seguidas. Espere um minuto e tente de novo.');
    return false;
  }
  if (!process.env.GEMINI_API_KEY) {
    sendError(res, 503, 'nuvem_nao_configurada',
      'A IA na nuvem ainda não foi configurada (falta a variável GEMINI_API_KEY na Vercel).');
    return false;
  }
  return true;
}

// Chama o Gemini e traduz os erros para códigos claros, sem vazar a chave
// nem o corpo cru da resposta do Google.
async function callGemini(model, payload) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/'
    + encodeURIComponent(model) + ':generateContent';
  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': process.env.GEMINI_API_KEY
      },
      body: JSON.stringify(payload)
    });
  } catch (e) {
    const err = new Error('falha-rede');
    err.code = 'falha_rede';
    err.status = 502;
    err.userMessage = 'Não consegui falar com o Gemini agora (falha de rede).';
    throw err;
  }

  if (!response.ok) {
    let upstreamMessage = '';
    try {
      const data = await response.json();
      upstreamMessage = (data && data.error && data.error.message) || '';
    } catch (e) { /* corpo não-JSON: segue sem detalhe */ }
    const err = new Error('gemini-' + response.status);
    if (response.status === 429) {
      err.code = 'quota_excedida';
      err.status = 429;
      err.userMessage = 'O limite gratuito do Gemini foi atingido por agora. Tente de novo daqui a pouco.';
    } else if (response.status === 400 || response.status === 404) {
      err.code = 'modelo_invalido';
      err.status = 502;
      err.userMessage = 'O modelo do Gemini configurado não foi aceito (' + model + '). Confira GEMINI_MODEL/GEMINI_TTS_MODEL na Vercel.';
    } else if (response.status === 401 || response.status === 403) {
      err.code = 'chave_recusada';
      err.status = 502;
      err.userMessage = 'O Gemini recusou a chave configurada. Confira a GEMINI_API_KEY na Vercel.';
    } else {
      err.code = 'gemini_erro';
      err.status = 502;
      err.userMessage = 'O Gemini respondeu com erro (' + response.status + '). Tente de novo.';
    }
    err.upstreamMessage = upstreamMessage;
    throw err;
  }

  try {
    return await response.json();
  } catch (e) {
    const err = new Error('resposta-invalida');
    err.code = 'resposta_invalida';
    err.status = 502;
    err.userMessage = 'O Gemini respondeu algo que não consegui entender.';
    throw err;
  }
}

function sendGeminiError(res, err) {
  return sendError(res, err.status || 502, err.code || 'gemini_erro',
    err.userMessage || 'Falha ao falar com o Gemini.');
}

module.exports = {
  sendJson,
  sendError,
  isAllowedOrigin,
  isRateLimited,
  readJsonBody,
  guardRequest,
  callGemini,
  sendGeminiError,
  _rateLimitBuckets: rateLimitBuckets
};
