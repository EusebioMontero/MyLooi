// Carga de MediaPipe Tasks Vision, compartida por todos los modelos
// (caras, rasgos de la cara, manos y objetos): la librería y su motor WASM
// se descargan una sola vez.
//
// Uso una versión fija de 2024, que funciona en navegadores algo antiguos
// como el Chrome que se queda en el Honor 8.

export const VISION_VERSION = '0.10.14';
const VISION_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VERSION}`;

let loading = null;

// Devuelve { vision, fileset }
export function loadVision() {
  if (!loading) {
    loading = (async () => {
      const vision = await import(`${VISION_BASE}/vision_bundle.mjs`);
      const fileset = await vision.FilesetResolver.forVisionTasks(`${VISION_BASE}/wasm`);
      return { vision, fileset };
    })();
    loading.catch(() => {
      loading = null; // si falla (sin conexión), se reintenta la próxima vez
    });
  }
  return loading;
}

// Crea una tarea (FaceDetector, FaceLandmarker…) probando primero la GPU.
// Devuelve { task, delegate }.
export async function createTask(className, options, delegates = ['GPU', 'CPU']) {
  const { vision, fileset } = await loadVision();
  let lastError = null;
  for (const delegate of delegates) {
    try {
      const task = await vision[className].createFromOptions(fileset, {
        ...options,
        baseOptions: { ...options.baseOptions, delegate },
      });
      return { task, delegate };
    } catch (err) {
      console.warn(`[vision] ${className} no arranca con ${delegate}`, err);
      lastError = err;
    }
  }
  throw lastError;
}
