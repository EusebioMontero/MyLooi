// "Idioma robot": silbidos y pitidos sintetizados con la Web Audio API.
//
// No dice palabras: cada frase se convierte en una ráfaga de pitidos con tantas
// "sílabas" como la frase, y el tono, la velocidad y el timbre dependen de la
// emoción. Las preguntas acaban subiendo. La misma frase suena siempre igual,
// porque los números aleatorios salen de la propia frase.

// base: tono central (Hz) · spread: variación de tono (octavas) · speed: ritmo
// glide: cuánto se desliza cada pitido · up: tendencia a subir (+) o bajar (-)
// type: forma de onda · vib/vibDepth: vibrato · gain: volumen relativo
const MOODS = {
  neutral:    { base: 1300, spread: 0.45, speed: 1.0,  glide: 0.3,  up: 0 },
  happy:      { base: 1600, spread: 0.5,  speed: 1.15, glide: 0.45, up: 0.3 },
  excited:    { base: 1900, spread: 0.6,  speed: 1.35, glide: 0.55, up: 0.5 },
  content:    { base: 1100, spread: 0.25, speed: 0.85, glide: 0.2,  up: 0.1, vib: 6, vibDepth: 0.02 },
  love:       { base: 1250, spread: 0.3,  speed: 0.8,  glide: 0.35, up: 0.2, vib: 7, vibDepth: 0.03 },
  wink:       { base: 1600, spread: 0.45, speed: 1.2,  glide: 0.4,  up: 0.4 },
  sad:        { base: 750,  spread: 0.25, speed: 0.7,  glide: 0.35, up: -0.5, type: 'triangle', vib: 5, vibDepth: 0.03 },
  angry:      { base: 380,  spread: 0.3,  speed: 1.3,  glide: 0.1,  up: -0.1, type: 'square', gain: 0.45 },
  annoyed:    { base: 650,  spread: 0.2,  speed: 0.9,  glide: 0.1,  up: -0.2, type: 'triangle' },
  surprised:  { base: 1500, spread: 0.5,  speed: 1.1,  glide: 0.7,  up: 0.8 },
  scared:     { base: 1700, spread: 0.4,  speed: 1.5,  glide: 0.2,  up: 0.1, vib: 18, vibDepth: 0.06 },
  curious:    { base: 1300, spread: 0.4,  speed: 1.0,  glide: 0.45, up: 0.45 },
  suspicious: { base: 900,  spread: 0.25, speed: 0.85, glide: 0.2,  up: -0.1, type: 'triangle' },
  focused:    { base: 1000, spread: 0.2,  speed: 0.9,  glide: 0.15, up: 0 },
  bored:      { base: 700,  spread: 0.15, speed: 0.7,  glide: 0.15, up: -0.3 },
  sleepy:     { base: 600,  spread: 0.15, speed: 0.6,  glide: 0.2,  up: -0.4 },
  sleeping:   { base: 500,  spread: 0.1,  speed: 0.5,  glide: 0.2,  up: -0.4 },
  dizzy:      { base: 1100, spread: 0.6,  speed: 0.9,  glide: 0.8,  up: -0.2, vib: 4, vibDepth: 0.15 },
};

