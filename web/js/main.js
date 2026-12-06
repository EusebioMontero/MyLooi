import { Eyes, EXPRESSION_NAMES } from './eyes.js';
import { Behavior, MOOD_LABELS } from './behavior.js';
import { FaceTracker } from './tracker.js';
import { Recognizer } from './recognizer.js';
import { People } from './people.js';
import { loadSettings, saveSettings, resetSettings } from './settings.js';
import { PROVIDERS, isConfigured, listModels } from './ai.js';
import { loadAiConfig, saveAiConfig, activeProvider } from './aiconfig.js';
import { Voice } from './voice.js';
import { Conversation } from './conversation.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const settings = loadSettings();
const eyes = new Eyes($('face'));
const behavior = new Behavior(eyes, settings);
const tracker = new FaceTracker($('cam'), {
  onFace: (result, now) => behavior.onFace(result, now),
  onStatus: (msg) => toast(msg, 5000),
});
const recognizer = new Recognizer($('cam'));
const people = new People();
const aiConfig = loadAiConfig();
const voice = new Voice();
const conversation = new Conversation();

const status = { camera: 'sin iniciar', vision: 'sin iniciar', recog: 'sin iniciar' };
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
    return;
  }

  loadRecognizer(); // en segundo plano: los ojos ya funcionan mientras carga
}

