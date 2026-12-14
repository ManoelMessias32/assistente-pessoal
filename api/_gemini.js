// Helpers compartilhados das funções da Vercel (api/ler-nota.js e api/voz.js).
// Arquivo com "_" no nome não vira rota pública na Vercel.
// A chave do Gemini NUNCA fica no código: ela é lida de process.env
// (variável de ambiente GEMINI_API_KEY configurada no painel da Vercel).

// Reserva curta da leitura da nota: usada SOMENTE se a listagem de
// modelos falhar (no máximo os 2 primeiros). No caminho normal quem
// manda é a descoberta automática (abaixo), que pergunta ao Google
// quais modelos a chave enxerga antes de gerar — tentar vários nomes
// em sequência estourava o tempo da função na Vercel.
const NOTE_MODEL_FALLBACKS = [
  'gemini-3.8-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
  'gemini-2.5-flash',
  'gemini-2.0-flash'
];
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
// `tried` é compartilhado para o erro final listar TODOS os modelos
// tentados, incluindo os de uma rodada anterior (descoberta automática).
async function tryModels(models, payload, tried) {
  let lastError = null;
  for (const model of models) {
    if (tried.includes(model)) continue;
    tried.push(model);
    try {
      const result = await callGemini(model, payload);
      return { result, model, modelsTried: tried.slice() };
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
  err.isModelError = true;
  err.status = 502;
  err.modelsTried = tried.slice();
  err.userMessage = 'Nenhum modelo do Gemini está configurado.';
  throw err;
}

async function callGeminiWithFallback(models, payload) {
  return tryModels(models, payload, []);
}

// ---- Descoberta automática de modelo (só para leitura da nota) ----
// Os nomes de modelo do Gemini mudam com o tempo e variam por conta/plano.
// Estratégia curta para não estourar o tempo da função: PRIMEIRO listamos
// os modelos que ESTA chave pode usar (chamada rápida) e fazemos UMA
// chamada de geração com o melhor flash. Só se a listagem falhar é que
// tentamos no máximo 2 candidatos fixos. A voz não usa isto: ela já
// funciona e fica intacta.
const DISCOVERY_EXCLUDE = /(tts|image|imagen|veo|live|audio|embedding|embed|aqa|robotics|computer-use|deep-research)/i;
// Escolhido + no máximo 1 reserva, se o escolhido for recusado.
const MAX_DISCOVERED_TRIES = 2;
const MAX_FIXED_TRIES = 2;

// Modelo descoberto que já funcionou nesta instância da função: nas
// próximas leituras ele é tentado logo no início, sem repetir as recusas.
let discoveredNoteModelCache = null;

function modelVersion(name) {
  const match = /gemini-(\d+(?:\.\d+)?)/.exec(name);
  return match ? parseFloat(match[1]) : 0;
}

// Ordena candidatos descobertos: flash comum antes de flash-lite, flash
// antes de outros (pro etc.), versão mais nova primeiro, estável antes
// de preview na mesma versão.
function rankDiscoveredModels(names) {
  function category(name) {
    if (/flash/.test(name) && !/flash-lite/.test(name)) return 0;
    if (/flash-lite/.test(name)) return 1;
    return 2;
  }
  return names.slice().sort((a, b) => {
    if (category(a) !== category(b)) return category(a) - category(b);
    if (modelVersion(a) !== modelVersion(b)) return modelVersion(b) - modelVersion(a);
    const previewA = /preview|exp/.test(a) ? 1 : 0;
    const previewB = /preview|exp/.test(b) ? 1 : 0;
    if (previewA !== previewB) return previewA - previewB;
    return a.localeCompare(b);
  });
}

// Lista os modelos que a chave enxerga (UMA chamada) e filtra os
// utilizáveis para ler nota: Gemini com generateContent, sem
// tts/imagem/áudio/embedding etc. Retorna { models, found } — models traz
// no máximo o escolhido + 1 reserva; found é quantos utilizáveis existem.
// Se GEMINI_MODEL estiver definida e constar na lista, ela é a escolhida.
async function discoverNoteModels(alreadyTried) {
  const usable = [];
  const url = 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=200';
  let response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { 'x-goog-api-key': getGeminiApiKey() }
    });
  } catch (e) {
    const err = new Error('rede-indisponivel');
    err.code = 'rede_indisponivel';
    err.status = 502;
    err.userMessage = 'Não consegui falar com o Gemini agora (rede indisponível ou tempo esgotado).';
    throw err;
  }
  if (!response.ok) {
    let signals = { message: '', status: '', reasons: '' };
    try {
      signals = upstreamErrorSignals(await response.json());
    } catch (e) { /* corpo não-JSON: classifica só pelo status HTTP */ }
    throw classifyGeminiError(response.status, null, signals);
  }
  let data;
  try {
    data = await response.json();
  } catch (e) {
    const err = new Error('resposta-invalida');
    err.code = 'resposta_invalida';
    err.status = 502;
    err.userMessage = 'O Gemini respondeu algo que não consegui entender.';
    throw err;
  }
  const models = Array.isArray(data && data.models) ? data.models : [];
  for (const entry of models) {
    const rawName = String((entry && entry.name) || '');
    const name = rawName.replace(/^models\//, '').trim();
    if (!name.startsWith('gemini-')) continue;
    if (DISCOVERY_EXCLUDE.test(name)) continue;
    const methods = (entry && (entry.supportedGenerationMethods
      || entry.supported_generation_methods)) || [];
    if (!Array.isArray(methods) || !methods.includes('generateContent')) continue;
    if (!usable.includes(name)) usable.push(name);
  }
  let ranked = rankDiscoveredModels(usable);
  const configured = String(process.env.GEMINI_MODEL || '').trim();
  if (configured && ranked.includes(configured)) {
    ranked = [configured].concat(ranked.filter(name => name !== configured));
  }
  return {
    found: ranked.length,
    models: ranked.filter(name => !alreadyTried.includes(name)).slice(0, MAX_DISCOVERED_TRIES)
  };
}

