// Conexión con proveedores de IA, llamando a su API directamente desde el navegador.
//
// La clave se guarda solo en este móvil (ver aiconfig.js). Cada proveedor tiene su
// formato; aquí se traduce todo a lo mismo: system + lista de mensajes → texto.

export const PROVIDERS = {
  none: { label: 'Ninguno' },
  anthropic: { label: 'Anthropic (Claude)', model: 'claude-haiku-5-5', keyHint: 'sk-ant-…' },
  openai: { label: 'OpenAI', model: 'gpt-6-luna', keyHint: 'sk-…' },
  gemini: { label: 'Google Gemini', model: 'gemini-3.5-flash-lite', keyHint: 'AIza…' },
  custom: {
    label: 'Compatible con OpenAI (URL propia)',
    model: '',
    keyHint: 'opcional',
    needsUrl: true, // OpenRouter, tu propio proxy, LM Studio con HTTPS…
  },
};

const TIMEOUT_MS = 25000;

// cfg: { provider, key, model, baseUrl }
export function isConfigured(cfg) {
  if (!cfg || !PROVIDERS[cfg.provider] || cfg.provider === 'none') return false;
  if (cfg.provider === 'custom') return !!(cfg.baseUrl && cfg.model);
  return !!cfg.key;
}

const trimSlash = (url) => String(url || '').trim().replace(/\/+$/, '');

function modelOf(cfg) {
  return (cfg.model || PROVIDERS[cfg.provider].model || '').trim();
}

async function request(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('La IA ha tardado demasiado en contestar.');
    throw new Error(
      'No se pudo conectar con la IA. ¿Hay internet? Si el proveedor no acepta llamadas ' +
        'desde el navegador (CORS), usa OpenRouter o un proxy con «Compatible con OpenAI».',
    );
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try {
    data = await res.json();
  } catch (err) {
    // sin cuerpo JSON
  }
  if (!res.ok) {
    const msg = (data && (data.error?.message || data.message)) || res.statusText || 'error';
    throw new Error(`${res.status}: ${msg}`);
  }
  return data;
}

// --- Petición de chat ------------------------------------------------------

// messages: [{ role: 'user' | 'assistant', content: '…' }]
export async function chat(cfg, system, messages) {
  const model = modelOf(cfg);
  if (!model) throw new Error('Falta el modelo en los ajustes de IA.');

  if (cfg.provider === 'anthropic') {
    const data = await request('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: anthropicHeaders(cfg),
      body: JSON.stringify({ model, max_tokens: 400, system, messages }),
    });
    return (data.content || [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('');
  }

  if (cfg.provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const data = await request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.key.trim() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });
    const parts = data.candidates?.[0]?.content?.parts || [];
    return parts.map((p) => p.text || '').join('');
  }

  // OpenAI y cualquier API compatible (OpenRouter, proxies…)
  const base = cfg.provider === 'openai' ? 'https://api.openai.com/v1' : trimSlash(cfg.baseUrl);
  const body = { model, messages: [{ role: 'system', content: system }, ...messages] };
  if (cfg.provider === 'openai') body.response_format = { type: 'json_object' };
  const data = await request(`${base}/chat/completions`, {
    method: 'POST',
    headers: openaiHeaders(cfg),
    body: JSON.stringify(body),
  });
  return data.choices?.[0]?.message?.content || '';
}

// --- Lista de modelos (para no depender de nombres que cambian) -----------

export async function listModels(cfg) {
  if (cfg.provider === 'anthropic') {
    const data = await request('https://api.anthropic.com/v1/models?limit=100', {
      headers: anthropicHeaders(cfg),
    });
    return (data.data || []).map((m) => m.id);
  }
  if (cfg.provider === 'gemini') {
    const data = await request('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': cfg.key.trim() },
    });
    return (data.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''));
  }
  const base = cfg.provider === 'openai' ? 'https://api.openai.com/v1' : trimSlash(cfg.baseUrl);
  const data = await request(`${base}/models`, { headers: openaiHeaders(cfg) });
  return (data.data || []).map((m) => m.id).sort();
}

function anthropicHeaders(cfg) {
  return {
    'content-type': 'application/json',
    'x-api-key': cfg.key.trim(),
    'anthropic-version': '2023-06-01',
    // Anthropic exige esta cabecera para llamadas desde una web
    'anthropic-dangerous-direct-browser-access': 'true',
  };
}

function openaiHeaders(cfg) {
  const headers = { 'content-type': 'application/json' };
  if (cfg.key && cfg.key.trim()) headers.authorization = `Bearer ${cfg.key.trim()}`;
  return headers;
}

// --- Respuesta del robot ---------------------------------------------------

// La IA debe contestar {"decir": "…", "expresion": "…"}. Somos tolerantes:
// aceptamos texto alrededor del JSON, nombres en inglés o texto sin JSON.
// allowedGestures (opcional): si la IA añade un "gesto" de esa lista, se devuelve en gesture
// allowedActions (opcional): lo mismo con "accion" (commands.js), que se devuelve en action
export function parseReply(text, allowedExpressions, allowedGestures = [], allowedActions = []) {
  const raw = String(text || '').trim();
  let obj = null;
  try {
    obj = JSON.parse(raw);
  } catch (err) {
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        obj = JSON.parse(raw.slice(start, end + 1));
      } catch (err2) {
        obj = null;
      }
    }
  }
  let say = obj ? obj.decir ?? obj.say ?? obj.texto ?? obj.text ?? '' : raw;
  let expression = obj ? obj.expresion ?? obj.expresión ?? obj.expression ?? 'neutral' : 'neutral';
  say = String(say).replace(/\s+/g, ' ').trim();
  expression = String(expression).trim().toLowerCase();
  if (!allowedExpressions.includes(expression)) expression = 'happy';
  const reply = { say, expression };
  const gesture = obj ? obj.gesto ?? obj.gesture : null;
  if (gesture) {
    const g = plain(gesture);
    if (allowedGestures.includes(g)) reply.gesture = g;
  }
  const action = obj ? obj.accion ?? obj.acción ?? obj.action : null;
  if (action) {
    const a = plain(action);
    if (allowedActions.includes(a)) reply.action = a;
  }
  return reply;
}

// "Música" → "musica", "lágrima" → "lagrima"
function plain(name) {
  return String(name).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
