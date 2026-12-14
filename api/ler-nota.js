// Lê foto de nota fiscal/recibo com o Gemini (visão) e devolve os itens
// separados para a prévia editável do app. Roda só no servidor (Vercel);
// a chave vem da variável de ambiente GEMINI_API_KEY, nunca do código.
const {
  sendJson, sendError, readJsonBody, guardRequest, callGeminiNoteWithDiscovery, noteModels, sendGeminiError
} = require('./_gemini');

const MAX_BODY_BYTES = 4 * 1024 * 1024; // teto da Vercel é ~4,5 MB
const MAX_IMAGE_BASE64_CHARS = 3_500_000; // ~2,6 MB de imagem
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const CATEGORIES = [
  'Informática & Cabos',
  'Eletrônicos & Inversores',
  'Ferramentas & Acessórios',
  'Vestuário & Camisas',
  'Calças & Moda',
  'Cosméticos & Perfumaria'
];

const PROMPT = [
  'Você lê foto de nota fiscal brasileira (DANFE) ou recibo para um app de estoque.',
  'Extraia SOMENTE os produtos vendidos, um item por linha da tabela de produtos.',
  'Para cada produto, devolva: name (nome limpo do produto, SEM código, NCM, CST, CFOP,',
  'unidade ou quantidade grudada; mantenha modelo e medida, ex.: KP-552, CAT.6, 300 Metros),',
  'quantity (quantidade comprada), unitPrice (valor unitário em reais),',
  'totalPrice (valor total do item em reais) e category (uma destas: ' + CATEGORIES.join('; ') + ').',
  'IGNORE completamente: imposto, ICMS, FCP, IPI, PIS, COFINS, base de cálculo, frete,',
  'transportador, seguro, desconto, total da nota, dados do emitente/destinatário e endereço.',
  'Confira a conta: quantity × unitPrice deve ser igual a totalPrice.',
  'NÃO invente produto, quantidade nem preço. Se um valor estiver ilegível, omita o item.',
  'Se não houver nenhum produto legível na foto, devolva items como lista vazia.',
  'A foto pode estar de lado ou de cabeça para baixo: leia mesmo assim.'
].join(' ');

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          quantity: { type: 'NUMBER' },
          unitPrice: { type: 'NUMBER' },
          totalPrice: { type: 'NUMBER' },
          category: { type: 'STRING' }
        },
        required: ['name', 'quantity', 'unitPrice', 'totalPrice']
      }
    },
    totalGeral: { type: 'NUMBER' }
  },
  required: ['items']
};

// Nome com cara de imposto/cabeçalho nunca vira produto, mesmo se a IA errar.
const NON_PRODUCT_PATTERN = /(imposto|icms|fcp|issqn|\bipi\b|\bpis\b|cofins|base de c[aá]lculo|valor do|valor da|total da nota|total dos produtos|frete|transportador|log[ií]stica|seguro|desconto|outras despesas|emitente|destinat[aá]rio|endere[cç]o|cnpj|munic[ií]pio)/i;

function round2(value) {
  return Math.round(value * 100) / 100;
}

