// Hilo aparte que calcula la huella de una cara ya enderezada (ver recognizer.js).
//
//  recibe { model }   → carga el modelo;    responde { ready }
//  recibe { pixels }  → 112×112 en RGBA;    responde { descriptor }
//  si algo falla responde { error }

const ORT_VERSION = '1.17.3'; // también funciona en móviles sin SIMD
const ORT_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;

let ort = null;
let session = null;

async function load(model) {
  ort = await import(`${ORT_BASE}esm/ort.wasm.min.js`);
  ort.env.wasm.wasmPaths = ORT_BASE;
  ort.env.wasm.numThreads = 1; // GitHub Pages no permite usar varios hilos
  session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  await describe(new Uint8ClampedArray(112 * 112 * 4)); // la primera pasada es la más lenta
}

async function describe(rgba) {
  const n = rgba.length / 4;
  const input = new Float32Array(3 * n); // primero todos los rojos, luego verdes y azules
  for (let i = 0; i < n; i++) {
    input[i] = rgba[i * 4];
    input[n + i] = rgba[i * 4 + 1];
    input[2 * n + i] = rgba[i * 4 + 2];
  }
  const side = Math.sqrt(n);
  const result = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, side, side]) });
  const v = result[session.outputNames[0]].data;
  const length = Math.hypot(...v) || 1;
  return Array.from(v, (x) => x / length);
}

if (typeof self !== 'undefined') {
  self.onmessage = async ({ data }) => {
    try {
      if (data.model) {
        await load(data.model);
        self.postMessage({ ready: true });
      } else {
        self.postMessage({ descriptor: await describe(data.pixels) });
      }
    } catch (err) {
      self.postMessage({ error: String((err && err.message) || err) });
    }
  };
}
