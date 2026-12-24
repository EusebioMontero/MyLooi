// Reconocimiento de personas con SFace (modelo de OpenCV Zoo, Apache-2.0).
//
// tracker.js nos dice DÓNDE hay una cara. Aquí:
//  1. recortamos esa zona y buscamos los ojos, la nariz y la boca,
//  2. enderezamos la cara para que esos puntos caigan siempre en el mismo sitio
//     (es lo que más ayuda a reconocer: sin esto, ladear la cabeza confunde), y
//  3. calculamos su "huella": 128 números que se parecen mucho entre imágenes de
//     la misma persona. Esto va en un hilo aparte para no frenar los ojos.
// Las huellas se comparan en people.js y nunca salen del móvil.

import { createTask } from './vision.js';

const LANDMARKS_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const MODEL_URL = new URL('../models/sface_int8.onnx', import.meta.url).href;

export const FACE_SIZE = 112; // lado de la cara enderezada que espera SFace
const CROP_SIZE = 320;        // lado mayor del recorte donde se buscan los puntos

// Dónde tienen que caer los ojos, la nariz y las comisuras de la boca
const TEMPLATE = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041],
];

const MIN_EYE_DISTANCE = 18; // píxeles del vídeo: más pequeña, la cara no tiene detalle
const MAX_TURN = 0.5;        // nariz desplazada respecto a los ojos: casi de perfil

// Los cinco puntos de TEMPLATE, en píxeles, a partir de los 478 de MediaPipe
export function facePoints(landmarks, w, h) {
  const mid = (i, j) => [((landmarks[i].x + landmarks[j].x) / 2) * w, ((landmarks[i].y + landmarks[j].y) / 2) * h];
  return [mid(33, 133), mid(362, 263), mid(1, 1), mid(61, 61), mid(291, 291)];
}

// Giro, escala y desplazamiento que mejor llevan los puntos `from` a `to`
// (mínimos cuadrados), en el orden que pide canvas.setTransform
export function similarity(from, to) {
  const n = from.length;
  const mean = (pts, k) => pts.reduce((s, p) => s + p[k], 0) / n;
  const [mx, my, ux, uy] = [mean(from, 0), mean(from, 1), mean(to, 0), mean(to, 1)];
  let a = 0;
  let b = 0;
  let size = 0;
  for (let i = 0; i < n; i++) {
    const x = from[i][0] - mx;
    const y = from[i][1] - my;
    const u = to[i][0] - ux;
    const v = to[i][1] - uy;
    a += x * u + y * v;
    b += x * v - y * u;
    size += x * x + y * y;
  }
  a /= size;
  b /= size;
  return [a, b, -b, a, ux - a * mx + b * my, uy - b * mx - a * my];
}

// ¿Se ve la cara lo bastante grande y de frente? Si no, es mejor esperar a otra
// imagen que sacar una huella mala. scale: píxeles del recorte por píxel de vídeo.
export function isClearFace(points, scale = 1) {
  const [r, l, nose] = points;
  const ex = l[0] - r[0];
  const ey = l[1] - r[1];
  const eyes = Math.hypot(ex, ey);
  if (eyes / scale < MIN_EYE_DISTANCE) return false;
  const turn = ((nose[0] - (r[0] + l[0]) / 2) * ex + (nose[1] - (r[1] + l[1]) / 2) * ey) / (eyes * eyes);
  return Math.abs(turn) <= MAX_TURN;
}

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return { canvas, ctx };
}

export class Recognizer {
  constructor(video) {
    this.video = video;
    this.landmarker = null;
    this.worker = null;
    this.pending = null; // { resolve, reject } de lo que está calculando el hilo
    this.ready = false;
    this.busy = false;
    this.backend = '';
    this.ms = 0; // tiempo medio de cada huella
    this.crop = makeCanvas(CROP_SIZE, CROP_SIZE);
    this.aligned = makeCanvas(FACE_SIZE, FACE_SIZE);
  }

