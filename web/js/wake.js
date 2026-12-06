// Palabra clave ("looi") sin internet y en cualquier idioma: la grabas unas
// cuantas veces y el robot la reconoce comparando el "dibujo" de su sonido.
//
// Cómo funciona (la misma idea que Raven, el detector de Rhasspy):
//  1. El audio del micrófono se pasa a 16 kHz y se trocea en ventanas de 25 ms
//     cada 10 ms.
//  2. De cada ventana se sacan 12 coeficientes MFCC: un resumen del timbre del
//     sonido parecido a como lo percibe el oído (escala mel).
//  3. Un detector de voz sencillo (por energía, comparada con el ruido de
//     fondo) separa los trozos en los que alguien habla.
//  4. El principio de cada trozo se compara con tus grabaciones con DTW
//     (Dynamic Time Warping), que permite decir la palabra más rápido o más
//     despacio. Si se parece lo bastante a alguna, ¡te ha oído!
//
// Todo son cuentas sencillas: no descarga ningún modelo y gasta muy poco.

export const RATE = 16000;
const FRAME = 400; // 25 ms
const HOP = 160;   // 10 ms
const NFFT = 512;
const NMEL = 26;
const NCEP = 13;   // usamos del 1 al 12 (el 0 es el volumen)

// --- Utilidades de señal ------------------------------------------------------

// Cambia la frecuencia de muestreo (p. ej. de 48 kHz a 16 kHz). Al bajar,
// promedia las muestras de alrededor para no crear ruidos raros (aliasing).
export function resample(input, fromRate, toRate = RATE) {
  if (fromRate === toRate) return Float32Array.from(input);
  const ratio = fromRate / toRate;
  const n = Math.floor(input.length / ratio);
  const out = new Float32Array(n);
  const half = Math.max(0, Math.floor(ratio / 2));
  for (let i = 0; i < n; i++) {
    const center = i * ratio;
    const a = Math.max(0, Math.floor(center) - half);
    const b = Math.min(input.length - 1, Math.floor(center) + half);
    let sum = 0;
    for (let k = a; k <= b; k++) sum += input[k];
    out[i] = sum / (b - a + 1);
  }
  return out;
}

const HAMMING = Float32Array.from({ length: FRAME }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FRAME - 1)));

const melOf = (f) => 2595 * Math.log10(1 + f / 700);
const hzOf = (m) => 700 * (10 ** (m / 2595) - 1);

// Banco de 26 filtros triangulares en escala mel (de 60 Hz a 7600 Hz)
const MEL_FILTERS = (() => {
  const lo = melOf(60);
  const hi = melOf(7600);
  const points = Array.from({ length: NMEL + 2 }, (_, i) => hzOf(lo + ((hi - lo) * i) / (NMEL + 1)));
  const bins = points.map((f) => Math.floor(((NFFT + 1) * f) / RATE));
  const filters = [];
  for (let m = 1; m <= NMEL; m++) {
    const w = new Float32Array(NFFT / 2 + 1);
    for (let k = bins[m - 1]; k < bins[m]; k++) w[k] = (k - bins[m - 1]) / Math.max(1, bins[m] - bins[m - 1]);
    for (let k = bins[m]; k < bins[m + 1]; k++) w[k] = (bins[m + 1] - k) / Math.max(1, bins[m + 1] - bins[m]);
    filters.push(w);
  }
  return filters;
})();

// Transformada del coseno (de energías mel a coeficientes cepstrales)
const DCT = Array.from({ length: NCEP }, (_, c) =>
  Float32Array.from({ length: NMEL }, (_, m) => Math.cos((Math.PI * c * (m + 0.5)) / NMEL)),
);

// FFT compleja de 512 puntos (in situ, radix 2)
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const ai = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k + len / 2] = re[i + k] - ar;
        im[i + k + len / 2] = im[i + k] - ai;
        re[i + k] += ar;
        im[i + k] += ai;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

const RE = new Float32Array(NFFT);
const IM = new Float32Array(NFFT);