async function loadRecognizer() {
  try {
    status.recog = 'cargando…';
    await recognizer.load();
    status.recog = `listo (${recognizer.backend})`;
    behavior.recognition = true;
    setInterval(recognizeTick, 250);
  } catch (err) {
    console.error(err);
    status.recog = 'no disponible';
    toast('No se pudo cargar el reconocimiento de personas', 5000);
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

const PET_AFTER_MS = 700; // dedo apoyado este tiempo = caricia
const EDGE_PX = 32;       // franja del borde derecho donde empieza el gesto del panel
const SWIPE_PX = 60;      // lo que hay que arrastrar para abrir o cerrar el panel
const MOVE_PX = 10;       // más que esto ya no es un toque, es un arrastre
let petTimer = null;
let gesture = null;       // { id, x, y, fromEdge, dragging }

// Un toque normal en la cara: reacción, caricia si se mantiene, pantalla completa
function touchFace() {
  behavior.onTouch(performance.now());
  showGear();
  if (started && !document.fullscreenElement) goFullscreen();
  clearTimeout(petTimer);
  petTimer = setTimeout(() => behavior.onPet(true, performance.now()), PET_AFTER_MS);
}

$('face').addEventListener('pointerdown', (ev) => {
  // Con el panel abierto, tocar la cara solo lo cierra
  if (panelOpen) {
    setPanel(false);
    return;
  }
  $('face').setPointerCapture(ev.pointerId); // seguir el dedo aunque pase por encima del panel
  const fromEdge = ev.clientX >= window.innerWidth - EDGE_PX;
  gesture = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, fromEdge, dragging: false };
  // Si empieza en el borde puede ser el gesto del panel: el toque se decide al soltar
  if (!fromEdge) touchFace();
});

$('face').addEventListener('pointermove', (ev) => {
  if (!gesture || ev.pointerId !== gesture.id) return;
  const dx = ev.clientX - gesture.x;
  const dy = ev.clientY - gesture.y;
  if (Math.hypot(dx, dy) > MOVE_PX) clearTimeout(petTimer); // se mueve: no es una caricia
  if (gesture.fromEdge && (gesture.dragging || (dx < -MOVE_PX && Math.abs(dx) > Math.abs(dy)))) {
    gesture.dragging = true;
    dragPanel(-dx); // el panel sale siguiendo el dedo
  }
});

function endFaceGesture(ev) {
  clearTimeout(petTimer);
  behavior.onPet(false, performance.now());
  if (!gesture || ev.pointerId !== gesture.id) return;
  const g = gesture;
  gesture = null;
  const dx = ev.clientX - g.x;
  const dy = ev.clientY - g.y;
  if (g.dragging) {
    setPanel(ev.type === 'pointerup' && -dx >= SWIPE_PX);
  } else if (g.fromEdge && ev.type === 'pointerup' && Math.hypot(dx, dy) <= MOVE_PX) {
    touchFace(); // era un toque en el borde, no un gesto
    clearTimeout(petTimer);
  }
}

for (const type of ['pointerup', 'pointercancel']) {
  $('face').addEventListener(type, endFaceGesture);
}

// Si zarandean el móvil (o lo cogen de golpe), se asusta y luego se marea
const SHAKE_LIMIT = 14; // m/s², sin contar la gravedad
window.addEventListener('devicemotion', (event) => {
  const a = event.acceleration;
  let strength = null;
  if (a && a.x != null) {
    strength = Math.hypot(a.x, a.y, a.z);
  } else if (event.accelerationIncludingGravity && event.accelerationIncludingGravity.x != null) {
    const g = event.accelerationIncludingGravity;
    strength = Math.abs(Math.hypot(g.x, g.y, g.z) - 9.81);
  }
  if (strength != null && strength > SHAKE_LIMIT) behavior.onShake(performance.now());
});

let gearTimer = null;
function showGear() {
  $('btn-panel').classList.add('visible');
  $('edge-hint').classList.add('visible');
  clearTimeout(gearTimer);
  gearTimer = setTimeout(() => {
    $('btn-panel').classList.remove('visible');
    $('edge-hint').classList.remove('visible');
  }, 4000);
}

// ---------------------------------------------------------------------------
// Reconocimiento de personas

let capturing = false; // aprendiendo una cara: no reconocer a la vez

async function recognizeTick() {
  const now = performance.now();
  if (capturing || recognizer.busy || !behavior.wantsRecognition(now)) return;
  const face = tracker.last;
  if (!face || !face.found) return;
  behavior.markAttempt(now);
  const descriptor = await recognizer.describe(face.box);
  if (!descriptor || !behavior.faceVisible) return;
  behavior.onDescriptor(descriptor, people.match(descriptor, settings.recogThreshold), performance.now());

  // Si mientras preguntaba el nombre resulta que sí conoce a esta persona,
  // cierra el formulario (salvo que alguien esté escribiendo)
  const input = $('ask-name');
  if (isAskOpen() && behavior.identity.status === 'known' && !input.value.trim() && document.activeElement !== input) {
    closeAsk();
  }
}

// Toma n huellas de la cara que tenga delante (máx. 12 s)
async function captureSamples(n, onProgress) {
  const samples = [];
  const end = performance.now() + 12000;
  capturing = true;
  try {
    while (samples.length < n && performance.now() < end) {
      const face = tracker.last;
      if (face && face.found && behavior.faceVisible && !recognizer.busy) {
        const d = await recognizer.describe(face.box);
        if (d) {
          samples.push(d);
          if (onProgress) onProgress(samples.length);
          await sleep(350); // entre muestras, para que varíen un poco
          continue;
        }
      }
      await sleep(150);
    }
  } finally {
    capturing = false;
  }
  return samples;
}

// --- Formulario "¿Cómo te llamas?" ------------------------------------------

const ASK_COOLDOWN_MS = 3 * 60 * 1000; // tras "Ahora no", no vuelve a preguntar en 3 min
const ASK_TIMEOUT_MS = 25000;          // si nadie lo toca, se cierra solo
let askSamples = null;
let askCooldownUntil = 0;
let askTimer = null;

behavior.onUnknown = (samples) => {
  if (performance.now() < askCooldownUntil || panelOpen || capturing || isAskOpen()) return;
  askSamples = samples; // sigue llenándose mientras la cara esté delante
  $('ask-name').value = '';
  $('ask').classList.remove('hidden');
  eyes.lift = 0.16; // sube los ojos para que el formulario no los tape
  armAskTimeout();
};

function isAskOpen() {
  return !$('ask').classList.contains('hidden');
}

function armAskTimeout() {
  clearTimeout(askTimer);
  askTimer = setTimeout(() => {
    const input = $('ask-name');
    if (document.activeElement === input || input.value.trim()) armAskTimeout();
    else closeAsk();
  }, ASK_TIMEOUT_MS);
}

function closeAsk() {
  clearTimeout(askTimer);
  $('ask').classList.add('hidden');
  $('ask-name').blur();
  eyes.lift = 0;
  askSamples = null;
}

$('ask-name').addEventListener('input', armAskTimeout);

$('ask-later').addEventListener('click', () => {
  askCooldownUntil = performance.now() + ASK_COOLDOWN_MS;
  closeAsk();
});

$('ask').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = $('ask-name').value.trim();
  if (!name) {
    $('ask-name').focus();
    return;
  }
  let samples = (askSamples || []).slice();
  closeAsk();
  if (samples.length < 3) {
    toast('Mira a la cámara un momento…', 4000);
    samples = samples.concat(await captureSamples(3 - samples.length));
  }
  if (!samples.length) {
    toast('No he podido verte bien. Prueba otra vez desde ⚙.', 5000);
    return;
  }
  const known = !!people.findByName(name);
  const person = people.addSamples(name, samples);
  renderPeople();
  behavior.setKnown(person, performance.now(), known ? `¡Hola otra vez, ${person.name}!` : `¡Encantado, ${person.name}!`);
});

