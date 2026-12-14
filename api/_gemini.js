// Helpers compartilhados das funções da Vercel (api/ler-nota.js e api/voz.js).
// Arquivo com "_" no nome não vira rota pública na Vercel.
// A chave do Gemini NUNCA fica no código: ela é lida de process.env
// (variável de ambiente GEMINI_API_KEY configurada no painel da Vercel).

const NOTE_MODEL_FALLBACKS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash'];
const VOICE_MODEL_FALLBACKS = [
  'gemini-2.5-flash-preview-tts',
  'gemini-2.5-flash-tts',
  'gemini-3.1-flash-tts-preview'
];

function modelList(envValue, fallbacks) {
  const models = [];
  const configured = String(envValue || '').trim();
  if (configured) models.push(configured);
  for (const model of fallbacks) {
    if (!models.includes(model)) models.push(model);
  }
  return models;
}

function noteModels() {
  return modelList(process.env.GEMINI_MODEL, NOTE_MODEL_FALLBACKS);
}

function voiceModels() {
  return modelList(process.env.GEMINI_TTS_MODEL, VOICE_MODEL_FALLBACKS);
}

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
// A chave pode ter sido cadastrada na Vercel com o nome em minúsculas
// (gemini_api_key) — nomes de variável diferenciam maiúsculas, então
// aceitamos as variações comuns para não obrigar recadastro.
function getGeminiApiKey() {
  return process.env.GEMINI_API_KEY
    || process.env.gemini_api_key
    || process.env.GOOGLE_API_KEY
    || process.env.google_api_key
    || '';
}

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
  if (!getGeminiApiKey()) {
    sendError(res, 503, 'nuvem_nao_configurada',
      'A IA na nuvem ainda não foi configurada (falta a variável GEMINI_API_KEY na Vercel).');
    return false;
  }
  return true;
}

// Extrai só sinais de classificação do erro do Google. O corpo cru nunca
// é devolvido ao app (pode conter detalhe interno); só códigos nossos saem.
function upstreamErrorSignals(data) {
  const error = (data && data.error) || {};
  const details = Array.isArray(error.details) ? error.details : [];
  const reasons = details.map(detail => String((detail && detail.reason) || '')).join(' ');
  return {
    message: String(error.message || ''),
    status: String(error.status || ''),
    reasons
  };
}

function looksLikeModelError(httpStatus, signals) {
  const text = (signals.message + ' ' + signals.status + ' ' + signals.reasons).toLowerCase();
  if (/api[_ ]?key.*(invalid|not valid)|api_key_invalid/.test(text)) return false;
  if (httpStatus === 404) return true;
  if (httpStatus !== 400) return false;
  return /model/.test(text)
    && /(not found|not supported|unsupported|invalid|does not exist|unknown|not available|no longer available)/.test(text);
}

function classifyGeminiError(httpStatus, model, signals) {
  const text = (signals.message + ' ' + signals.status + ' ' + signals.reasons).toLowerCase();
  const err = new Error('gemini-' + httpStatus);
  err.model = model;
  err.upstreamStatus = httpStatus;

  if (/api_key_invalid|api key not valid|api key.*invalid|invalid api key/.test(text)
      || httpStatus === 401) {
    err.code = 'chave_recusada';
    err.status = 502;
    err.userMessage = 'O Google recusou a chave configurada. Confira se a GEMINI_API_KEY na Vercel é a chave criada no Google AI Studio, sem espaços.';
  } else if (httpStatus === 403) {
    if (/permission|not enabled|has not been used|service disabled|api.*disabled|access denied|forbidden/.test(text)) {
      err.code = 'sem_permissao';
      err.status = 502;
      err.userMessage = 'A chave existe, mas o Google negou permissão para usar o Gemini neste projeto. Confira o projeto da chave no Google AI Studio.';
    } else {
      err.code = 'chave_recusada';
      err.status = 502;
      err.userMessage = 'O Google recusou a chave configurada. Confira a GEMINI_API_KEY na Vercel.';
    }
  } else if (httpStatus === 429) {
    err.code = 'quota_excedida';
    err.status = 429;
    err.userMessage = 'O limite gratuito do Gemini foi atingido por agora. Tente de novo daqui a pouco.';
  } else if (looksLikeModelError(httpStatus, signals)) {
    err.code = 'modelo_invalido';
    err.status = 502;
    err.isModelError = true;
    err.userMessage = 'O modelo do Gemini não foi encontrado ou não é mais aceito (' + model + ').';
  } else if (httpStatus === 400) {
    err.code = 'requisicao_recusada';
    err.status = 502;
    err.userMessage = 'O Google recusou o pedido enviado ao Gemini. Tente de novo; se repetir, verifique a configuração da nuvem.';
  } else {
    err.code = 'gemini_erro';
    err.status = 502;
    err.userMessage = 'O Gemini respondeu com erro (' + httpStatus + '). Tente de novo.';
  }
  return err;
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
        'x-goog-api-key': getGeminiApiKey()
      },
      body: JSON.stringify(payload)
    });
  } catch (e) {
    const err = new Error('rede-indisponivel');
    err.code = 'rede_indisponivel';
    err.status = 502;
    err.model = model;
    err.userMessage = 'Não consegui falar com o Gemini agora (rede indisponível ou tempo esgotado).';
    throw err;
  }

  if (!response.ok) {
    let signals = { message: '', status: '', reasons: '' };
    try {
      signals = upstreamErrorSignals(await response.json());
    } catch (e) { /* corpo não-JSON: classifica só pelo status HTTP */ }
    throw classifyGeminiError(response.status, model, signals);
  }

  try {
    return await response.json();
  } catch (e) {
    const err = new Error('resposta-invalida');
    err.code = 'resposta_invalida';
    err.status = 502;
    err.model = model;
    err.userMessage = 'O Gemini respondeu algo que não consegui entender.';
    throw err;
  }
}

// Tenta os modelos em ordem, avançando SOMENTE em erro de modelo
// (nome inválido/não encontrado). Chave recusada, sem permissão, quota e
// rede param na hora: trocar de modelo não resolveria e só gastaria quota.
async function callGeminiWithFallback(models, payload) {
  const tried = [];
  let lastError = null;
  for (const model of models) {
    tried.push(model);
    try {
      const result = await callGemini(model, payload);
      return { result, model, modelsTried: tried };
    } catch (e) {
      lastError = e;
      e.modelsTried = tried.slice();
      if (!e.isModelError) throw e;
    }
  }
  if (lastError) {
    lastError.modelsTried = tried.slice();
    throw lastError;
  }
  const err = new Error('modelo-invalido');
  err.code = 'modelo_invalido';
  err.status = 502;
  err.userMessage = 'Nenhum modelo do Gemini está configurado.';
  throw err;
}

function sendGeminiError(res, err) {
  const payload = {
    error: err.code || 'gemini_erro',
    message: err.userMessage || 'Falha ao falar com o Gemini.'
  };
  // Diagnóstico seguro: nome do modelo não é segredo; a chave nunca sai.
  if (err.model) payload.modeloTentado = err.model;
  if (Array.isArray(err.modelsTried) && err.modelsTried.length) {
    payload.modelosTentados = err.modelsTried;
  }
  return sendJson(res, err.status || 502, payload);
}

module.exports = {
  getGeminiApiKey,
  sendJson,
  sendError,
  isAllowedOrigin,
  isRateLimited,
  readJsonBody,
  guardRequest,
  callGemini,
  callGeminiWithFallback,
  noteModels,
  voiceModels,
  classifyGeminiError,
  looksLikeModelError,
  sendGeminiError,
  _rateLimitBuckets: rateLimitBuckets
};
