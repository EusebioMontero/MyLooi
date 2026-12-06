// Estado de ánimo de la persona a partir de los rasgos de su cara (blendshapes
// de MediaPipe, cada uno de 0 a 1: sonrisa, cejas bajadas, boca abierta…).
//
// Cada cara es distinta en reposo (hay quien tiene las cejas algo bajas), así
// que aprende poco a poco la "cara normal" de quien tiene delante y solo cuenta
// lo que se aparta de ella. Además, un ánimo tiene que mantenerse un momento
// antes de darlo por bueno: así un gesto fugaz no lo confunde.

export const USER_MOODS = {
  neutral: 'tranquilo',
  happy: 'contento',
  sad: 'triste',
  angry: 'enfadado',
  surprised: 'sorprendido',
  disgusted: 'con cara de asco',
};

// Umbral de cada ánimo (sobre la cara normal)
const THRESHOLD = { happy: 0.4, sad: 0.26, angry: 0.3, surprised: 0.36, disgusted: 0.3 };

const STABLE_MS = 700;   // tiempo que tiene que durar un ánimo para cambiar a él
const NEUTRAL_MS = 1500; // y para volver a "tranquilo"
const SMOOTH = 0.35;     // suavizado de las puntuaciones (0..1, más = más rápido)
const BASE_RATE = 0.02;  // lo rápido que aprende la cara normal
const BASE_MAX = 0.35;   // la cara normal nunca se lleva más que esto

const avg = (b, name) => ((b[`${name}Left`] || 0) + (b[`${name}Right`] || 0)) / 2;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Puntuación "en bruto" de cada ánimo
export function moodScores(b) {
  const g = (k) => b[k] || 0;
  const smile = avg(b, 'mouthSmile');
  const frown = avg(b, 'mouthFrown');
  const browDown = avg(b, 'browDown');
  const browOuterUp = avg(b, 'browOuterUp');
  const wide = avg(b, 'eyeWide');
  const sneer = avg(b, 'noseSneer');
  const press = avg(b, 'mouthPress');
  const jaw = g('jawOpen');
  const raised = browOuterUp * 0.6 + g('browInnerUp') * 0.4 + wide * 0.8;
  return {
    happy: clamp01(smile * 1.05 + avg(b, 'cheekSquint') * 0.2 - frown * 0.3),
    sad: clamp01(frown * 1.3 + g('browInnerUp') * 0.45 + g('mouthShrugLower') * 0.25 - smile * 0.9 - browOuterUp * 0.3),
    angry: clamp01(browDown * 1.1 + press * 0.3 + sneer * 0.25 - smile * 0.8),
    // Boca abierta sola puede ser hablar o comer: además tiene que subir las cejas o abrir los ojos
    surprised: clamp01(raised > 0.18 ? jaw * 0.6 + raised : raised * 0.5),
    disgusted: clamp01(sneer * 1.4 + g('mouthUpperUpLeft') * 0.2 + g('mouthUpperUpRight') * 0.2 - smile * 0.5),
  };
}

export class MoodReader {
  constructor() {
    this.reset();
  }

  reset() {
    this.base = null;      // cara normal (puntuación de reposo de cada ánimo)
    this.smooth = null;    // puntuaciones suavizadas, ya sin la cara normal
    this.mood = 'neutral';
    this.candidate = 'neutral';
    this.candidateSince = 0;
    this.samples = 0;
  }

  // b: blendshapes. Devuelve el ánimo si acaba de cambiar, o null.
  update(b, now) {
    const raw = moodScores(b);
    if (!this.base) {
      // Al principio suponemos una cara normal neutra (con un poco de margen)
      this.base = {};
      for (const k in raw) this.base[k] = Math.min(raw[k] * 0.5, 0.15);
      this.smooth = Object.fromEntries(Object.keys(raw).map((k) => [k, 0]));
    }
    this.samples++;
    const adjusted = {};
    for (const k in raw) {
      adjusted[k] = Math.max(0, raw[k] - this.base[k]);
      this.smooth[k] += (adjusted[k] - this.smooth[k]) * SMOOTH;
    }

    // Ganador: el que más supera su umbral
    let best = 'neutral';
    let bestMargin = 0;
    for (const k in THRESHOLD) {
      const margin = this.smooth[k] / THRESHOLD[k];
      if (margin >= 1 && margin > bestMargin) {
        best = k;
        bestMargin = margin;
      }
    }

    // La cara normal solo aprende cuando la cara está en reposo
    if (best === 'neutral') {
      for (const k in raw) {
        this.base[k] = Math.min(BASE_MAX, this.base[k] + (raw[k] - this.base[k]) * BASE_RATE);
      }
    }

    if (best !== this.candidate) {
      this.candidate = best;
      this.candidateSince = now;
    }
    const need = best === 'neutral' ? NEUTRAL_MS : STABLE_MS;
    if (best !== this.mood && now - this.candidateSince >= need) {
      this.mood = best;
      return best;
    }
    return null;
  }

  // Intensidad del ánimo actual (0..1+), para la interfaz
  strength() {
    if (!this.smooth || this.mood === 'neutral') return 0;
    return this.smooth[this.mood] / THRESHOLD[this.mood];
  }
}
