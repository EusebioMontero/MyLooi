// Versión de la app y cómo actualizarla.
//
// Al publicar, .github/workflows/pages.yml escribe aquí y en version.json el
// número de publicación, la fecha y el commit. En el ordenador es "desarrollo".

export const VERSION = 'desarrollo';

const TRIED_KEY = 'mylooi.updatedTo';

// Versión publicada ahora mismo, o null si no se puede saber (sin internet)
export async function publishedVersion() {
  try {
    const res = await fetch('version.json', { cache: 'no-store' });
    return res.ok ? (await res.json()).version || null : null;
  } catch (err) {
    return null;
  }
}

// Vuelve a bajar los archivos de la web saltándose la copia que guarda Chrome
// (GitHub Pages le deja usarla 10 minutos) y recarga la página.
export async function updateApp() {
  const own = performance
    .getEntriesByType('resource')
    .map((e) => e.name.split('#')[0])
    .filter((url) => url.startsWith(new URL('.', location.href).href) && !url.includes('/models/'));
  const urls = new Set([location.href.split('#')[0], ...own]);
  await Promise.all([...urls].map((url) => fetch(url, { cache: 'reload' }).catch(() => {})));
  location.reload();
}

// Al abrir se actualiza sola, pero una sola vez por versión: si algo fallara,
// no debe quedarse recargando sin parar.
export function firstTry(version) {
  try {
    if (sessionStorage.getItem(TRIED_KEY) === version) return false;
    sessionStorage.setItem(TRIED_KEY, version);
    return true;
  } catch (err) {
    return false;
  }
}
