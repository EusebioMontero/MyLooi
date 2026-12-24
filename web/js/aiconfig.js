// Ajustes de la IA, guardados aparte de los demás ajustes (así «Restaurar
// ajustes» no borra las claves). Se guarda una clave y un modelo por proveedor
// para poder cambiar de uno a otro sin volver a escribirlos.

const KEY = 'mylooi.ai.v1';

export const DEFAULT_PERSONALITY =
  'Eres juguetón, curioso y cariñoso. Te encanta hacer preguntas y contar curiosidades.';

export const CHIRPS = 'chirps'; // valor de voiceURI para los silbidos robóticos
export const GEMINI = 'gemini'; // valor de voiceURI para la voz natural de Gemini
const VERSION = 2;

const DEFAULTS = {
  version: VERSION,
  provider: 'none',
  keys: {},      // { anthropic: 'sk-ant-…', … }
  models: {},    // { anthropic: 'claude-haiku-5-5', … }
  baseUrl: '',   // solo para «Compatible con OpenAI»
  personality: DEFAULT_PERSONALITY,
  // 'chirps' = silbidos robóticos; 'gemini' = voz natural por internet; '' = voz sintética automática en español;
  // cualquier otro valor = una voz concreta del sintetizador
  voiceURI: CHIRPS,
  spainVoices: [], // voces de España del catálogo de Gemini (gemini-voice.js)
  geminiVoice: 'Leda', // la clave es keys.gemini, la misma que para charlar
  pitch: 1,      // tono (en los silbidos, 1 = normal)
  rate: 1,       // velocidad
};

export function loadAiConfig() {
  try {
    const raw = localStorage.getItem(KEY);
    const data = raw ? JSON.parse(raw) : {};
    const config = { ...DEFAULTS, ...data, keys: { ...(data.keys || {}) }, models: { ...(data.models || {}) } };
    if (!data.version || data.version < 2) {
      // Versión 2: la voz por defecto pasa a ser de silbidos robóticos
      config.voiceURI = CHIRPS;
      config.pitch = 1;
      config.rate = 1;
    }
    config.version = VERSION;
    return config;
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
