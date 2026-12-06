// Ajustes de la IA, guardados aparte de los demás ajustes (así «Restaurar
// ajustes» no borra las claves). Se guarda una clave y un modelo por proveedor
// para poder cambiar de uno a otro sin volver a escribirlos.

const KEY = 'mylooi.ai.v1';

export const DEFAULT_PERSONALITY =
  'Eres juguetón, curioso y cariñoso. Te encanta hacer preguntas y contar curiosidades.';

const DEFAULTS = {
  provider: 'none',
  keys: {},      // { anthropic: 'sk-ant-…', … }
  models: {},    // { anthropic: 'claude-haiku-5-5', … }
  baseUrl: '',   // solo para «Compatible con OpenAI»
  personality: DEFAULT_PERSONALITY,
  voiceURI: '',  // voz del sintetizador (vacío = la primera en español)
  pitch: 1.3,    // tono de la voz (más alto = más «robotito»)
  rate: 1.05,    // velocidad
};

export function loadAiConfig() {
  try {
    const raw = localStorage.getItem(KEY);
    const data = raw ? JSON.parse(raw) : {};
    return { ...DEFAULTS, ...data, keys: { ...(data.keys || {}) }, models: { ...(data.models || {}) } };
  } catch (err) {
    return { ...DEFAULTS, keys: {}, models: {} };
  }
}

export function saveAiConfig(config) {
  try {
    localStorage.setItem(KEY, JSON.stringify(config));
  } catch (err) {
    console.warn('[ai] no se pudieron guardar los ajustes', err);
  }
}

// Lo que necesita ai.js para el proveedor elegido
export function activeProvider(config, defaultModel = '') {
  const p = config.provider;
  return {
    provider: p,
    key: config.keys[p] || '',
    model: config.models[p] || defaultModel,
    baseUrl: config.baseUrl,
  };
}