// Una ventana de 400 muestras → { energy (dB), mfcc (12 valores) }
export function analyzeFrame(frame) {
  let energy = 0;
  RE.fill(0);
  IM.fill(0);
  let prev = frame[0];
  for (let i = 0; i < FRAME; i++) {
    const s = frame[i];
    energy += s * s;
    RE[i] = (s - 0.97 * prev) * HAMMING[i]; // pre-énfasis: realza los agudos
    prev = s;
  }
  fft(RE, IM);
  const logMel = new Float32Array(NMEL);
  for (let m = 0; m < NMEL; m++) {
    const w = MEL_FILTERS[m];
    let sum = 0;
    for (let k = 0; k <= NFFT / 2; k++) if (w[k]) sum += w[k] * (RE[k] * RE[k] + IM[k] * IM[k]);
    logMel[m] = Math.log(sum + 1e-10);
  }
  const mfcc = new Float32Array(NCEP - 1);
  for (let c = 1; c < NCEP; c++) {
    let sum = 0;
    for (let m = 0; m < NMEL; m++) sum += DCT[c][m] * logMel[m];
    mfcc[c - 1] = sum;
  }
  return { energy: 10 * Math.log10(energy / FRAME + 1e-12), mfcc };
}

// Audio a 16 kHz → lista de { energy, mfcc } cada 10 ms
export function analyze(samples) {
  const frames = [];
  for (let i = 0; i + FRAME <= samples.length; i += HOP) frames.push(analyzeFrame(samples.subarray(i, i + FRAME)));
  return frames;
}

// Resta la media de cada coeficiente (así da igual el micrófono o el volumen)
export function normalize(feats) {
  if (!feats.length) return [];
  const mean = new Float32Array(feats[0].length);
  for (const f of feats) for (let i = 0; i < f.length; i++) mean[i] += f[i] / feats.length;
  return feats.map((f) => Float32Array.from(f, (v, i) => v - mean[i]));
}

function cosineDistance(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return 1 - dot / (Math.sqrt(na * nb) + 1e-9);
}

// DTW entre dos secuencias de MFCC (ya normalizadas). Devuelve la distancia
// media a lo largo del mejor camino (0 = idénticas). Con openEnd, la segunda
// secuencia puede acabar antes (sirve si sigues hablando tras la palabra).
export function dtw(a, b, { openEnd = false, band = 0.4 } = {}) {
  const n = a.length;
  const m = b.length;
  if (!n || !m) return Infinity;
  const w = Math.max(Math.ceil(Math.max(n, m) * band), Math.abs(n - m) + 2);
  const INF = Infinity;
  let prev = new Float64Array(m + 1).fill(INF);
  let cur = new Float64Array(m + 1).fill(INF);
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    cur.fill(INF);
    const center = Math.round((i * m) / n);
    const from = Math.max(1, center - w);
    const to = Math.min(m, center + w);
    for (let j = from; j <= to; j++) {
      const cost = cosineDistance(a[i - 1], b[j - 1]);
      cur[j] = cost + Math.min(prev[j], cur[j - 1], prev[j - 1]);
    }
    [prev, cur] = [cur, prev];
  }
  if (!openEnd) return prev[m] / (n + m);
  // Final abierto: la palabra puede acabar entre el 70% y el 100% de b
  let best = INF;
  for (let j = Math.floor(m * 0.7); j <= m; j++) if (prev[j] < INF) best = Math.min(best, prev[j] / (n + j));
  return best;
}

// --- Grabaciones de la palabra y comparación -------------------------------------

// Quita el silencio del principio y del final de un trozo grabado
export function trim(frames) {
  if (!frames.length) return frames;
  const peak = Math.max(...frames.map((f) => f.energy));
  const keep = (f) => f.energy > peak - 30;
  let a = 0;
  let b = frames.length - 1;
  while (a < b && !keep(frames[a])) a++;
  while (b > a && !keep(frames[b])) b--;
  return frames.slice(Math.max(0, a - 2), b + 3);
}

// templates: [[mfcc, mfcc, …], …] (sin normalizar). Devuelve la distancia
// más pequeña entre el principio de `frames` y alguna grabación.
export function bestDistance(templates, frames) {
  let best = Infinity;
  for (const t of templates) {
    const tn = normalize(t);
    // Cogemos de lo oído algo más de lo que dura la grabación
    const seq = normalize(frames.slice(0, Math.ceil(t.length * 1.4)).map((f) => f.mfcc || f));
    if (seq.length < t.length * 0.6) continue; // demasiado corto para ser la palabra
    best = Math.min(best, dtw(tn, seq, { openEnd: true }));
  }
  return best;
}

