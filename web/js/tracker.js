// Cámara frontal + detección de caras con MediaPipe (modelo BlazeFace).
//
// La librería y el modelo se descargan de internet la primera vez.
// Uso una versión fija de MediaPipe de 2024, que funciona en navegadores
// algo antiguos como el Chrome que se queda en el Honor 8.

export const VISION_VERSION = '0.10.14';
const VISION_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VERSION}`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

export class FaceTracker {
  constructor(video, { onFace, onStatus } = {}) {
    this.video = video;
    this.onFace = onFace || (() => {});
    this.onStatus = onStatus || (() => {});
    this.detector = null;
    this.stream = null;
    this.hz = 6;
    this.running = false;
    this.timer = null;
    this.lastVideoTime = -1;
    this.last = null; // última detección
    this.stats = { fps: 0, ms: 0, delegate: '' };
    this._count = 0;
    this._countStart = performance.now();
  }

  async startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Este navegador no deja usar la cámara (hace falta HTTPS).');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: 'user',
        // 640×480: la detección no lo nota (trabaja a 128 px) y el
        // reconocimiento de personas necesita más detalle de la cara
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 15, max: 30 },
      },
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    if (!this.video.videoWidth) {
      await new Promise((resolve) =>
        this.video.addEventListener('loadedmetadata', resolve, { once: true }),
      );
    }
    return { width: this.video.videoWidth, height: this.video.videoHeight };
  }

  async loadModel() {
    const vision = await import(`${VISION_BASE}/vision_bundle.mjs`);
    const fileset = await vision.FilesetResolver.forVisionTasks(`${VISION_BASE}/wasm`);
    const create = (delegate) =>
      vision.FaceDetector.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'VIDEO',
        minDetectionConfidence: 0.5,
      });
    try {
      this.detector = await create('GPU');
      this.stats.delegate = 'GPU';
    } catch (err) {
      console.warn('[tracker] GPU no disponible, uso CPU', err);
      this.detector = await create('CPU');
      this.stats.delegate = 'CPU';
    }
  }

  start(hz) {
    if (hz) this.hz = hz;
    if (this.running) return;
    this.running = true;
    this._loop();
  }

  stop() {
    this.running = false;
    clearTimeout(this.timer);
  }

  setRate(hz) {
    this.hz = Math.max(1, Number(hz) || 6);
  }

  _loop() {
    if (!this.running) return;
    const t0 = performance.now();
    this._detect();
    const spent = performance.now() - t0;
    // Dejamos aire entre detecciones para que la animación no se trabe
    const wait = Math.max(15, 1000 / this.hz - spent);
    this.timer = setTimeout(() => this._loop(), wait);
  }

  _detect() {
    const v = this.video;
    if (!this.detector || document.hidden || v.readyState < 2) return;
    if (v.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = v.currentTime;

    const t0 = performance.now();
    let res;
    try {
      res = this.detector.detectForVideo(v, t0);
    } catch (err) {
      console.error('[tracker]', err);
      this.onStatus(`Error al detectar: ${err.message}`);
      return;
    }
    const t1 = performance.now();
    this.stats.ms = this.stats.ms ? this.stats.ms * 0.8 + (t1 - t0) * 0.2 : t1 - t0;

    this._count++;
    if (t1 - this._countStart >= 1000) {
      this.stats.fps = (this._count * 1000) / (t1 - this._countStart);
      this._count = 0;
      this._countStart = t1;
    }

    // Nos quedamos con la cara más grande (la más cercana)
    const W = v.videoWidth;
    const H = v.videoHeight;
    let best = null;
    for (const d of res.detections || []) {
      const b = d.boundingBox;
      if (!b) continue;
      if (!best || b.width * b.height > best.box.width * best.box.height) {
        const score = d.categories && d.categories[0] ? d.categories[0].score : 0;
        best = { box: b, score };
      }
    }

    const out = best
      ? {
          found: true,
          x: (best.box.originX + best.box.width / 2) / W,
          y: (best.box.originY + best.box.height / 2) / H,
          w: best.box.width / W,
          h: best.box.height / H,
          score: best.score,
          box: best.box,
          frameW: W,
          frameH: H,
        }
      : { found: false };

    this.last = out;
    this.onFace(out, t1);
  }
}