  async load() {
    if (!this.worker) {
      this.worker = new Worker(new URL('./recognizer-worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => this._settle(data.error ? new Error(data.error) : null, data.descriptor);
      this.worker.onerror = (event) => this._settle(new Error(event.message || 'no arranca el hilo de reconocimiento'));
    }
    const [{ task, delegate }] = await Promise.all([
      createTask('FaceLandmarker', {
        baseOptions: { modelAssetPath: LANDMARKS_URL },
        runningMode: 'IMAGE',
        numFaces: 1,
        minFaceDetectionConfidence: 0.3, // ya sabemos que ahí hay una cara
      }),
      this._ask({ model: MODEL_URL }),
    ]);
    this.landmarker = task;
    this.backend = `SFace, puntos en ${delegate}`;
    // La primera pasada es la más lenta: la hacemos ya, con una imagen vacía,
    // para que el primer saludo no tarde.
    this.landmarker.detect(this.crop.canvas);
    this.ready = true;
  }

  _ask(message, transfer = []) {
    return new Promise((resolve, reject) => {
      this.pending = { resolve, reject };
      this.worker.postMessage(message, transfer);
    });
  }

  _settle(error, value) {
    const pending = this.pending;
    this.pending = null;
    if (!pending) return;
    if (error) pending.reject(error);
    else pending.resolve(value);
  }

  // box: recuadro de la cara que da MediaPipe, en píxeles del vídeo.
  // Devuelve la huella (array de 128 números) o null si no hay cara clara.
  describe(box) {
    return this._describe(this.video, this.video.videoWidth, this.video.videoHeight, box);
  }

  // Huella de una foto guardada (snapshot.js las guarda en espejo)
  async describePhoto(url) {
    const img = new Image();
    img.src = url;
    await img.decode();
    const { canvas, ctx } = makeCanvas(img.naturalWidth, img.naturalHeight);
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(img, 0, 0);
    const box = { originX: 0, originY: 0, width: canvas.width, height: canvas.height };
    return this._describe(canvas, canvas.width, canvas.height, box);
  }

  async _describe(source, sw, sh, box) {
    if (!this.ready || this.busy || !box || !sw || !sh) return null;
    this.busy = true;
    try {
      // Recorte con margen, para que se vea la cara entera
      const mx = box.width * 0.4;
      const my = box.height * 0.5;
      const x = Math.max(0, box.originX - mx);
      const y = Math.max(0, box.originY - my);
      const w = Math.min(sw, box.originX + box.width + mx) - x;
      const h = Math.min(sh, box.originY + box.height + my) - y;
      if (w < 20 || h < 20) return null;

      const t0 = performance.now();
      const scale = CROP_SIZE / Math.max(w, h);
      const { canvas, ctx } = this.crop;
      canvas.width = Math.round(w * scale);
      canvas.height = Math.round(h * scale);
      ctx.drawImage(source, x, y, w, h, 0, 0, canvas.width, canvas.height);

      const found = this.landmarker.detect(canvas).faceLandmarks;
      if (!found || !found.length) return null;
      const points = facePoints(found[0], canvas.width, canvas.height);
      if (!isClearFace(points, scale)) return null;

      const face = this.aligned.ctx;
      face.setTransform(1, 0, 0, 1, 0, 0);
      face.clearRect(0, 0, FACE_SIZE, FACE_SIZE);
      face.setTransform(...similarity(points, TEMPLATE));
      face.imageSmoothingQuality = 'high';
      face.drawImage(canvas, 0, 0);
      const { data } = face.getImageData(0, 0, FACE_SIZE, FACE_SIZE);

      const descriptor = await this._ask({ pixels: data }, [data.buffer]);
      const dt = performance.now() - t0;
      this.ms = this.ms ? this.ms * 0.7 + dt * 0.3 : dt;
      return descriptor;
    } catch (err) {
      console.error('[recognizer]', err);
      return null;
    } finally {
      this.busy = false;
    }
  }
}