// --- Aprender una cara desde el panel ---------------------------------------

$('teach').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = $('teach-name').value.trim();
  if (!name) return;
  if (!recognizer.ready) {
    toast('El reconocimiento aún no está listo', 3000);
    return;
  }
  $('teach-name').blur();
  toast('Mira a la cámara… 0/5', 15000);
  const samples = await captureSamples(5, (n) => toast(`Mira a la cámara… ${n}/5`, 15000));
  if (samples.length < 2) {
    toast('No he podido verte bien. Acércate un poco y prueba otra vez.', 5000);
    return;
  }
  const person = people.addSamples(name, samples);
  $('teach-name').value = '';
  renderPeople();
  toast(`Aprendida la cara de ${person.name} (${person.samples.length} muestras)`, 3000);
  behavior.setKnown(person, performance.now(), `¡Hola, ${person.name}!`);
});

function renderPeople() {
  const ul = $('people-list');
  ul.textContent = '';
  if (!people.list.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Todavía no conoce a nadie';
    ul.appendChild(li);
    return;
  }
  for (const person of people.list) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = person.name;
    const count = document.createElement('small');
    count.textContent = `${person.samples.length} muestras`;
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = 'Borrar';
    let armed = null;
    del.addEventListener('click', () => {
      if (!armed) {
        del.textContent = '¿Seguro?';
        del.classList.add('confirm');
        armed = setTimeout(() => {
          armed = null;
          del.textContent = 'Borrar';
          del.classList.remove('confirm');
        }, 3000);
        return;
      }
      clearTimeout(armed);
      people.remove(person.id);
      if (behavior.identity.person && behavior.identity.person.id === person.id) {
        behavior.identity.status = 'none';
        behavior.identity.person = null;
      }
      renderPeople();
    });
    li.append(name, count, del);
    ul.appendChild(li);
  }
}

// ---------------------------------------------------------------------------
// Conversación con la IA

let talking = false;

function aiCfg() {
  const info = PROVIDERS[aiConfig.provider] || PROVIDERS.none;
  return activeProvider(aiConfig, info.model || '');
}

function aiReady() {
  return isConfigured(aiCfg());
}

function updateTalkButton() {
  $('btn-talk').classList.toggle('hidden', !aiReady());
}

$('btn-talk').addEventListener('click', () => talk());

// Escucha (o usa el texto escrito), pregunta a la IA y contesta con voz y expresión.
// Tocar el micrófono otra vez mientras escucha o habla lo para.
async function talk(typed) {
  if (talking) {
    voice.stop();
    return null;
  }
  if (!aiReady()) {
    toast('Configura la IA en el panel (desliza desde el borde derecho)', 4000);
    return null;
  }
  talking = true;
  $('btn-talk').classList.add('active');
  try {
    let text = (typed || '').trim();
    if (!text) {
      behavior.setTalk('listening', null, performance.now());
      eyes.say('Te escucho…', 15000);
      text = await voice.listen({ onPartial: (t) => t && eyes.say(t, 15000) });
      if (!text) {
        eyes.say('No te he oído', 1800);
        return null;
      }
    }
    eyes.say(text, 2500); // lo que ha entendido

    behavior.setTalk('thinking', null, performance.now());
    const id = behavior.identity;
    const t0 = performance.now();
    const reply = await conversation.ask(aiCfg(), text, {
      personality: aiConfig.personality,
      personId: id.person ? id.person.id : null,
      personName: id.person ? id.person.name : null,
      faceVisible: behavior.faceVisible,
    });
    $('ai-status').textContent = `Respuesta en ${((performance.now() - t0) / 1000).toFixed(1)} s: «${reply.say}» (${MOOD_LABELS[reply.expression] || reply.expression})`;

    behavior.setTalk('speaking', reply.expression, performance.now());
    await voice.speak(reply.say, {
      voiceURI: aiConfig.voiceURI,
      pitch: aiConfig.pitch,
      rate: aiConfig.rate,
      onSentence: (sentence) => eyes.say(sentence, 20000),
    });
    if (eyes.caption) eyes.caption.until = performance.now() + 400; // el subtítulo se desvanece
    return reply;
  } catch (err) {
    console.error(err);
    behavior.setTalk(null, null, performance.now());
    behavior.sequence([['sad', 1600]], performance.now());
    eyes.say('Ups, no he podido pensar', 2500);
    toast(err.message, 8000);
    $('ai-status').textContent = `Error: ${err.message}`;
    return null;
  } finally {
    behavior.setTalk(null, null, performance.now());
    talking = false;
    $('btn-talk').classList.remove('active');
  }
}

