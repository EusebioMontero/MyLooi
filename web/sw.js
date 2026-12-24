// Service worker mínimo: permite instalar la web como app y que arranque
// aunque falle la conexión.
//
//  - Los archivos de la web: primero la red y sin fiarse de la copia de Chrome
//    (no-cache: pregunta si han cambiado), así los cambios que subas a GitHub
//    se ven al recargar.
//  - Las librerías y los modelos (MediaPipe, SFace…): primero la copia
//    guardada. Tienen versión fija y pesan varios MB, así que se descargan
//    una sola vez.

const CACHE = 'mylooi-v1';
const MODELS = ['https://cdn.jsdelivr.net', 'https://storage.googleapis.com'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(Promise.all([self.clients.claim(), cleanUp()])));

// Borra la librería de reconocimiento anterior, que ya no se usa
async function cleanUp() {
  const cache = await caches.open(CACHE);
  const old = (await cache.keys()).filter((req) => req.url.includes('/@vladmandic/face-api@'));
  await Promise.all(old.map((req) => cache.delete(req)));
}

function save(req, res) {
  if (res.ok) {
    const copy = res.clone();
    caches.open(CACHE).then((cache) => cache.put(req, copy));
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  const ownModel = url.origin === self.location.origin && url.pathname.includes('/models/');
  if (MODELS.includes(url.origin) || ownModel) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => save(req, res))));
  } else if (url.origin === self.location.origin) {
    event.respondWith(fetch(req, { cache: 'no-cache' }).then((res) => save(req, res)).catch(() => caches.match(req)));
  }
});
