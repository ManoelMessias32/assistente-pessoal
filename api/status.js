// Diagnóstico seguro da nuvem: diz se a chave está configurada e quais
// modelos serão tentados, SEM revelar a chave nem qualquer trecho dela.
// GET /api/status → { ok, chaveConfigurada, modeloNota, modeloVoz, ... }
const {
  sendJson, sendError, isAllowedOrigin, isRateLimited, noteModels, voiceModels, getGeminiApiKey
} = require('./_gemini');

function handler(req, res) {
  if (req.method !== 'GET') {
    return sendError(res, 405, 'metodo_nao_permitido', 'Use GET para verificar o status da nuvem.');
  }
  if (!isAllowedOrigin(req)) {
    return sendError(res, 403, 'origem_nao_permitida', 'Esta função só aceita chamadas do próprio app.');
  }
  if (isRateLimited(req, 'status')) {
    return sendError(res, 429, 'muitas_requisicoes', 'Muitas chamadas seguidas. Espere um minuto e tente de novo.');
  }
  const modelosNota = noteModels();
  const modelosVoz = voiceModels();
  return sendJson(res, 200, {
    ok: true,
    chaveConfigurada: Boolean(getGeminiApiKey()),
    modeloNota: modelosNota[0],
    modeloVoz: modelosVoz[0],
    modelosNota,
    modelosVoz
  });
}

module.exports = handler;