// --- Ajustes de IA en el panel ----------------------------------------------

function initAiPanel() {
  const sel = $('ai-provider');
  for (const [id, info] of Object.entries(PROVIDERS)) {
    const option = document.createElement('option');
    option.value = id;
    option.textContent = info.label;
    sel.appendChild(option);
  }

  const save = () => {
    saveAiConfig(aiConfig);
    updateTalkButton();
  };
  sel.addEventListener('change', () => {
    aiConfig.provider = sel.value;
    save();
    syncAiPanel();
  });
  $('ai-key').addEventListener('input', () => {
    aiConfig.keys[aiConfig.provider] = $('ai-key').value.trim();
    save();
  });
  $('ai-model').addEventListener('input', () => {
    aiConfig.models[aiConfig.provider] = $('ai-model').value.trim();
    save();
  });
  $('ai-url').addEventListener('input', () => {
    aiConfig.baseUrl = $('ai-url').value.trim();
    save();
  });
  $('ai-personality').addEventListener('input', () => {
    aiConfig.personality = $('ai-personality').value;
    save();
  });
  $('ai-voice').addEventListener('change', () => {
    aiConfig.voiceURI = $('ai-voice').value;
    save();
  });
  for (const key of ['pitch', 'rate']) {
    $(`ai-${key}`).addEventListener('input', () => {
      aiConfig[key] = Number($(`ai-${key}`).value);
      $(`out-ai-${key}`).textContent = aiConfig[key].toFixed(2);
      save();
    });
  }

  $('ai-list').addEventListener('click', async () => {
    if (!aiReady() && aiConfig.provider !== 'custom') {
      $('ai-status').textContent = 'Escribe antes la clave API.';
      return;
    }
    $('ai-status').textContent = 'Buscando modelos…';
    try {
      const models = await listModels(aiCfg());
      const list = $('ai-models');
      list.textContent = '';
      for (const id of models) {
        const option = document.createElement('option');
        option.value = id;
        list.appendChild(option);
      }
      $('ai-status').textContent = `${models.length} modelos disponibles: toca el campo Modelo para elegir.`;
    } catch (err) {
      $('ai-status').textContent = `Error: ${err.message}`;
    }
  });

  $('ai-test').addEventListener('click', () => {
    $('ai-status').textContent = 'Probando…';
    talk('Hola, preséntate en una frase.');
  });

  $('ai-typed').addEventListener('submit', (event) => {
    event.preventDefault();
    const text = $('ai-text').value.trim();
    if (!text) return;
    $('ai-text').value = '';
    $('ai-text').blur();
    talk(text);
  });

  if (voice.canSpeak) speechSynthesis.onvoiceschanged = fillVoices;
  syncAiPanel();
}

function syncAiPanel() {
  const p = aiConfig.provider;
  const info = PROVIDERS[p] || PROVIDERS.none;
  $('ai-provider').value = p;
  $('ai-fields').classList.toggle('hidden', p === 'none');
  $('ai-url-row').classList.toggle('hidden', !info.needsUrl);
  $('ai-key').value = aiConfig.keys[p] || '';
  $('ai-key').placeholder = info.keyHint || '';
  $('ai-model').value = aiConfig.models[p] || info.model || '';
  $('ai-models').textContent = '';
  $('ai-url').value = aiConfig.baseUrl;
  $('ai-personality').value = aiConfig.personality;
  for (const key of ['pitch', 'rate']) {
    $(`ai-${key}`).value = String(aiConfig[key]);
    $(`out-ai-${key}`).textContent = Number(aiConfig[key]).toFixed(2);
  }
  fillVoices();
  updateTalkButton();
}

