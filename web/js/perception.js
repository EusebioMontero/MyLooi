// Percepción "fina" con MediaPipe, aparte del detector de caras de tracker.js:
//
//  - face:    FaceLandmarker → 478 puntos de la cara y 52 rasgos (blendshapes):
//             sonrisa, cejas, ojos cerrados, boca abierta… (ánimo, espejo, comer)
//  - hands:   GestureRecognizer → 21 puntos por mano y su gesto (👍, ✌️, 🖐…)
//  - objects: ObjectDetector (EfficientDet-Lite0) → 80 tipos de objetos (COCO)
//
// Cada modelo se descarga solo cuando hace falta y se ejecuta por turnos, a la
// frecuencia que se pida, para no ahogar a un móvil antiguo.

import { createTask } from './vision.js';

const MODELS = {
  face: 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
  hands: 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task',
  objects: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite',
};

export const PERCEPTION_TASKS = Object.keys(MODELS);

// Puntos de la cara que usamos (numeración de MediaPipe Face Mesh)
const LM = { nose: 1, mouthTop: 13, mouthBottom: 14, cheekR: 234, cheekL: 454, brow: 168, chin: 152, top: 10 };

const OPTIONS = {
  face: () => ({
    className: 'FaceLandmarker',
    delegates: ['GPU', 'CPU'],
    options: { runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, minFaceDetectionConfidence: 0.5 },
  }),
  hands: () => ({
    className: 'GestureRecognizer',
    delegates: ['GPU', 'CPU'],
    options: { runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.5 },
  }),
  objects: () => ({
    className: 'ObjectDetector',
    delegates: ['CPU', 'GPU'], // el modelo int8 va mejor en CPU
    options: { runningMode: 'VIDEO', maxResults: 6, scoreThreshold: 0.35 },
  }),
};

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// Resume el resultado del FaceLandmarker en lo que necesitamos
export function summarizeFace(result, now) {
  if (!result || !result.faceLandmarks || !result.faceLandmarks.length) return null;
  const lm = result.faceLandmarks[0];
  const bs = {};
  const cats = result.faceBlendshapes && result.faceBlendshapes[0] ? result.faceBlendshapes[0].categories : [];
  for (const c of cats) bs[c.categoryName] = c.score;
  const p = (i) => ({ x: lm[i].x, y: lm[i].y });
  const nose = p(LM.nose);
  const cheekR = p(LM.cheekR); // mejilla derecha de la persona (izquierda en la imagen sin espejo)
  const cheekL = p(LM.cheekL);
  const brow = p(LM.brow);
  const chin = p(LM.chin);
  const top = p(LM.top);
  const width = dist(cheekR, cheekL) || 0.001;
  const height = dist(top, chin) || 0.001;
  const mid = { x: (cheekR.x + cheekL.x) / 2, y: (cheekR.y + cheekL.y) / 2 };
  return {
    at: now,
    bs,
    mouth: { x: (lm[LM.mouthTop].x + lm[LM.mouthBottom].x) / 2, y: (lm[LM.mouthTop].y + lm[LM.mouthBottom].y) / 2 },
    nose,
    cheekR,
    cheekL,
    width,
    height,
    center: { x: mid.x, y: (top.y + chin.y) / 2 },
    // Giro de la cabeza en coordenadas de la imagen: yaw > 0 = la nariz va hacia
    // la derecha de la imagen; pitch > 0 = mira hacia abajo
    yaw: Math.max(-1, Math.min(1, (nose.x - mid.x) / (width / 2))),
    pitch: (nose.y - brow.y) / Math.max(0.001, chin.y - brow.y),
  };
}

export function summarizeHands(result, now) {
  if (!result || !result.landmarks) return [];
  return result.landmarks.map((points, i) => {
    const g = result.gestures && result.gestures[i] && result.gestures[i][0];
    const h = result.handedness && result.handedness[i] && result.handedness[i][0];
    return {
      at: now,
      points: points.map((q) => ({ x: q.x, y: q.y })),
      gesture: g && g.categoryName !== 'None' ? g.categoryName : null,
      score: g ? g.score : 0,
      side: h ? h.categoryName : null,
    };
  });
}

export function summarizeObjects(result, vw, vh, now) {
  if (!result || !result.detections) return [];
  return result.detections
    .filter((d) => d.categories && d.categories[0])
    .map((d) => {
      const b = d.boundingBox;
      return {
        at: now,
        name: d.categories[0].categoryName,
        score: d.categories[0].score,
        x: b.originX / vw,
        y: b.originY / vh,
        w: b.width / vw,
        h: b.height / vh,
      };
    });
}

