import { Eyes } from './eyes.js';
import { Behavior, MOOD_LABELS } from './behavior.js';
import { FaceTracker } from './tracker.js';
import { loadSettings, saveSettings, resetSettings } from './settings.js';

const $ = (id) => document.getElementById(id);

const settings = loadSettings();
const eyes = new Eyes($('face'));
const behavior = new Behavior(eyes, settings);
const tracker = new FaceTracker($('cam'), {
  onFace: (result, now) => behavior.onFace(result, now),
  onStatus: (msg) => toast(msg, 5000),
});

const status = { camera: 'sin iniciar', vision: 'sin iniciar' };
let started = false;
let panelOpen = false;

// ---------------------------------------------------------------------------
// Bucle de animación (máximo 30 fotogramas por segundo para ahorrar batería)

const FRAME_MS = 1000 / 30;
let lastDraw = 0;
let lastStatus = 0;

function frame(now) {
  requestAnimationFrame(frame);
  if (now - lastDraw < FRAME_MS - 2) return;
  const dt = Math.min((now - (lastDraw || now)) / 1000, 0.1);
  lastDraw = now;

  behavior.update(dt, now);
  eyes.update(dt, now);
  eyes.draw();

  if (panelOpen && now - lastStatus > 150) {
    lastStatus = now;
    updateStatus();
    drawPreview();
  }
}
requestAnimationFrame(frame);

// ---------------------------------------------------------------------------
// Arranque: hace falta un toque para la pantalla completa y la cámara

$('start').addEventListener('click', start, { once: true });

async function start() {
  started = true;
  $('start').classList.add('hidden');
  await goFullscreen();
  keepAwake();

  try {
    status.camera = 'iniciando…';
    const { width, height } = await tracker.startCamera();
    status.camera = `${width}×${height}`;
  } catch (err) {
    console.error(err);
    status.camera = 'no disponible';
    toast(cameraErrorText(err), 7000);
    return; // Sin cámara sigue funcionando: mira alrededor y se duerme
  }

  try {
    status.vision = 'cargando…';
    toast('Cargando la detección de caras…', 4000);
    await tracker.loadModel();
    status.vision = `lista (${tracker.stats.delegate})`;
    toast('¡Ya te veo!', 2000);
    tracker.start(settings.detectHz);
  } catch (err) {
    console.error(err);
    status.vision = 'error';
    toast('No se pudo cargar la detección de caras. ¿Hay conexión a internet?', 7000);
  }
}

function cameraErrorText(err) {
  if (err && err.name === 'NotAllowedError') {
    return 'Permiso de cámara denegado. Actívalo en los ajustes del sitio en Chrome.';
  }
  if (err && (err.name === 'NotFoundError' || err.name === 'OverconstrainedError')) {
    return 'No encuentro la cámara frontal.';
  }
  return `No se pudo abrir la cámara: ${err && err.message ? err.message : err}`;
}

async function goFullscreen() {
  const el = document.documentElement;
  try {
    if (!document.fullscreenElement && el.requestFullscreen) {
      await el.requestFullscreen({ navigationUI: 'hide' });
    }
  } catch (err) {
    // Algunos navegadores no lo permiten; no pasa nada
  }
  try {
    if (screen.orientation && screen.orientation.lock) {
      await screen.orientation.lock('landscape');
    }
  } catch (err) {
    // Solo funciona en pantalla completa o como app instalada
  }
}

// Que la pantalla no se apague mientras el robot está despierto
async function keepAwake() {
  try {
    if ('wakeLock' in navigator) await navigator.wakeLock.request('screen');
  } catch (err) {
    // Sin Wake Lock: hay que subir el tiempo de apagado de pantalla a mano
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && started) keepAwake();
});

// ---------------------------------------------------------------------------
// Toques en la cara

$('face').addEventListener('pointerdown', () => {
  behavior.onTouch(performance.now());
  showGear();
  if (started && !document.fullscreenElement) goFullscreen();
});

