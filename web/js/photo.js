// Fotos que hace el robot con la cámara frontal y el álbum donde se guardan
// (IndexedDB, solo en el navegador de este móvil).

const MAX_SIDE = 1920;       // las fotos grandes se reducen a esto (unos 500 KB)
const THUMB_SIDE = 240;
const SENSOR_TIMEOUT_MS = 2500;

// Tamaño que cabe en max × max sin deformar ni ampliar
export function fitSize(w, h, max) {
  const k = Math.min(1, max / Math.max(w, h));
  return { width: Math.round(w * k), height: Math.round(h * k) };
}

// Nombre del archivo al guardarla: "mylooi-2026-12-24-23.47.05.jpg"
export function photoName(at) {
  const d = new Date(at);
  const p = (n) => String(n).padStart(2, '0');
  return `mylooi-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}.${p(d.getMinutes())}.${p(d.getSeconds())}.jpg`;
}

function draw(source, w, h, max) {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, fitSize(w, h, max));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function toJpeg(canvas, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('no se pudo crear la imagen'))), 'image/jpeg', quality);
  });
}

// La cámara trabaja a 640×480 para las caras. Para la foto se pide una a la
// resolución del sensor. Devuelve null si el móvil no puede o tarda.
async function sensorPhoto(track, vw, vh) {
  if (typeof ImageCapture === 'undefined' || !track) return null;
  let timer;
  try {
    const blob = await Promise.race([
      new ImageCapture(track).takePhoto(),
      new Promise((resolve) => {
        timer = setTimeout(resolve, SENSOR_TIMEOUT_MS, null);
      }),
    ]);
    if (!blob) return null;
    const image = await createImageBitmap(blob); // ya la endereza según el EXIF
    // Más pequeña que el vídeo o tumbada: mejor la imagen del vídeo
    if (image.width < vw || image.width > image.height !== vw > vh) {
      image.close();
      return null;
    }
    return image;
  } catch (err) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Hace la foto. Devuelve { at, blob, thumb, width, height, source }.
// No sale en espejo: así se leen los textos.
export async function takePicture(video) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh || video.readyState < 2) throw new Error('la cámara no da imagen');
  // La imagen del vídeo se coge ya, por si la del sensor falla
  let canvas = draw(video, vw, vh, MAX_SIDE);
  let source = 'vídeo';
  const track = video.srcObject && video.srcObject.getVideoTracks()[0];
  const image = await sensorPhoto(track, vw, vh);
  if (image) {
    canvas = draw(image, image.width, image.height, MAX_SIDE);
    image.close();
    source = 'sensor';
  }
  const { width, height } = canvas;
  return {
    at: Date.now(),
    blob: await toJpeg(canvas, 0.9),
    thumb: await toJpeg(draw(canvas, width, height, THUMB_SIDE), 0.75),
    width,
    height,
    source,
  };
}

const request = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export class Album {
  async _store(mode) {
    if (!this.db) {
      const open = indexedDB.open('mylooi.photos', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('photos', { keyPath: 'id', autoIncrement: true });
      this.db = await request(open);
    }
    return this.db.transaction('photos', mode).objectStore('photos');
  }

  // Guarda la foto y la devuelve con su id. Termina cuando está escrita de verdad.
  async add(photo) {
    const store = await this._store('readwrite');
    const done = new Promise((resolve, reject) => {
      store.transaction.oncomplete = resolve;
      store.transaction.onabort = () => reject(store.transaction.error || new Error('no se pudo guardar'));
    });
    const req = store.add(photo);
    await done;
    return { ...photo, id: req.result };
  }

  // Todas, de la más nueva a la más antigua
  async list() {
    return (await request((await this._store('readonly')).getAll())).reverse();
  }

  async last() {
    const cursor = await request((await this._store('readonly')).openCursor(null, 'prev'));
    return cursor ? cursor.value : null;
  }

  async remove(id) {
    await request((await this._store('readwrite')).delete(id));
  }
}
