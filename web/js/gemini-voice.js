// Voz natural con Gemini TTS (opcional, se elige en ⚙ → Voz y sonido).
//
// Envía a Google el texto que va a decir el robot y recibe un WAV, que suena
// por el mismo camino que los silbidos (chirps.js), así que respeta el volumen.
// El modelo lee el texto tal cual; el tono va aparte, en "style".

import { splitSentences } from './voice.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';
export const GEMINI_VOICE_MODEL = 'gemini-3.8-flash-lite-tts';

// Algunas de las 30 voces generales. No tienen acento de España: el acento es
// propio de cada voz y no se puede pedir en "style". Las de España salen del
// catálogo de Google (listSpainVoices).
export const GEMINI_VOICES = {
  Leda: 'juvenil',
  Puck: 'animada',
  Fenrir: 'entusiasta',
  Laomedeia: 'alegre',
  Sadachbia: 'vivaracha',
  Zephyr: 'brillante',
  Achird: 'simpática',
  Zubenelgenubi: 'informal',
  Sulafat: 'cálida',
  Achernar: 'suave',
};

const STYLES = {
  happy: 'cheerful and warm',
  excited: 'very excited, energetic and fast',
  content: 'calm, relaxed and pleased',
  love: 'tender and affectionate',
  wink: 'playful and mischievous',
  sad: 'sad, soft and slow',
  angry: 'grumpy and angry, but harmless',
  annoyed: 'slightly annoyed, unimpressed',
  surprised: 'surprised and amazed',
  scared: 'scared, trembling and hurried',
  curious: 'curious and intrigued',
  suspicious: 'suspicious, slow and low',
  focused: 'thoughtful and concentrated',
  bored: 'bored and flat',
  sleepy: 'sleepy, slow and yawning',
  dizzy: 'dizzy and confused',
};

const TIMEOUT_MS = 12000;
const PAUSE_MS = 60000; // tras un fallo, este rato habla con la voz del móvil
const CACHE_MAX = 30;   // las reacciones repiten frases: no se piden dos veces

export function styleFor(mood) {
  return `${STYLES[mood] || 'friendly'}, natural and conversational`;
}

export function buildRequest(text, { voice, mood }) {
  return {
    model: GEMINI_VOICE_MODEL,
    input: [{
      type: 'user_input',
      // "<" y ">" marcarían etiquetas de sonido
      content: [{ type: 'text', text: text.replace(/[<>]/g, ' '), annotations: [{ type: 'speech_metadata', style: styleFor(mood) }] }],
    }],
    response_format: { type: 'audio', mime_type: 'audio/wav' },
    generation_config: { speech_config: [{ voice }] },
    store: false, // que Google no guarde la petición para consultarla después
  };
}

// Respuesta de la API → bytes del WAV
export function readAudio(data) {
  const parts = (data?.steps || []).filter((s) => s.type === 'model_output').flatMap((s) => s.content || []);
  const audio = parts.filter((c) => c.type === 'audio' && c.data).pop();
  if (!audio) throw new Error('la respuesta no trae audio');
  return Uint8Array.from(atob(audio.data), (c) => c.charCodeAt(0)).buffer;
}

// En qué momento (s) empieza cada frase, repartiendo la duración según su longitud
export function sentenceTimes(sentences, duration) {
  const total = sentences.reduce((n, s) => n + s.length, 0) || 1;
  let done = 0;
  return sentences.map((s) => {
    const at = (done / total) * duration;
    done += s.length;
    return at;
  });
}

function apiError(res, data) {
  const body = Array.isArray(data) ? data[0] : data;
  return new Error(`${res.status}: ${body?.error?.message || res.statusText || 'error'}`);
}

// Voces del catálogo con castellano de España: [{ id, label, text }]
// (text: descripción en inglés de Google, para elegir una por defecto)
export async function listSpainVoices(key) {
  const res = await fetch(`${BASE}/voices?language_code=es-ES&page_size=1000`, { headers: { 'x-goog-api-key': key.trim() } });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw apiError(res, data);
  return (data?.voices || [])
    .filter((v) => v.id && String(v.language_code).toLowerCase() === 'es-es')
    .map((v) => {
      const gender = { female: 'mujer', male: 'hombre', neutral: 'neutra' }[String(v.gender).toLowerCase()];
      const pitch = { low: 'grave', medium: 'media', high: 'aguda' }[String(v.pitch).toLowerCase()];
      const about = [gender, pitch].filter(Boolean).join(', ');
      return {
        id: v.id,
        label: `${v.display_name || v.id}${about ? ` (${about})` : ''}`,
        text: [v.pitch, v.persona, v.context, v.description].filter(Boolean).join(' ').toLowerCase(),
      };
    });
}

// La que mejor le va a un robot pequeño: aguda, joven, simpática
export function pickRobotVoice(voices) {
  const score = (v) => (v.text.match(/\b(high|young|youthful|child\w*|cute|playful|cheerful|friendly|upbeat|bright|conversational)\b/g) || []).length;
  return voices.reduce((best, v) => (!best || score(v) > score(best) ? v : best), null);
}

export class GeminiVoice {
  // chirps: quien tiene el contexto de audio y el volumen
  constructor(chirps) {
    this.chirps = chirps;
    this.cache = new Map();
    this.pausedUntil = 0;
    this.current = null; // petición en marcha
  }

  get paused() {
    return performance.now() < this.pausedUntil;
  }

  // Pide el audio. Devuelve null si se cancela con stop(); si falla, lanza un error.
  async prepare(text, { key, voice, mood }) {
    this.stop();
    if (!this.chirps.ready) throw new Error('el audio aún no está activado');
    const id = `${voice}|${mood}|${text}`;
    if (this.cache.has(id)) return this.cache.get(id);

    const job = { controller: new AbortController(), cancelled: false };
    this.current = job;
    const timer = setTimeout(() => job.controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(`${BASE}/interactions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key.trim() },
        body: JSON.stringify(buildRequest(text, { voice, mood })),
        signal: job.controller.signal,
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw apiError(res, data);
      const buffer = await this.chirps.ctx.decodeAudioData(readAudio(data));
      if (job.cancelled) return null;
      this.cache.set(id, buffer);
      if (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value);
      return buffer;
    } catch (err) {
      if (job.cancelled) return null;
      this.pausedUntil = performance.now() + PAUSE_MS;
      throw err.name === 'AbortError' ? new Error('ha tardado demasiado') : err;
    } finally {
      clearTimeout(timer);
      if (this.current === job) this.current = null;
    }
  }

  // Suena el audio y avisa de cada frase para los subtítulos
  async play(buffer, text, { onSentence } = {}) {
    const sentences = splitSentences(text);
    const timers = onSentence
      ? sentenceTimes(sentences, buffer.duration).map((at, i) => setTimeout(onSentence, at * 1000, sentences[i]))
      : [];
    try {
      await this.chirps.play(buffer);
    } finally {
      timers.forEach(clearTimeout);
    }
  }

  // Cancela la petición en marcha (lo que ya suena lo corta chirps.stop)
  stop() {
    if (!this.current) return;
    this.current.cancelled = true;
    this.current.controller.abort();
    this.current = null;
  }
}