// Umbral a partir de lo que se parecen tus grabaciones entre sí: si las
// grabaciones se parecen mucho, se puede ser más exigente.
export function calibrate(templates, sensitivity = 1) {
  let worst = 0;
  for (let i = 0; i < templates.length; i++) {
    for (let j = i + 1; j < templates.length; j++) {
      worst = Math.max(worst, dtw(normalize(templates[i]), normalize(templates[j])));
    }
  }
  const threshold = Math.min(0.28, Math.max(0.12, worst * 1.3 + 0.05)) * sensitivity;
  return { threshold, spread: worst };
}

// De varias grabaciones, las k que más se parecen entre sí (descarta la rara,
// p. ej. una en la que tosiste o te salió distinta)
export function bestSubset(samples, k = 3) {
  if (samples.length <= k) return { picked: samples, spread: calibrate(samples).spread };
  const norm = samples.map(normalize);
  const d = norm.map((a) => norm.map((b) => (a === b ? 0 : dtw(a, b))));
  let best = null;
  const choose = (start, chosen) => {
    if (chosen.length === k) {
      let worst = 0;
      for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) worst = Math.max(worst, d[chosen[i]][chosen[j]]);
      if (!best || worst < best.spread) best = { idx: [...chosen], spread: worst };
      return;
    }
    for (let i = start; i < samples.length; i++) choose(i + 1, [...chosen, i]);
  };
  choose(0, []);
  return { picked: best.idx.map((i) => samples[i]), spread: best.spread };
}

// --- Detector de voz: separa los trozos en los que se habla ------------------------

const START_DB = 9;      // dB por encima del ruido de fondo para empezar a contar como voz
const STOP_DB = 5;       // y por debajo de esto, silencio
const START_FRAMES = 3;  // 30 ms seguidos de voz para empezar
const END_FRAMES = 25;   // 250 ms de silencio para terminar
const PREROLL = 8;       // ventanas de antes que se añaden al principio
const MAX_FRAMES = 300;  // un trozo dura como mucho 3 s

export class Segmenter {
  constructor() {
    this.noise = null;    // ruido de fondo (dB)
    this.buffer = [];     // últimas ventanas (para el principio del trozo)
    this.segment = null;  // trozo en curso
    this.loud = 0;
    this.quiet = 0;
  }

  // frame: { energy, mfcc }. Devuelve { type: 'start'|'grow'|'end', frames } o null
  push(frame) {
    if (this.noise == null) this.noise = frame.energy;
    const above = frame.energy - this.noise;
    this.buffer.push(frame);
    if (this.buffer.length > PREROLL) this.buffer.shift();

    if (!this.segment) {
      // El ruido de fondo sigue despacio al nivel actual (más rápido si baja)
      this.noise += (frame.energy - this.noise) * (frame.energy < this.noise ? 0.1 : 0.01);
      this.loud = above > START_DB ? this.loud + 1 : 0;
      if (this.loud >= START_FRAMES) {
        this.segment = [...this.buffer];
        this.quiet = 0;
        return { type: 'start', frames: this.segment };
      }
      return null;
    }

    this.segment.push(frame);
    this.quiet = above < STOP_DB ? this.quiet + 1 : 0;
    if (this.quiet >= END_FRAMES || this.segment.length >= MAX_FRAMES) {
      const frames = this.segment.slice(0, this.segment.length - this.quiet);
      this.segment = null;
      this.loud = 0;
      this.buffer = [];
      return { type: 'end', frames };
    }
    return { type: 'grow', frames: this.segment };
  }
}

// --- Detector completo: audio → palabra -----------------------------------------

export class WakeDetector {
  // templates: grabaciones (listas de MFCC). threshold: de calibrate().
  constructor({ templates = [], threshold = 0.2 } = {}) {
    this.templates = templates;
    this.threshold = threshold;
    this.segmenter = new Segmenter();
    this.pending = new Float32Array(0); // muestras a 16 kHz aún sin analizar
    this.checked = false;     // el trozo actual ya se ha comparado
    this.recording = null;    // { resolve } mientras grabamos una muestra
    this.muted = false;       // no escuchar (p. ej. mientras habla el robot)
    this.onWake = null;       // callback({ distance })
    this.onCheck = null;      // callback({ distance, match }) en cada comparación
    this.onSpeech = null;     // callback(true/false) al empezar/terminar de hablar
  }

