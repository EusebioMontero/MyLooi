// Reconocimiento de personas con face-api (versión mantenida de @vladmandic).
//
// MediaPipe nos dice DÓNDE hay una cara; aquí recortamos esa zona y calculamos
// su "huella": 128 números que se parecen mucho entre fotos de la misma persona.
// Las huellas se comparan en people.js y nunca salen del móvil.

export const FACEAPI_VERSION = '1.7.15';
const BASE = `https://cdn.jsdelivr.net/npm/@vladmandic/face-api@${FACEAPI_VERSION}`;

export class Recognizer {
  constructor(video) {
    this.video = video;
    this.api = null;
    this.ready = false;
    this.busy = false;
    this.backend = '';
    this.ms = 0; // tiempo medio de cada huella
    this.crop = document.createElement('canvas');
    // face-api lee los píxeles del recorte en cada huella
    this.cropCtx = this.crop.getContext('2d', { willReadFrequently: true });
  }

  async load() {
    const api = await import(`${BASE}/dist/face-api.esm.js`);
    try {
      await api.tf.setBackend('webgl');
    } catch (err) {
      console.warn('[recognizer] WebGL no disponible', err);
    }
    await api.tf.ready();
    this.backend = api.tf.getBackend();
    const models = `${BASE}/model`;
    await Promise.all([
      api.nets.tinyFaceDetector.loadFromUri(models),
      api.nets.faceLandmark68TinyNet.loadFromUri(models),
      api.nets.faceRecognitionNet.loadFromUri(models),
    ]);
    this.api = api;
    await this.warmUp();
    this.ready = true;
  }

  // La primera pasada por la GPU es muy lenta (compila los shaders).
  // La hacemos ahora con una imagen vacía para que el primer saludo no tarde.
  async warmUp() {
    const api = this.api;
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 160;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, c.width, c.height);
    try {
      await api.detectSingleFace(c, new api.TinyFaceDetectorOptions({ inputSize: 224 }));
      await api.detectFaceLandmarksTiny(c);
      await api.computeFaceDescriptor(c);
    } catch (err) {
      console.warn('[recognizer] calentamiento', err);
    }
  }

  // box: recuadro de la cara que da MediaPipe, en píxeles del vídeo.
  // Devuelve la huella (array de 128 números) o null si no hay cara clara.
  async describe(box) {
    if (!this.ready || this.busy || !box) return null;
    this.busy = true;
    try {
      const v = this.video;
      const vw = v.videoWidth;
      const vh = v.videoHeight;
      if (!vw || !vh) return null;

      // Recorte con margen: face-api necesita ver la cara entera para alinearla
      const mx = box.width * 0.4;
      const my = box.height * 0.5;
      const x = Math.max(0, box.originX - mx);
      const y = Math.max(0, box.originY - my);
      const w = Math.min(vw - x, box.width + 2 * mx);
      const h = Math.min(vh - y, box.height + 2 * my);
      if (w < 20 || h < 20) return null;

      // Escalamos el recorte a unos 256 px de lado
      const scale = 256 / Math.max(w, h);
      this.crop.width = Math.round(w * scale);
      this.crop.height = Math.round(h * scale);
      this.cropCtx.drawImage(v, x, y, w, h, 0, 0, this.crop.width, this.crop.height);

      const t0 = performance.now();
      const result = await this.api
        .detectSingleFace(this.crop, new this.api.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.3 }))
        .withFaceLandmarks(true)
        .withFaceDescriptor();
      const dt = performance.now() - t0;
      this.ms = this.ms ? this.ms * 0.7 + dt * 0.3 : dt;

      return result ? Array.from(result.descriptor) : null;
    } catch (err) {
      console.error('[recognizer]', err);
      return null;
    } finally {
      this.busy = false;
    }
  }
}