// Generador de números aleatorios con semilla (mulberry32)
function seeded(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function countSyllables(text) {
  const groups = String(text).match(/[aeiouáéíóúü]+/gi);
  return groups ? groups.length : 1;
}

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class Chirps {
  // ctx opcional: para grabar a un fichero se le pasa un OfflineAudioContext
  constructor(ctx = null) {
    this.ctx = ctx;
    this.master = null;
    this.volume = 0.8;
    this.cancelled = false;
    this.active = new Set(); // osciladores programados (para poder cortarlos)
    if (ctx) this._wire();
  }

  // Los navegadores solo dejan sonar audio después de un toque: llamar en uno
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this._wire();
    }
    this._wake();
    return true;
  }

  // Reanuda el audio si el navegador lo pausó (nunca en un contexto de grabación)
  _wake() {
    const offline = typeof OfflineAudioContext !== 'undefined' && this.ctx instanceof OfflineAudioContext;
    if (!offline && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  _wire() {
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    // El compresor evita que varios pitidos juntos saturen el altavoz
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp);
    comp.connect(this.ctx.destination);
  }

  setVolume(v) {
    this.volume = clamp(v, 0, 1);
    if (this.master) this.master.gain.value = this.volume;
  }

  get ready() {
    return !!this.ctx && this.ctx.state !== 'closed';
  }

  // Un pitido: tono que va de f0 a f1 en dur segundos
  tone(t, { f0, f1 = f0, dur, type = 'sine', vib = 0, vibDepth = 0, gain = 0.3 }) {
    const c = this.ctx;
    const osc = c.createOscillator();
    const env = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    if (vib) {
      const lfo = c.createOscillator();
      const depth = c.createGain();
      lfo.frequency.value = vib;
      depth.gain.value = f0 * vibDepth;
      lfo.connect(depth);
      depth.connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.05);
      this._track(lfo);
    }
    const attack = Math.min(0.012, dur / 3);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + attack);
    env.gain.setValueAtTime(gain, t + Math.max(attack, dur - 0.03));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(env);
    env.connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
    this._track(osc);
  }

  // Soplido de ruido filtrado (para olfatear): ráfaga de "fff" en torno a freq Hz
  noise(t, { dur, freq = 2500, q = 1.2, gain = 0.25 }) {
    const c = this.ctx;
    if (!c.createBuffer || !c.createBufferSource || !c.createBiquadFilter) return;
    if (!this.noiseBuffer) {
      const len = Math.round(c.sampleRate * 0.5);
      this.noiseBuffer = c.createBuffer(1, len, c.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = c.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = c.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * 0.8, t);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.3, t + dur); // la inspiración "sube"
    filter.Q.value = q;
    const env = c.createGain();
    env.gain.setValueAtTime(0.0001, t);
    env.gain.exponentialRampToValueAtTime(gain, t + dur * 0.35);
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(env);
    env.connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
    this._track(src);
  }

  // Suena una grabación (la voz de Gemini). Termina al acabar o al cortarla con stop().
  play(buffer) {
    this._wake();
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.master);
    this.active.add(src);
    return new Promise((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.active.delete(src);
        resolve();
      };
      // Por si el navegador pausa el audio y no avisa del final
      const timer = setTimeout(finish, buffer.duration * 1000 + 2000);
      src.onended = finish;
      src.start();
    });
  }

  _track(node) {
    this.active.add(node);
    node.onended = () => this.active.delete(node);
  }

  // Programa los pitidos de una frase a partir del instante t. Devuelve su duración (s).
  phrase(sentence, mood = 'neutral', t = this.ctx.currentTime, { pitch = 1, rate = 1 } = {}) {
    const m = { type: 'sine', vib: 0, vibDepth: 0, gain: 1, ...(MOODS[mood] || MOODS.neutral) };
    const rnd = seeded(`${mood}|${sentence}`);
    const speed = m.speed * rate;
    const question = /\?\s*$/.test(sentence);
    const exclaim = /!\s*$/.test(sentence);
    const words = sentence.trim().split(/\s+/).length;
    // Algo más de medio pitido por sílaba: suena a frase sin hacerse eterno
    const n = clamp(Math.round(countSyllables(sentence) * 0.55), 2, 14);
    const base = m.base * pitch;
    const wordBreaks = new Set();
    for (let w = 1; w < Math.min(words, n); w++) wordBreaks.add(Math.round((w * n) / words));

    const start = t;
    for (let i = 0; i < n; i++) {
      const last = i === n - 1;
      const progress = n > 1 ? i / (n - 1) : 0;
      const dur = (0.06 + rnd() * 0.11) / speed;
      const f0 = base * Math.pow(2, m.spread * (rnd() * 2 - 1) + m.up * progress * 0.5);
      let bend = (rnd() * 2 - 1) * m.glide + m.up * 0.3;
      let gain = 0.28 * m.gain;
      if (last && question) bend = 0.9;     // las preguntas acaban subiendo
      if (last && exclaim) {
        bend += 0.3;
        gain *= 1.25;
      }
      this.tone(t, { f0, f1: f0 * Math.pow(2, bend), dur, type: m.type, vib: m.vib, vibDepth: m.vibDepth, gain });
      // A veces un pitido doble, como un trino
      if (rnd() < 0.18 && !last) {
        t += dur + 0.015;
        const d2 = dur * 0.6;
        this.tone(t, { f0: f0 * 1.25, f1: f0 * 1.5, dur: d2, type: m.type, gain: gain * 0.8 });
        t += d2;
      } else {
        t += dur;
      }
      // Pausa: más larga entre "palabras"
      t += (wordBreaks.has(i + 1) ? 0.07 + rnd() * 0.06 : 0.02 + rnd() * 0.04) / speed;
    }
    return t - start;
  }

  // Dice el texto en "idioma robot", frase a frase. onSentence(frase) para los
  // subtítulos. Cada frase dura al menos lo que se tarda en leerla.
  async speak(sentences, { mood = 'neutral', pitch = 1, rate = 1, onSentence } = {}) {
    this.cancelled = false;
    for (const sentence of sentences) {
      if (this.cancelled) break;
      if (onSentence) onSentence(sentence);
      let dur = 0;
      if (this.ready) {
        this._wake();
        dur = this.phrase(sentence, mood, this.ctx.currentTime + 0.03, { pitch, rate });
      }
      const reading = sentence.length * 0.06; // ~16 letras por segundo
      await wait(Math.max(dur + 0.25, reading) * 1000);
    }
  }

  stop() {
    this.cancelled = true;
    // Corta lo que quede sonando o programado
    for (const node of this.active) {
      try {
        node.stop();
      } catch (err) {
        // ya parado
      }
    }
    this.active.clear();
  }

  // Efectos cortos para las reacciones
  // at: instante (s) en el reloj de audio; por defecto, ahora
  effect(name, at = null) {
    if (!this.ready) return;
    this._wake();
    const t = (at == null ? this.ctx.currentTime : at) + 0.02;
    const T = (dt, o) => this.tone(t + dt, o);
    switch (name) {
      case 'greet': // trino que sube
        T(0, { f0: 1200, f1: 1600, dur: 0.08 });
        T(0.1, { f0: 1500, f1: 2000, dur: 0.08 });
        T(0.2, { f0: 1800, f1: 2600, dur: 0.14 });
        break;
      case 'touch': {
        const f = 1300 + Math.random() * 700;
        T(0, { f0: f, f1: f * 1.3, dur: 0.07, gain: 0.22 });
        break;
      }
      case 'love': // "oooh" suave
        T(0, { f0: 900, f1: 1500, dur: 0.45, vib: 7, vibDepth: 0.03, gain: 0.22 });
        T(0.5, { f0: 1400, f1: 1100, dur: 0.3, vib: 7, vibDepth: 0.03, gain: 0.18 });
        break;
      case 'angry': // zumbido grave
        T(0, { f0: 300, f1: 220, dur: 0.16, type: 'square', gain: 0.12 });
        T(0.2, { f0: 280, f1: 200, dur: 0.22, type: 'square', gain: 0.12 });
        break;
      case 'scared': // temblor agudo
        T(0, { f0: 1800, f1: 2400, dur: 0.5, vib: 20, vibDepth: 0.08, gain: 0.2 });
        break;
      case 'dizzy': // bajada tambaleante
        T(0, { f0: 1600, f1: 400, dur: 1.0, vib: 5, vibDepth: 0.2, gain: 0.2 });
        break;
      case 'surprised':
      case 'wake': // "¡uuup!"
        T(0, { f0: 600, f1: 2200, dur: 0.22, gain: 0.25 });
        break;
      case 'curious': // "¿hm?"
        T(0, { f0: 900, f1: 900, dur: 0.1, gain: 0.2 });
        T(0.15, { f0: 1000, f1: 1700, dur: 0.18, gain: 0.22 });
        break;
      case 'sleep': // suspiro hacia abajo
        T(0, { f0: 900, f1: 350, dur: 0.9, type: 'triangle', gain: 0.15 });
        break;
      case 'bye': // dos notas que bajan
        T(0, { f0: 1200, f1: 1100, dur: 0.18, type: 'triangle', gain: 0.2 });
        T(0.25, { f0: 900, f1: 650, dur: 0.35, type: 'triangle', gain: 0.18 });
        break;
      case 'listen': // "te escucho"
        T(0, { f0: 1000, f1: 1500, dur: 0.09, gain: 0.18 });
        break;
      case 'count': // cuenta atrás de la foto
        T(0, { f0: 1000, f1: 1000, dur: 0.1, gain: 0.25 });
        break;
      case 'shutter': // "¡clic-clac!" de cámara
        this.noise(t, { dur: 0.05, freq: 4000, gain: 0.5 });
        this.noise(t + 0.09, { dur: 0.07, freq: 2500, gain: 0.45 });
        break;
      case 'kiss': // "mmm… ¡muac!"
        T(0, { f0: 700, f1: 800, dur: 0.35, type: 'triangle', vib: 6, vibDepth: 0.02, gain: 0.14 });
        T(0.42, { f0: 2600, f1: 900, dur: 0.06, gain: 0.3 });
        T(0.5, { f0: 1500, f1: 2100, dur: 0.18, gain: 0.16 });
        break;
      case 'sniff': // tres inspiraciones cortas y un "¿mm?"
        for (let i = 0; i < 3; i++) this.noise(t + i * 0.22, { dur: 0.15, freq: 2200 + i * 400, gain: 0.3 });
        T(0.85, { f0: 900, f1: 1300, dur: 0.16, gain: 0.16 });
        break;
      default:
        break;
    }
  }
}