let gearTimer = null;
function showGear() {
  $('btn-panel').classList.add('visible');
  clearTimeout(gearTimer);
  gearTimer = setTimeout(() => $('btn-panel').classList.remove('visible'), 4000);
}

// ---------------------------------------------------------------------------
// Panel de ajustes

$('btn-panel').addEventListener('click', () => setPanel(true));
$('btn-close').addEventListener('click', () => setPanel(false));

function setPanel(open) {
  panelOpen = open;
  $('panel').classList.toggle('hidden', !open);
  if (open) {
    updateStatus();
    drawPreview();
  }
}

const CONTROLS = [
  { key: 'mirrorX', type: 'bool' },
  { key: 'mirrorY', type: 'bool' },
  { key: 'glow', type: 'bool' },
  { key: 'gain', type: 'number' },
  { key: 'offsetX', type: 'number' },
  { key: 'offsetY', type: 'number' },
  { key: 'detectHz', type: 'number' },
  { key: 'color', type: 'text' },
];

function syncControls() {
  for (const { key, type } of CONTROLS) {
    const el = $(`set-${key}`);
    if (type === 'bool') el.checked = !!settings[key];
    else el.value = String(settings[key]);
    const out = $(`out-${key}`);
    if (out) out.textContent = Number(settings[key]).toFixed(2);
  }
}

for (const { key, type } of CONTROLS) {
  const el = $(`set-${key}`);
  const handler = () => {
    if (type === 'bool') settings[key] = el.checked;
    else if (type === 'number') settings[key] = Number(el.value);
    else settings[key] = el.value;
    saveSettings(settings);
    applySettings();
    syncControls();
  };
  el.addEventListener(type === 'bool' || el.tagName === 'SELECT' ? 'change' : 'input', handler);
}

$('btn-reset').addEventListener('click', () => {
  Object.assign(settings, resetSettings());
  applySettings();
  syncControls();
  toast('Ajustes restaurados', 2000);
});

for (const btn of $('expr-buttons').querySelectorAll('button')) {
  btn.addEventListener('click', () => behavior.force(btn.dataset.expr, performance.now()));
}

function applySettings() {
  eyes.setColor(settings.color);
  eyes.setGlow(settings.glow);
  tracker.setRate(settings.detectHz);
  document.documentElement.style.setProperty('--accent', settings.color);
}

function updateStatus() {
  const r = tracker.last;
  $('st-camera').textContent = status.camera;
  $('st-vision').textContent = status.vision;
  $('st-fps').textContent = tracker.detector
    ? `${tracker.stats.fps.toFixed(1)} por segundo · ${tracker.stats.ms.toFixed(0)} ms cada una`
    : '—';
  $('st-face').textContent =
    r && r.found && behavior.faceVisible
      ? `sí · ${Math.round(r.w * 100)}% del ancho · confianza ${Math.round(r.score * 100)}%`
      : 'no';
  $('st-mood').textContent = MOOD_LABELS[behavior.mood] || behavior.mood;
}

// Vista previa de la cámara con el recuadro de la cara (en espejo, como un selfie)
function drawPreview() {
  const canvas = $('preview');
  const ctx = canvas.getContext('2d');
  const v = $('cam');
  ctx.fillStyle = '#111';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (v.readyState < 2 || !v.videoWidth) return;

  ctx.save();
  ctx.translate(canvas.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
  const r = tracker.last;
  if (r && r.found && behavior.faceVisible) {
    const sx = canvas.width / r.frameW;
    const sy = canvas.height / r.frameH;
    ctx.strokeStyle = settings.color;
    ctx.lineWidth = 2;
    ctx.strokeRect(r.box.originX * sx, r.box.originY * sy, r.box.width * sx, r.box.height * sy);
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Avisos

let toastTimer = null;
function toast(text, ms = 3000) {
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), ms);
}

// ---------------------------------------------------------------------------

applySettings();
syncControls();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Para depurar desde la consola de Chrome (chrome://inspect)
window.mylooi = { eyes, behavior, tracker, settings };