// Leitura da nota, caminho curto (proteção principal contra timeout):
// - modelo em cache que já funcionou nesta instância: 1 chamada;
// - caminho normal: listagem de modelos + 1 geração = 2 chamadas
//   (se o escolhido for recusado como modelo, no máximo +1 reserva);
// - listagem falhou: no máximo 2 candidatos fixos atuais.
// Chave recusada/sem permissão/quota/rede na geração param na hora.
async function callGeminiNoteWithDiscovery(models, payload) {
  const tried = [];

  if (discoveredNoteModelCache) {
    try {
      const call = await tryModels([discoveredNoteModelCache], payload, tried);
      call.discovered = true;
      return call;
    } catch (e) {
      if (!e.isModelError) throw e;
      discoveredNoteModelCache = null; // parou de funcionar: esquece e redescobre
    }
  }
  const cacheFailed = tried.length > 0;

  let discovery = null;
  let discoveryError = null;
  try {
    discovery = await discoverNoteModels(tried);
  } catch (e) {
    discoveryError = e;
  }

  if (discoveryError) {
    // Sem listagem, reserva curta: no máximo 2 candidatos fixos atuais.
    try {
      const call = await tryModels(models.slice(0, MAX_FIXED_TRIES), payload, tried);
      discoveredNoteModelCache = call.model;
      call.discovered = false;
      call.discovery = {
        tentada: true,
        modelosUtilizaveis: 0,
        erro: discoveryError.code || 'gemini_erro'
      };
      return call;
    } catch (e) {
      e.modelsTried = tried.slice();
      e.discovery = {
        tentada: true,
        modelosUtilizaveis: 0,
        erro: discoveryError.code || 'gemini_erro'
      };
      if (e.isModelError) {
        e.userMessage = 'Nenhum modelo de leitura foi aceito pelo Google e a '
          + 'busca automática de modelos também falhou (' + e.discovery.erro + '). '
          + 'Modelos tentados: ' + tried.join(', ') + '.';
      }
      throw e;
    }
  }

  if (!discovery.models.length) {
    const err = new Error('modelo-invalido');
    err.code = 'modelo_invalido';
    err.isModelError = true;
    err.status = 502;
    err.model = tried.length ? tried[tried.length - 1] : null;
    err.modelsTried = tried.slice();
    err.discovery = { tentada: true, modelosUtilizaveis: discovery.found };
    err.userMessage = discovery.found
      ? 'Nenhum modelo de leitura foi aceito pelo Google. A busca automática achou '
        + discovery.found + ' modelo(s) utilizável(is), mas todos já tinham sido tentados.'
        + (tried.length ? ' Modelos tentados: ' + tried.join(', ') + '.' : '')
      : 'A busca automática não encontrou nenhum modelo de leitura utilizável '
        + 'para esta chave.';
    throw err;
  }

  // Escolhido + no máximo 1 reserva. Se já gastamos 1 chamada no cache
  // que falhou, fica só o escolhido, para o total continuar curto.
  const candidates = cacheFailed ? discovery.models.slice(0, 1) : discovery.models;
  try {
    const call = await tryModels(candidates, payload, tried);
    discoveredNoteModelCache = call.model;
    call.discovered = true;
    call.discovery = { tentada: true, modelosUtilizaveis: discovery.found };
    return call;
  } catch (e) {
    e.modelsTried = tried.slice();
    e.discovery = { tentada: true, modelosUtilizaveis: discovery.found };
    if (e.isModelError) {
      e.userMessage = 'Nenhum modelo de leitura foi aceito pelo Google, nem o(s) '
        + 'encontrado(s) pela busca automática. '
        + 'Modelos tentados: ' + tried.join(', ') + '.';
    }
    throw e;
  }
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
  // Se a descoberta automática rodou, diz se achou modelo utilizável.
  if (err.discovery) payload.descoberta = err.discovery;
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
  callGeminiNoteWithDiscovery,
  discoverNoteModels,
  rankDiscoveredModels,
  noteModels,
  voiceModels,
  classifyGeminiError,
  looksLikeModelError,
  sendGeminiError,
  _rateLimitBuckets: rateLimitBuckets,
  _resetDiscoveredNoteModelCache: () => { discoveredNoteModelCache = null; }
};