function fillVoices() {
  const sel = $('ai-voice');
  sel.textContent = '';
  const auto = document.createElement('option');
  auto.value = '';
  auto.textContent = 'Automática (español)';
  sel.appendChild(auto);
  for (const v of voice.voices()) {
    const option = document.createElement('option');
    option.value = v.voiceURI;
    option.textContent = `${v.name} (${v.lang})`;
    sel.appendChild(option);
  }
  sel.value = aiConfig.voiceURI;
  if (sel.value !== aiConfig.voiceURI) sel.value = '';
}

// ---------------------------------------------------------------------------
// Panel de ajustes

// Se abre deslizando desde el borde derecho (o con ⚙) y se cierra deslizando
// hacia la derecha, con ✕ o tocando la cara.

$('btn-panel').addEventListener('click', () => setPanel(true));
$('btn-close').addEventListener('click', () => setPanel(false));

function setPanel(open) {
  const panel = $('panel');
  const wasOpen = panelOpen;
  panelOpen = open;
  panel.classList.remove('dragging');
  panel.style.transform = ''; // la posición final la pone el CSS, con animación
  panel.classList.toggle('open', open);
  if (open && !wasOpen) {
    renderPeople();
    updateStatus();
    drawPreview();
  }
}

// Coloca el panel según el dedo. shown = cuántos píxeles se ven del panel.
function dragPanel(shown) {
  const panel = $('panel');
  const width = panel.offsetWidth;
  const visible = Math.max(0, Math.min(width, shown));
  panel.classList.add('dragging');
  panel.style.transform = `translateX(${width - visible}px)`;
}

// Arrastrar el panel abierto hacia la derecha lo cierra.
// Los controles (deslizadores, botones…) no inician el gesto.
let panelGesture = null;

$('panel').addEventListener('pointerdown', (ev) => {
  if (ev.target.closest('input, select, button, textarea')) return;
  panelGesture = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, dragging: false };
});

$('panel').addEventListener('pointermove', (ev) => {
  const g = panelGesture;
  if (!g || ev.pointerId !== g.id) return;
  const dx = ev.clientX - g.x;
  const dy = ev.clientY - g.y;
  if (!g.dragging && dx > MOVE_PX && dx > Math.abs(dy)) {
    g.dragging = true;
    $('panel').setPointerCapture(ev.pointerId);
  }
  if (g.dragging) dragPanel($('panel').offsetWidth - dx);
});

function endPanelGesture(ev) {
  const g = panelGesture;
  if (!g || ev.pointerId !== g.id) return;
  panelGesture = null;
  // pointercancel = el navegador se ha quedado el gesto para hacer scroll
  if (g.dragging) setPanel(!(ev.type === 'pointerup' && ev.clientX - g.x >= SWIPE_PX));
}

for (const type of ['pointerup', 'pointercancel']) {
  $('panel').addEventListener(type, endPanelGesture);
}

const CONTROLS = [
  { key: 'mirrorX', type: 'bool' },
  { key: 'mirrorY', type: 'bool' },
  { key: 'glow', type: 'bool' },
  { key: 'glint', type: 'bool' },
  { key: 'depth3d', type: 'number' },
  { key: 'gain', type: 'number' },
  { key: 'offsetX', type: 'number' },
  { key: 'offsetY', type: 'number' },
  { key: 'detectHz', type: 'number' },
  { key: 'color', type: 'text' },
  { key: 'recogThreshold', type: 'number' },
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

for (const name of EXPRESSION_NAMES) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = MOOD_LABELS[name] || name;
  btn.addEventListener('click', () => behavior.force(name, performance.now()));
  $('expr-buttons').appendChild(btn);
}

function applySettings() {
  eyes.setColor(settings.color);
  eyes.setGlow(settings.glow);
  eyes.depth = settings.depth3d;
  eyes.glint = settings.glint;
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

  const id = behavior.identity;
  const dist = id.distance != null && isFinite(id.distance) ? ` · distancia ${id.distance.toFixed(2)}` : '';
  $('st-person').textContent =
    id.status === 'known' && id.person ? `${id.person.name}${dist}`
      : id.status === 'unknown' ? `desconocida${dist}`
        : id.status === 'checking' ? 'comprobando…'
          : '—';
  $('recog-status').textContent = recognizer.ready
    ? `Reconocimiento: ${status.recog} · ${Math.round(recognizer.ms)} ms por cara`
    : `Reconocimiento: ${status.recog}`;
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
renderPeople();
initAiPanel();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Para depurar desde la consola de Chrome (chrome://inspect)
window.mylooi = { eyes, behavior, tracker, recognizer, people, settings, aiConfig, voice, conversation, talk };