export class Perception {
  constructor(video) {
    this.video = video;
    this.tasks = {};
    this.loading = {};
    this.status = {}; // off | loading | ready | error
    this.delegate = {};
    this.ms = {};     // lo que tarda cada modelo (media)
    this.rates = {};  // veces por segundo (0 = parado)
    this.nextAt = {};
    this.lastTs = {};
    this.failedAt = {}; // si un modelo no carga (sin conexión), espera antes de reintentar
    for (const name of PERCEPTION_TASKS) {
      this.status[name] = 'off';
      this.ms[name] = 0;
      this.rates[name] = 0;
      this.nextAt[name] = 0;
      this.lastTs[name] = 0;
    }
    this.face = null;
    this.hands = [];
    this.handsAt = 0;
    this.objects = [];
    this.objectsAt = 0;
    this.onResult = null; // callback(name, data)
    this.onStatus = null; // callback(name, status, error?)
    this.running = false;
    this.timer = null;
  }

  // rates: { face: 4, hands: 3, objects: 1 }. Carga los modelos que hagan falta.
  setRates(rates) {
    for (const name of PERCEPTION_TASKS) {
      const hz = rates[name] || 0;
      this.rates[name] = hz;
      if (hz > 0) this.load(name);
    }
  }

  load(name) {
    if (this.tasks[name] || this.loading[name]) return this.loading[name] || Promise.resolve();
    if (performance.now() - (this.failedAt[name] ?? -Infinity) < 60000) return Promise.resolve();
    const { className, delegates, options } = OPTIONS[name]();
    this._setStatus(name, 'loading');
    this.loading[name] = createTask(className, { ...options, baseOptions: { modelAssetPath: MODELS[name] } }, delegates)
      .then(({ task, delegate }) => {
        this.tasks[name] = task;
        this.delegate[name] = delegate;
        this._setStatus(name, 'ready');
      })
      .catch((err) => {
        this.failedAt[name] = performance.now();
        this._setStatus(name, 'error', err);
      })
      .finally(() => {
        this.loading[name] = null;
      });
    return this.loading[name];
  }

  _setStatus(name, status, err) {
    this.status[name] = status;
    if (this.onStatus) this.onStatus(name, status, err);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this._schedule(50);
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
  }

  _schedule(ms) {
    clearTimeout(this.timer);
    if (this.running) this.timer = setTimeout(() => this._tick(), ms);
  }

  // Elige el modelo que más "le toca" y lo ejecuta. Entre uno y otro deja
  // un respiro para que la animación de los ojos no se resienta.
  _tick() {
    const now = performance.now();
    let best = null;
    let bestLate = -Infinity;
    for (const name of PERCEPTION_TASKS) {
      if (!this.rates[name] || !this.tasks[name]) continue;
      const late = now - this.nextAt[name];
      if (late >= 0 && late > bestLate) {
        best = name;
        bestLate = late;
      }
    }
    const v = this.video;
    if (!best || document.hidden || !v || v.readyState < 2 || !v.videoWidth) {
      this._schedule(40);
      return;
    }
    let ms = 0;
    try {
      ms = this._run(best, now);
    } catch (err) {
      console.error(`[perception] ${best}`, err);
    }
    this.nextAt[best] = now + 1000 / this.rates[best];
    // Descanso proporcional a lo que ha tardado: como mucho ~45% del tiempo
    // para los modelos, así la animación sigue fluida en móviles lentos
    this._schedule(Math.max(20, ms * 1.2));
  }

  _run(name, now) {
    const v = this.video;
    // Cada tarea necesita marcas de tiempo crecientes
    const ts = Math.max(now, this.lastTs[name] + 1);
    this.lastTs[name] = ts;
    const t0 = performance.now();
    let data;
    if (name === 'face') {
      data = summarizeFace(this.tasks.face.detectForVideo(v, ts), now);
      this.face = data;
    } else if (name === 'hands') {
      data = summarizeHands(this.tasks.hands.recognizeForVideo(v, ts), now);
      this.hands = data;
      this.handsAt = now;
    } else {
      data = summarizeObjects(this.tasks.objects.detectForVideo(v, ts), v.videoWidth, v.videoHeight, now);
      this.objects = data;
      this.objectsAt = now;
    }
    const ms = performance.now() - t0;
    this.ms[name] = this.ms[name] ? this.ms[name] * 0.8 + ms * 0.2 : ms;
    if (this.onResult) this.onResult(name, data, now);
    return ms;
  }
}
