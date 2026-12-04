// Service worker mínimo: permite instalar la web como app y que arranque
// aunque falle la conexión. Siempre intenta primero la red, así los cambios
// que subas a GitHub se ven al recargar.

const CACHE = 'mylooi-v1';
const CACHEABLE = [self.location.origin, 'https://cdn.jsdelivr.net', 'https://storage.googleapis.com'];

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!CACHEABLE.includes(url.origin)) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req)),
  );
});