function cleanName(name) {
  return String(name || '')
    .replace(/[\[\](){}|]/g, ' ')
    .replace(/\b\d{7,}\b/g, ' ') // NCM/código longo grudado
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

// Valida e arruma o que a IA devolveu. Nada aqui inventa item: só descarta
// lixo e confere a conta quantidade × unitário = total.
function sanitizeItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  const items = [];
  for (const raw of rawItems.slice(0, 100)) {
    if (!raw || typeof raw !== 'object') continue;
    const name = cleanName(raw.name);
    const letters = (name.match(/[A-Za-zÀ-ÿ]/g) || []).length;
    if (!name || letters < 3 || NON_PRODUCT_PATTERN.test(name)) continue;

    let quantity = Number(raw.quantity);
    let unitPrice = Number(raw.unitPrice);
    let totalPrice = Number(raw.totalPrice);
    if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) continue;
    if (quantity <= 0 || unitPrice < 0) continue;
    quantity = Math.max(1, Math.round(quantity));
    unitPrice = round2(unitPrice);
    if (!Number.isFinite(totalPrice) || totalPrice < 0) totalPrice = round2(quantity * unitPrice);
    totalPrice = round2(totalPrice);
    if (unitPrice === 0 && totalPrice === 0) continue;

    const expected = round2(quantity * unitPrice);
    const diff = Math.abs(totalPrice - expected);
    let needsReview = false;
    let reviewNote = '';
    if (diff > 0.005 && diff <= Math.max(0.10, expected * 0.02)) {
      // Centavo trocado na leitura: vale a conta.
      totalPrice = expected;
      needsReview = true;
      reviewNote = 'Total ajustado pela conta quantidade × unitário. Confira.';
    } else if (diff > Math.max(0.10, expected * 0.02)) {
      needsReview = true;
      reviewNote = 'Quantidade × unitário não fecha com o total lido. Confira.';
    }

    items.push({
      name,
      quantity,
      unitPrice,
      totalPrice,
      category: CATEGORIES.includes(raw.category) ? raw.category : null,
      needsReview,
      reviewNote
    });
  }
  // Em nota grande, item de centavos é lixo de leitura, não produto.
  if (items.length >= 4) {
    return items.filter(item => item.unitPrice >= 0.5 && item.totalPrice >= 0.5);
  }
  return items;
}

function extractJsonText(geminiResponse) {
  const candidates = geminiResponse && geminiResponse.candidates;
  if (!Array.isArray(candidates) || !candidates.length) return '';
  const parts = candidates[0] && candidates[0].content && candidates[0].content.parts;
  if (!Array.isArray(parts)) return '';
  return parts.map(part => (part && part.text) || '').join('');
}

async function handler(req, res) {
  if (!guardRequest(req, res, 'ler-nota')) return;

  let body;
  try {
    body = await readJsonBody(req, MAX_BODY_BYTES);
  } catch (e) {
    if (e && e.code === 'payload_grande') {
      return sendError(res, 413, 'payload_grande',
        'A foto ficou grande demais para enviar. Tire outra foto ou aproxime menos.');
    }
    return sendError(res, 400, 'imagem_invalida', 'Não consegui receber a foto enviada.');
  }

  const imageBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64 : '';
  const mimeType = ALLOWED_MIME_TYPES.includes(body.mimeType) ? body.mimeType : 'image/jpeg';
  if (!imageBase64 || !/^[A-Za-z0-9+/=\s]+$/.test(imageBase64)) {
    return sendError(res, 400, 'imagem_invalida', 'A foto enviada está vazia ou inválida.');
  }
  if (imageBase64.length > MAX_IMAGE_BASE64_CHARS) {
    return sendError(res, 413, 'payload_grande',
      'A foto ficou grande demais para enviar. Tire outra foto ou aproxime menos.');
  }

  let geminiResponse;
  let modelUsed = null;
  let modelDiscovered = false;
  try {
    // Caminho curto: lista os modelos da chave e gera com o melhor
    // flash (2 chamadas); cache de instância reduz para 1.
    const call = await callGeminiNoteWithDiscovery(noteModels(), {
      contents: [{
        parts: [
          { text: PROMPT },
          { inlineData: { mimeType, data: imageBase64.replace(/\s/g, '') } }
        ]
      }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA
      }
    });
    geminiResponse = call.result;
    modelUsed = call.model;
    modelDiscovered = Boolean(call.discovered);
  } catch (e) {
    return sendGeminiError(res, e);
  }

  let parsed;
  try {
    parsed = JSON.parse(extractJsonText(geminiResponse));
  } catch (e) {
    return sendError(res, 502, 'resposta_invalida',
      'A IA respondeu algo que não consegui entender. Tente outra foto.');
  }

  const items = sanitizeItems(parsed && parsed.items);
  const totalGeral = round2(items.reduce((acc, item) => acc + item.totalPrice, 0));
  return sendJson(res, 200, {
    items, totalGeral, source: 'gemini', modeloUsado: modelUsed, modeloDescoberto: modelDiscovered
  });
}

module.exports = handler;
// Equivalente CommonJS de `export const config = { maxDuration: 60 }`
// para função Node na Vercel; não quebra require/testes locais.
module.exports.config = { maxDuration: 60 };
module.exports._test = { sanitizeItems, cleanName, extractJsonText, PROMPT, RESPONSE_SCHEMA };