  get maxLen() {
    return Math.max(0, ...this.templates.map((t) => t.length));
  }

  // Graba el próximo trozo de voz como muestra de la palabra
  record() {
    return new Promise((resolve) => {
      this.recording = { resolve };
    });
  }

  cancelRecording() {
    if (this.recording) this.recording.resolve(null);
    this.recording = null;
  }

  // Audio a 16 kHz
  feed(samples) {
    const all = new Float32Array(this.pending.length + samples.length);
    all.set(this.pending);
    all.set(samples, this.pending.length);
    let i = 0;
    for (; i + FRAME <= all.length; i += HOP) this._frame(analyzeFrame(all.subarray(i, i + FRAME)));
    this.pending = all.slice(i);
  }

  _frame(frame) {
    const ev = this.segmenter.push(frame);
    if (!ev) return;
    if (ev.type === 'start') {
      this.checked = false;
      if (this.onSpeech) this.onSpeech(true);
      return;
    }
    const frames = ev.frames;
    if (ev.type === 'end') {
      if (this.onSpeech) this.onSpeech(false);
      if (this.recording) {
        const t = trim(frames);
        if (t.length >= 20 && t.length <= 200) {
          // Entre 0,2 y 2 s: vale como muestra
          const resolve = this.recording.resolve;
          this.recording = null;
          resolve(t.map((f) => Array.from(f.mfcc, (v) => Math.round(v * 100) / 100)));
        }
        return;
      }
    }
    if (this.recording || this.muted || this.checked || !this.templates.length) return;
    // Se compara en cuanto hay bastante (sin esperar a que termines la frase)
    // o al terminar el trozo si es corto
    const enough = frames.length >= Math.ceil(this.maxLen * 1.4) + PREROLL;
    if (!enough && ev.type !== 'end') return;
    this.checked = true;
    const distance = bestDistance(this.templates, trimStart(frames));
    const match = distance <= this.threshold;
    if (this.onCheck) this.onCheck({ distance, match });
    if (match && this.onWake) this.onWake({ distance });
  }
}

// Quita el silencio del principio (lo de antes de empezar a hablar)
function trimStart(frames) {
  if (!frames.length) return frames;
  const peak = Math.max(...frames.slice(0, 60).map((f) => f.energy));
  let a = 0;
  while (a < frames.length - 1 && frames[a].energy < peak - 30) a++;
  return frames.slice(Math.max(0, a - 2));
}

// --- Micrófono ------------------------------------------------------------------

export class WakeListener {
  constructor(detector) {
    this.detector = detector;
    this.ctx = null;
    this.stream = null;
    this.source = null;
    this.node = null;
    this.running = false;
    this.level = -100; // dB, para la interfaz
  }

  async start() {
    if (this.running) return;
    this.running = true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        // Sin control de volumen ni supresión de ruido: cambian el sonido mientras
        // se ajustan y la misma palabra parecería distinta. El eco sí se cancela,
        // para que no se oiga a sí mismo.
        audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
        video: false,
      });
      if (!this.running) {
        this._release();
        return;
      }
      if (!this.ctx) this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
      this.source = this.ctx.createMediaStreamSource(this.stream);
      // ScriptProcessor está "en desuso" pero funciona en todos los Chrome,
      // también en el del Honor 8
      this.node = this.ctx.createScriptProcessor(4096, 1, 1);
      const rate = this.ctx.sampleRate;
      this.node.onaudioprocess = (e) => {
        const input = e.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < input.length; i += 8) sum += input[i] * input[i];
        this.level = 10 * Math.log10((sum * 8) / input.length + 1e-12);
        this.detector.feed(resample(input, rate));
      };
      this.source.connect(this.node);
      // Hay que conectarlo a la salida para que funcione (no suena: no escribimos nada)
      this.node.connect(this.ctx.destination);
    } catch (err) {
      this.running = false;
      this._release();
      throw err;
    }
  }

  // Suelta el micrófono (para que lo use el reconocimiento de voz de Chrome)
  stop() {
    this.running = false;
    this.detector.cancelRecording();
    this._release();
  }

  _release() {
    if (this.node) {
      this.node.onaudioprocess = null;
      this.node.disconnect();
    }
    if (this.source) this.source.disconnect();
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.node = null;
    this.source = null;
    this.stream = null;
  }
}
