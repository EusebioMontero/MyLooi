import { Eyes, EXPRESSION_NAMES } from './eyes.js';
import { Behavior, MOOD_LABELS } from './behavior.js';
import { FaceTracker } from './tracker.js';
import { Recognizer } from './recognizer.js';
import { snapshot } from './snapshot.js';
import { Perception } from './perception.js';
import { MoodReader, USER_MOODS } from './mood.js';
import { ActionReader, ACTION_LABELS } from './actions.js';
import { ObjectWatcher, reactionFor, withArticle, objectInfo } from './objects.js';
import { MirrorMapper } from './mirror.js';
import { WakeDetector, WakeListener, calibrate, bestSubset } from './wake.js';
import { FaceViews, People } from './people.js';
import { loadSettings, saveSettings, resetSettings } from './settings.js';
import { PROVIDERS, isConfigured, listModels } from './ai.js';
import { loadAiConfig, saveAiConfig, activeProvider, CHIRPS, GEMINI } from './aiconfig.js';
import { Voice, splitSentences } from './voice.js';
import { Chirps } from './chirps.js';
import { GeminiVoice, GEMINI_VOICES, listSpainVoices, pickRobotVoice } from './gemini-voice.js';
import { parseCommand, AI_ACTIONS } from './commands.js';
import { Album, takePicture, photoName } from './photo.js';
import { VERSION, publishedVersion, updateApp, firstTry } from './version.js';
import { log, captureErrors, formatTime } from './log.js';

captureErrors(log); // errores de consola y sin capturar → registro del panel
import { Conversation } from './conversation.js';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const settings = loadSettings();
const eyes = new Eyes($('face'));
const behavior = new Behavior(eyes, settings);
const tracker = new FaceTracker($('cam'), {
  onFace: (result, now) => behavior.onFace(result, now),
  onStatus: (msg) => log.error(msg),
});
const recognizer = new Recognizer($('cam'));
const people = new People();
const faceViews = new FaceViews();
const aiConfig = loadAiConfig();
const voice = new Voice();
const chirps = new Chirps();
const geminiVoice = new GeminiVoice(chirps);
const conversation = new Conversation();
const perception = new Perception($('cam'));
const moodReader = new MoodReader();
const actionReader = new ActionReader();
const watcher = new ObjectWatcher();
const mirrorMapper = new MirrorMapper();
behavior.onSound = (name) => {
  if (settings.sfx) chirps.effect(name);
};
// Frases cortas de las reacciones (al ver un objeto, tu ánimo…)
behavior.onSpeak = (text, expr) => {
  if (!settings.sfx || talking) return;
  sayReaction(text, expr);
};

const status = { camera: 'sin iniciar', vision: 'sin iniciar', recog: 'sin iniciar' };
let started = false;
let panelOpen = false;
let shooting = false;   // haciendo una foto
let shownPhoto = null;  // foto abierta en grande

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

  // Mientras el robot habla o comenta algo, no escucha su nombre (se oiría a sí mismo)
  wakeDetector.muted = commenting || !!behavior.talk || now - behavior.lastSpeechAt < 2500;
  const focus = watcher.focusPoint(now);
  if (focus) behavior.lookAt(focus, now, 200); // sigue con la mirada el objeto que le enseñas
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
  chirps.unlock(); // el navegador solo deja sonar audio tras un toque
  $('start').classList.add('hidden');
  await goFullscreen();
  keepAwake();

  try {
    status.camera = 'iniciando…';
    const { width, height } = await tracker.startCamera();
    status.camera = `${width}×${height}`;
    log.info(`Cámara frontal abierta a ${width}×${height}`);
  } catch (err) {
    status.camera = 'no disponible';
    log.error(cameraErrorText(err));
    eyes.say('No puedo usar la cámara', 3000);
    syncWakeListening(); // sin cámara también puedes llamarle
    return; // Sin cámara sigue funcionando: mira alrededor y se duerme
  }

  try {
    status.vision = 'cargando…';
    log.info('Cargando la detección de caras…');
    await tracker.loadModel();
    status.vision = `lista (${tracker.stats.delegate})`;
    log.info(`Detección de caras lista (${tracker.stats.delegate})`);
    tracker.start(settings.detectHz);
    $('btn-mirror').classList.remove('hidden');
  } catch (err) {
    status.vision = 'error';
    log.error(`No se pudo cargar la detección de caras. ¿Hay conexión a internet? (${err.message})`);
    syncWakeListening();
    return;
  }

  loadRecognizer(); // en segundo plano: los ojos ya funcionan mientras carga
  perception.start();
  tunePerception();
  setInterval(tunePerception, 1000);
  syncWakeListening();
}

async function loadRecognizer() {
  try {
    status.recog = 'cargando…';
    const t0 = performance.now();
    await recognizer.load();
    status.recog = `listo (${recognizer.backend})`;
    log.info(`Reconocimiento de personas listo (${recognizer.backend}) en ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    await relearnFromPhotos();
    behavior.recognition = true;
    setInterval(recognizeTick, 250);
  } catch (err) {
    status.recog = 'no disponible';
    log.error(`No se pudo cargar el reconocimiento de personas (${err.message})`);
  }
}

// Las personas guardadas con el modelo anterior no tienen huella de este:
// se saca de su foto para no tener que presentarse otra vez.
async function relearnFromPhotos() {
  for (const person of people.list.filter((p) => !p.samples.length)) {
    const descriptor = person.photo ? await recognizer.describePhoto(person.photo).catch(() => null) : null;
    if (descriptor) {
      people.addSamples(person.name, [descriptor]);
      log.info(`${person.name}: cara recuperada de su foto para el nuevo reconocimiento`);
    } else {
      log.warn(`${person.name}: hay que volver a aprender su cara. Ponte delante y usa ⚙ → Personas.`);
    }
  }
  renderPeople();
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
  chirps.unlock();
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
let viewsOf = null;    // a qué identidad pertenecen las imágenes de faceViews

async function recognizeTick() {
  const now = performance.now();
  // En modo espejo no reconoce: todo el tiempo es para copiar tu cara
  if (settings.mirror || capturing || recognizer.busy || !behavior.wantsRecognition(now)) return;
  const face = tracker.last;
  if (!face || !face.found) return;
  behavior.markAttempt(now);
  const descriptor = await recognizer.describe(face.box);
  if (!descriptor || !behavior.faceVisible) return;
  const before = behavior.identity;
  if (viewsOf !== before) faceViews.reset(); // se fue la cara o entró otra
  const seen = faceViews.add(descriptor);
  const match = people.match(seen.descriptor, settings.faceTolerance, seen.views);
  const beforeKey = `${before.status}|${before.person ? before.person.id : ''}`;
  behavior.onDescriptor(descriptor, match, performance.now());
  const after = behavior.identity;
  viewsOf = after;
  if (seen.views > 1 && people.learn(match, descriptor)) {
    renderPeople();
    log.info(`Nueva muestra de ${match.person.name} (${match.person.samples.length})`);
  }
  if (`${after.status}|${after.person ? after.person.id : ''}` !== beforeKey) {
    const dist = after.distance != null && isFinite(after.distance) ? ` (distancia ${after.distance.toFixed(2)})` : '';
    if (after.status === 'known') log.info(`Reconocida: ${after.person.name}${dist}`);
    else if (after.status === 'unknown') log.info(`Cara desconocida${dist}`);
  }

  // Si mientras preguntaba el nombre resulta que sí conoce a esta persona,
  // cierra el formulario (salvo que alguien esté escribiendo)
  const input = $('ask-name');
  if (isAskOpen() && behavior.identity.status === 'known' && !input.value.trim() && document.activeElement !== input) {
    closeAsk();
  }
}

// Toma n huellas de la cara que tenga delante (máx. 12 s) y una foto
async function captureSamples(n, onProgress) {
  const samples = [];
  let photo = null;
  const end = performance.now() + 12000;
  capturing = true;
  try {
    while (samples.length < n && performance.now() < end) {
      const face = tracker.last;
      if (face && face.found && behavior.faceVisible && !recognizer.busy) {
        const d = await recognizer.describe(face.box);
        if (d) {
          samples.push(d);
          if (!photo) photo = snapshot($('cam'), face.box);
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
  return { samples, photo };
}

// --- Formulario "¿Cómo te llamas?" ------------------------------------------

const ASK_COOLDOWN_MS = 3 * 60 * 1000; // tras "Ahora no", no vuelve a preguntar en 3 min
const ASK_TIMEOUT_MS = 25000;          // si nadie lo toca, se cierra solo
let askSamples = null;
let askPhoto = null; // foto del momento en que vio al desconocido
let askCooldownUntil = 0;
let askTimer = null;

behavior.onUnknown = (samples) => {
  // En modo espejo no pregunta: estás jugando
  if (performance.now() < askCooldownUntil || panelOpen || capturing || isAskOpen() || settings.mirror || shooting || shownPhoto) return;
  askSamples = samples; // sigue llenándose mientras la cara esté delante
  const face = tracker.last;
  askPhoto = face && face.found ? snapshot($('cam'), face.box) : null;
  const img = $('ask-photo');
  if (askPhoto) img.src = askPhoto;
  img.classList.toggle('hidden', !askPhoto);
  $('ask').classList.toggle('with-photo', !!askPhoto);
  if (askPhoto) log.info('Foto del desconocido tomada para el formulario');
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
  askPhoto = null;
  $('ask-photo').removeAttribute('src');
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
  let photo = askPhoto;
  closeAsk();
  if (samples.length < 3) {
    eyes.say('Mírame un momento…', 4000);
    const more = await captureSamples(3 - samples.length);
    samples = samples.concat(more.samples);
    photo = photo || more.photo;
  }
  if (!samples.length) {
    eyes.say('No te he visto bien', 2500);
    log.warn(`No se pudo aprender la cara de ${name}: no se vio bien. Prueba desde ⚙ → Personas.`);
    return;
  }
  const known = !!people.findByName(name);
  const person = people.addSamples(name, samples, photo);
  renderPeople();
  log.info(`${known ? 'Más muestras para' : 'Nueva persona:'} ${person.name} (${person.samples.length} muestras)`);
  behavior.setKnown(person, performance.now(), known ? `¡Hola otra vez, ${person.name}!` : `¡Encantado, ${person.name}!`);
});

// ---------------------------------------------------------------------------
// Visión: tu ánimo, lo que haces, los objetos que le enseñas y el modo espejo

let noFaceSince = 0;
let lastAiCommentAt = -Infinity;
let commenting = false;

// Ajusta cuántas veces por segundo trabaja cada modelo según lo que haga falta.
// Sin nadie delante o dormido, descansa (ahorra batería).
function tunePerception() {
  if (!started || !tracker.detector) return;
  const now = performance.now();
  if (behavior.faceVisible) noFaceSince = 0;
  else if (!noFaceSince) noFaceSince = now;
  const away = noFaceSince && now - noFaceSince > 3000;
  const asleep = behavior.mood === 'sleeping';
  const mirror = settings.mirror;
  const rates = { face: 0, hands: 0, objects: 0 };
  if (!asleep) {
    if (mirror) {
      rates.face = away ? 0 : 12;
    } else {
      if (settings.see && !away) {
        rates.face = 4;
        rates.hands = 3;
      }
      if (settings.objects || settings.see) rates.objects = watcher.focus ? 4 : away ? 0.5 : 1;
    }
  }
  perception.setRates(rates);
  if (away && moodReader.mood !== 'neutral') {
    // Sin nadie delante, su ánimo ya no cuenta
    moodReader.reset();
    behavior.userMood = 'neutral';
  }
}

perception.onStatus = (name, state, err) => {
  const label = { face: 'rasgos de la cara', hands: 'manos', objects: 'objetos' }[name];
  if (state === 'loading') log.info(`Cargando el modelo de ${label}…`);
  if (state === 'ready') log.info(`Modelo de ${label} listo (${perception.delegate[name]})`);
  if (state === 'error') log.error(`No se pudo cargar el modelo de ${label} (${err && err.message ? err.message : err})`);
};

perception.onResult = (name, data, now) => {
  if (name === 'face') {
    if (!data) return;
    if (settings.mirror) {
      behavior.setMirror(mirrorMapper.map(data, settings), now);
      return;
    }
    const mood = moodReader.update(data.bs, now);
    if (mood) {
      log.info(`Tu ánimo: ${USER_MOODS[mood]}`);
      behavior.onUserMood(mood, now);
    }
    const events = actionReader.update({ face: data, hands: perception.hands, objects: perception.objects }, now);
    behavior.currentAction = actionReader.current;
    for (const ev of events) {
      log.info(`Acción: ${ACTION_LABELS[ev.type]}${ev.detail && ev.type !== 'wink' ? ` (${ev.detail})` : ''}`);
      behavior.onUserAction(ev, now);
    }
  } else if (name === 'objects') {
    if (!settings.objects) return;
    const fresh = watcher.update(data, now);
    if (fresh) commentObject(fresh, now);
  }
};

// Le has enseñado algo nuevo: lo mira y dice algo (con la IA si se puede)
async function commentObject(o, now) {
  const what = withArticle(o.name, 'un');
  log.info(`Objeto nuevo: ${what} (${Math.round(o.score * 100)}%)`);
  if (talking || commenting || behavior.talk) return;
  const useAi = settings.aiComments && aiReady() && now - lastAiCommentAt > 20000;
  if (!useAi) {
    behavior.react(reactionFor(o.name), now);
    return;
  }
  // Mientras la IA piensa, lo mira con curiosidad
  lastAiCommentAt = now;
  commenting = true;
  behavior.react({ expression: 'curious', gesture: 'exclaim', say: null }, now);
  try {
    const reply = await conversation.ask(aiCfg(), `[Te enseñan ${what}. Di algo corto y simpático sobre ello.]`, aiContext());
    log.info(`IA sobre ${what}: «${reply.say}»`);
    await speakReply(reply);
  } catch (err) {
    log.warn(`La IA no ha podido comentar ${what}: ${err.message}`);
    behavior.react(reactionFor(o.name), performance.now());
  } finally {
    commenting = false;
  }
}

// Lo que sabe de ti, para la IA
function aiContext() {
  const id = behavior.identity;
  const now = performance.now();
  const fresh = (at) => now - at < 3000;
  return {
    personality: aiConfig.personality,
    personId: id.person ? id.person.id : null,
    personName: id.person ? id.person.name : null,
    faceVisible: behavior.faceVisible,
    userMood: perception.face && fresh(perception.face.at) && moodReader.mood !== 'neutral' ? USER_MOODS[moodReader.mood] : null,
    userAction: actionReader.describe(now),
    objects: fresh(perception.objectsAt) ? watcher.describe(perception.objects) : [],
    wakeWord: wakeStore.templates.length ? wakeStore.word : null,
  };
}

function setMirror(on) {
  settings.mirror = on;
  saveSettings(settings);
  syncControls();
  $('btn-mirror').classList.toggle('on', on);
  if (on) {
    eyes.say('Modo espejo: ¡imítame!', 2200);
    log.info('Modo espejo activado');
  } else {
    behavior.mirror = null;
    log.info('Modo espejo desactivado');
  }
  behavior.mirrorOn = on;
  tunePerception();
}

$('btn-mirror').addEventListener('click', () => {
  chirps.unlock();
  setMirror(!settings.mirror);
});

// ---------------------------------------------------------------------------
// Llamarle por su nombre: escucha continua de la palabra clave ("looi")
// sin internet (wake.js). Al oírla, escucha tu petición y la atiende la IA.

const WAKE_KEY = 'mylooi.wake.v1';
const wakeStore = loadWake(); // { word, templates }
const wakeDetector = new WakeDetector();
const wakeListener = new WakeListener(wakeDetector);
let wakeTraining = false;
let micBusy = false;       // el reconocimiento de voz de Chrome está usando el micrófono
let wakeMicError = null;   // si no deja usar el micrófono, no se insiste
let lastWakeCheck = null;  // { distance, match, at }

function loadWake() {
  try {
    const d = JSON.parse(localStorage.getItem(WAKE_KEY));
    if (d && typeof d.word === 'string') return { word: d.word || 'looi', templates: Array.isArray(d.templates) ? d.templates : [] };
  } catch (err) {
    // sin datos guardados
  }
  return { word: 'looi', templates: [] };
}

function saveWake() {
  try {
    localStorage.setItem(WAKE_KEY, JSON.stringify(wakeStore));
  } catch (err) {
    log.warn(`No se pudieron guardar las grabaciones de la palabra (${err.message})`);
  }
}

function applyWake() {
  const { threshold } = calibrate(wakeStore.templates, settings.wakeSensitivity);
  wakeDetector.templates = wakeStore.templates;
  wakeDetector.threshold = threshold;
  updateWakeStatus();
  syncWakeListening();
}

// Escucha solo si toca: activado y con grabaciones (o grabando), la app
// delante y el micrófono libre
function wantWake() {
  return started && !document.hidden && !micBusy && !wakeMicError && (wakeTraining || (settings.wake && wakeStore.templates.length > 0));
}

async function syncWakeListening() {
  if (wantWake()) {
    if (wakeListener.running) return;
    try {
      await wakeListener.start();
      log.info(`Escuchando «${wakeStore.word}»`);
    } catch (err) {
      wakeMicError = err.name === 'NotAllowedError' ? 'Permiso de micrófono denegado: actívalo en los ajustes del sitio.' : err.message;
      log.error(`No puedo escuchar «${wakeStore.word}»: ${wakeMicError}`);
    }
  } else if (wakeListener.running && !wakeTraining) {
    wakeListener.stop();
  }
  updateWakeStatus();
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) wakeMicError = null; // al volver, lo intenta otra vez
  syncWakeListening();
});

function updateWakeStatus() {
  const el = $('wake-status');
  if (!el || wakeTraining) return;
  const n = wakeStore.templates.length;
  const parts = [];
  if (wakeMicError) parts.push(`Sin micrófono: ${wakeMicError}`);
  else if (!n) parts.push(`Graba la palabra «${wakeStore.word}» para que te reconozca.`);
  else if (!settings.wake) parts.push(`${n} grabaciones de «${wakeStore.word}». Escucha desactivada.`);
  else parts.push(`${wakeListener.running ? 'Escuchando' : 'Preparado para escuchar'} «${wakeStore.word}» · ${n} grabaciones · umbral ${wakeDetector.threshold.toFixed(2)}`);
  if (lastWakeCheck && performance.now() - lastWakeCheck.at < 60000) {
    parts.push(`Último sonido: ${lastWakeCheck.distance.toFixed(2)} ${lastWakeCheck.match ? '(¡era la palabra!)' : '(no era la palabra)'}`);
  }
  el.textContent = parts.join(' · ');
}

wakeDetector.onCheck = ({ distance, match }) => {
  lastWakeCheck = { distance, match, at: performance.now() };
  if (panelOpen) updateWakeStatus();
};

wakeDetector.onWake = ({ distance }) => {
  if (talking || commenting || wakeTraining || settings.mirror) return;
  log.info(`He oído «${wakeStore.word}» (parecido ${distance.toFixed(2)}, umbral ${wakeDetector.threshold.toFixed(2)})`);
  behavior.onWake(performance.now());
  eyes.say('¿Sí?', 1200);
  talk();
};

$('wake-word').value = wakeStore.word;
$('wake-word').addEventListener('change', () => {
  const word = $('wake-word').value.trim() || 'looi';
  $('wake-word').value = word;
  if (word === wakeStore.word) return;
  // Las grabaciones eran de la palabra anterior
  wakeStore.word = word;
  wakeStore.templates = [];
  saveWake();
  log.info(`Nueva palabra para llamarle: «${word}». Grábala para que la reconozca.`);
  applyWake();
});

$('wake-clear').addEventListener('click', () => {
  wakeStore.templates = [];
  saveWake();
  lastWakeCheck = null;
  applyWake();
  log.info('Grabaciones de la palabra borradas');
});

$('wake-train').addEventListener('click', async () => {
  if (wakeTraining) return;
  chirps.unlock();
  const word = $('wake-word').value.trim() || 'looi';
  wakeStore.word = word;
  wakeMicError = null;
  wakeTraining = true;
  const status = $('wake-status');
  const btn = $('wake-train');
  btn.disabled = true;
  const samples = [];
  try {
    await syncWakeListening();
    if (!wakeListener.running) throw new Error(wakeMicError || 'no se pudo abrir el micrófono');
    await sleep(1200); // que aprenda el ruido de fondo
    // 3 grabaciones; si no se parecen entre sí, hasta 2 más y se queda con las 3 mejores
    let picked = [];
    let spread = Infinity;
    for (let i = 1; i <= 5; i++) {
      const total = i <= 3 ? 3 : i;
      status.textContent = i <= 3 ? `Di «${word}» (${i} de 3)…` : `Una vez más, por favor: «${word}»…`;
      eyes.say(i <= 3 ? `Di «${word}» (${i}/${total})` : `Otra vez: «${word}»`, 8000);
      const t = await Promise.race([wakeDetector.record(), sleep(8000).then(() => null)]);
      if (!t) {
        wakeDetector.cancelRecording();
        throw new Error('no te he oído; acércate un poco y prueba otra vez');
      }
      samples.push(t);
      if (samples.length >= 3) ({ picked, spread } = bestSubset(samples, 3));
      const done = samples.length >= 3 && (spread <= 0.15 || samples.length === 5);
      // Sin pitidos: el micrófono los oiría como si fuera tu voz
      eyes.say(done ? '¡Aprendida!' : '¡Bien! Otra vez…', 1500);
      await sleep(700);
      if (done) break;
    }
    wakeStore.templates = picked;
    saveWake();
    const { threshold } = calibrate(picked, settings.wakeSensitivity);
    log.info(`Palabra «${word}» aprendida con ${samples.length} grabaciones (diferencia entre las 3 mejores ${spread.toFixed(2)}, umbral ${threshold.toFixed(2)})`);
    if (spread > 0.2) log.warn('Las tres grabaciones se parecen poco: si no te reconoce bien, repítelas en un sitio tranquilo.');
    settings.wake = true;
    saveSettings(settings);
    syncControls();
    behavior.sequence([['happy', 1500]], performance.now());
  } catch (err) {
    log.warn(`No se pudo grabar la palabra: ${err.message}`);
    status.textContent = `No se pudo grabar: ${err.message}.`;
    eyes.say('No te he oído bien', 1800);
  } finally {
    wakeTraining = false;
    btn.disabled = false;
    applyWake();
  }
});

// --- Aprender una cara desde el panel ---------------------------------------

$('teach').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = $('teach-name').value.trim();
  if (!name) return;
  const teachStatus = $('teach-status');
  if (!recognizer.ready) {
    teachStatus.textContent = 'El reconocimiento aún no está listo.';
    return;
  }
  $('teach-name').blur();
  teachStatus.textContent = 'Mira a la cámara… 0/5';
  const { samples, photo } = await captureSamples(5, (n) => {
    teachStatus.textContent = `Mira a la cámara… ${n}/5`;
  });
  if (samples.length < 2) {
    teachStatus.textContent = 'No te he visto bien. Acércate un poco y prueba otra vez.';
    log.warn(`No se pudo aprender la cara de ${name}`);
    return;
  }
  const person = people.addSamples(name, samples, photo);
  $('teach-name').value = '';
  renderPeople();
  teachStatus.textContent = `Aprendida la cara de ${person.name} (${person.samples.length} muestras).`;
  log.info(`Aprendida la cara de ${person.name} (${person.samples.length} muestras)`);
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
    let avatar;
    if (person.photo) {
      avatar = document.createElement('img');
      avatar.src = person.photo;
      avatar.alt = '';
    } else {
      avatar = document.createElement('span'); // sin foto: la inicial
      avatar.textContent = person.name.charAt(0).toUpperCase();
    }
    avatar.className = 'avatar';
    const name = document.createElement('span');
    name.textContent = person.name;
    const count = document.createElement('small');
    const n = person.samples.length;
    count.textContent = `${n} muestra${n === 1 ? '' : 's'}`;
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
    li.append(avatar, name, count, del);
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
  // Sin IA también sirve, para las órdenes («hazme una foto»…)
  const show = aiReady() || voice.canListen;
  $('btn-talk').classList.toggle('hidden', !show);
  $('btn-mirror').classList.toggle('solo', !show);
}

$('btn-talk').addEventListener('click', () => talk());

// Escucha (o usa el texto escrito). Si es una orden que conoce, la hace; si no,
// pregunta a la IA y contesta con voz y expresión.
// Tocar el micrófono otra vez mientras escucha o habla lo para.
async function talk(typed) {
  chirps.unlock(); // el toque permite al navegador sonar
  if (talking) {
    shotCancelled = true;
    stopSpeaking();
    return null;
  }
  if (shooting) return null;
  if (!aiReady() && !typed && !voice.canListen) {
    needAi();
    return null;
  }
  closePhoto();
  talking = true;
  shotCancelled = false;
  $('btn-talk').classList.add('active');
  // El reconocimiento de voz de Chrome necesita el micrófono para él solo
  micBusy = true;
  if (wakeListener.running) {
    wakeListener.stop();
    await sleep(300);
  }
  try {
    let text = (typed || '').trim();
    if (!text) {
      behavior.setTalk('listening', null, performance.now());
      if (settings.sfx) chirps.effect('listen');
      eyes.say('Te escucho…', 15000);
      text = await voice.listen({ onPartial: (t) => t && eyes.say(t, 15000) });
      if (!text) {
        eyes.say('No te he oído', 1800);
        return null;
      }
    }
    eyes.say(text, 2500); // lo que ha entendido

    const command = parseCommand(text, [wakeStore.word]);
    if (command) {
      log.info(`Orden: «${text}» → ${command.type}`);
      await runCommand(command);
      return null;
    }
    if (!aiReady()) {
      log.info(`No conozco la orden «${text}»`);
      needAi();
      return null;
    }

    behavior.setTalk('thinking', null, performance.now());
    const id = behavior.identity;
    const t0 = performance.now();
    const reply = await conversation.ask(aiCfg(), text, aiContext());
    const secs = ((performance.now() - t0) / 1000).toFixed(1);
    $('ai-status').textContent = `Respuesta en ${secs} s: «${reply.say}» (${MOOD_LABELS[reply.expression] || reply.expression})`;
    log.info(`IA ${aiConfig.provider}/${aiCfg().model}: respuesta en ${secs} s (${reply.expression})`);

    await speakReply(reply);
    if (reply.action && !shotCancelled) {
      log.info(`Acción de la IA: ${reply.action}`);
      await runCommand(AI_ACTIONS[reply.action].command, true);
    }
    return reply;
  } catch (err) {
    behavior.setTalk(null, null, performance.now());
    behavior.sequence([['sad', 1600]], performance.now());
    eyes.say('Ups, no he podido pensar', 2500);
    log.error(`IA: ${err.message}`);
    $('ai-status').textContent = `Error: ${err.message}`;
    return null;
  } finally {
    behavior.setTalk(null, null, performance.now());
    talking = false;
    $('btn-talk').classList.remove('active');
    micBusy = false;
    syncWakeListening();
  }
}

function needAi() {
  eyes.say('Para charlar, configura la IA en ⚙', 3000);
  log.warn('Para hablar, configura un proveedor de IA en el panel');
}

// Con qué voz habla: la de Gemini si está elegida, con clave y sin fallos recientes
function geminiKey() {
  return (aiConfig.keys.gemini || '').trim();
}

function useGemini() {
  return aiConfig.voiceURI === GEMINI && !!geminiKey() && !geminiVoice.paused;
}

// Audio de Gemini para una frase: null si se ha cancelado, undefined si ha fallado
async function geminiAudio(text, mood) {
  const t0 = performance.now();
  try {
    const audio = await geminiVoice.prepare(text, { key: geminiKey(), voice: aiConfig.geminiVoice, mood });
    if (audio) log.info(`Voz de Gemini lista en ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    return audio;
  } catch (err) {
    log.error(`Voz de Gemini: ${err.message}. Durante un minuto uso la del móvil.`);
    return undefined;
  }
}

// La voz del móvil, también cuando la de Gemini no está disponible
function phoneVoice() {
  return aiConfig.voiceURI === GEMINI
    ? { voiceURI: '', pitch: 1, rate: 1, volume: settings.volume }
    : { voiceURI: aiConfig.voiceURI, pitch: aiConfig.pitch, rate: aiConfig.rate, volume: settings.volume };
}

// Frase corta de una reacción (el subtítulo ya lo ha puesto behavior.js)
async function sayReaction(text, expr) {
  if (aiConfig.voiceURI === CHIRPS) {
    chirps.stop();
    chirps.speak([text], { mood: expr, pitch: aiConfig.pitch, rate: aiConfig.rate });
    return;
  }
  if (useGemini()) {
    const audio = await geminiAudio(text, expr);
    if (audio === null || talking || behavior.talk) return; // ya está con otra cosa
    if (audio) {
      chirps.stop();
      behavior.lastSpeechAt = performance.now() + audio.duration * 1000; // que no se oiga a sí mismo
      await geminiVoice.play(audio, text);
      return;
    }
  }
  voice.speak(text, phoneVoice()).catch(() => {});
}

function stopSpeaking() {
  voice.stop();
  chirps.stop();
  geminiVoice.stop();
}

// Dice la respuesta de la IA con su expresión y su gesto
async function speakReply(reply) {
  let audio;
  try {
    if (useGemini()) {
      behavior.setTalk('thinking', null, performance.now()); // mientras llega el audio
      audio = await geminiAudio(reply.say, reply.expression);
      if (audio === null) return; // cancelado con el micrófono
    }
    behavior.setTalk('speaking', reply.expression, performance.now());
    if (reply.gesture) {
      behavior.gesture(reply.gesture, performance.now());
      log.info(`Gesto de la IA: ${reply.gesture}`);
    }
    const onSentence = (sentence) => eyes.say(sentence, 20000);
    if (audio) {
      await geminiVoice.play(audio, reply.say, { onSentence });
    } else if (aiConfig.voiceURI === CHIRPS) {
      // Silbidos robóticos con la emoción de la respuesta; el texto va en subtítulos
      await chirps.speak(splitSentences(reply.say), { pitch: aiConfig.pitch, rate: aiConfig.rate, onSentence, mood: reply.expression });
    } else {
      await voice.speak(reply.say, { ...phoneVoice(), onSentence });
    }
  } finally {
    if (eyes.caption) eyes.caption.until = performance.now() + 400; // el subtítulo se desvanece
    if (!talking) behavior.setTalk(null, null, performance.now());
  }
}

// ---------------------------------------------------------------------------
// Órdenes: lo que hace él mismo (commands.js). announced: la IA ya ha dicho
// algo antes, así que no hace falta otra frase.

async function runCommand(command, announced = false) {
  const answer = (say, expression) => (announced ? null : speakReply({ say, expression }));
  if (command.type === 'photo') {
    await shootPhoto();
  } else if (command.type === 'showPhoto') {
    const photo = await album.last().catch((err) => log.error(`No se pudo abrir el álbum: ${err.message}`));
    if (photo) openPhoto(photo, { text: 'La última foto', autoClose: true });
    else await speakReply({ say: 'Aún no tengo fotos. ¡Pídeme una!', expression: 'curious' });
  } else if (command.type === 'mirror') {
    if (command.on && !tracker.detector) {
      await speakReply({ say: 'Ahora mismo no te veo.', expression: 'sad' });
      return;
    }
    if (command.on !== settings.mirror) setMirror(command.on);
    if (!command.on) await answer('Vale, ya no te imito.', 'happy');
  } else if (command.type === 'volume') {
    const to = command.to ?? settings.volume + command.by;
    settings.volume = Math.round(Math.min(1, Math.max(0, to)) * 100) / 100;
    saveSettings(settings);
    chirps.setVolume(settings.volume);
    syncControls();
    log.info(`Volumen: ${Math.round(settings.volume * 100)} %`);
    await answer(settings.volume ? `Volumen al ${Math.round(settings.volume * 100)} por ciento.` : 'Me quedo calladito.', 'happy');
  }
}

// ---------------------------------------------------------------------------
// Fotos: cuenta atrás viéndote en pantalla, flash, y al álbum

const album = new Album();
const PHOTO_CLOSE_MS = 12000; // la foto recién hecha se quita sola si nadie la toca
let shotCancelled = false;
let photoTimer = null;
let photoUrl = null;
let albumUrls = [];

async function shootPhoto() {
  if (shooting) return;
  if (!tracker.stream || !$('cam').videoWidth) {
    log.warn('No puedo hacer la foto: la cámara no está en marcha');
    await speakReply({ say: 'No puedo usar la cámara.', expression: 'sad' });
    return;
  }
  shooting = true;
  shotCancelled = false;
  let photo = null;
  if (isAskOpen()) closeAsk();
  closePhoto();
  setPanel(false);
  behavior.setTalk('posing', 'excited', performance.now()); // sin otras reacciones mientras tanto
  eyes.caption = null;
  eyes.lift = 0.17; // sitio para la imagen de la cámara
  $('cam').classList.add('finder');
  $('countdown').classList.remove('hidden');
  try {
    for (const n of [3, 2, 1]) {
      $('countdown').textContent = n;
      chirps.effect('count');
      await sleep(900);
      if (shotCancelled) {
        log.info('Foto cancelada');
        return;
      }
    }
    // La pantalla en blanco da algo de luz; la cámara tarda un poco en notarla
    $('flash').classList.remove('hidden', 'fade');
    await sleep(250);
    chirps.effect('shutter');
    photo = await takePicture($('cam'));
    log.info(`Foto hecha: ${photo.width}×${photo.height} (${photo.source}), ${Math.round(photo.blob.size / 1024)} KB`);
  } catch (err) {
    log.error(`No se pudo hacer la foto: ${err.message}`);
  } finally {
    $('cam').classList.remove('finder');
    $('countdown').classList.add('hidden');
    $('flash').classList.add('fade');
    setTimeout(() => $('flash').classList.add('hidden'), 450);
    eyes.lift = 0;
    behavior.setTalk(null, null, performance.now());
    shooting = false;
  }
  if (!photo) {
    await speakReply({ say: 'Ups, no me ha salido.', expression: 'sad' });
    return;
  }

  let text = photoPhrase();
  try {
    photo = await album.add(photo);
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  } catch (err) {
    // Se puede guardar o compartir desde la propia foto
    text = 'No me cabe en el álbum. ¡Guárdala tú!';
    log.error(`La foto no se ha podido guardar en el álbum: ${err.message}`);
  }
  openPhoto(photo, { text, autoClose: photo.id != null });
  await speakReply({ say: text, expression: 'happy' });
}

function photoPhrase() {
  const { person } = behavior.identity;
  const phrases = ['¡Qué bien ha salido!', '¡Me encanta!', '¡Esta, para el recuerdo!'];
  if (person) phrases.push(`¡Qué bien sales, ${person.name}!`);
  return phrases[Math.floor(Math.random() * phrases.length)];
}

function openPhoto(photo, { text = '', autoClose = false } = {}) {
  closePhoto();
  shownPhoto = photo;
  photoUrl = URL.createObjectURL(photo.blob);
  $('photo-img').src = photoUrl;
  $('photo-text').textContent = text;
  $('photo-date').textContent = new Date(photo.at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' });
  $('photo-share').classList.toggle('hidden', !canShare(photo));
  $('photo-delete').classList.toggle('hidden', photo.id == null);
  $('photo').classList.remove('hidden');
  if (autoClose) photoTimer = setTimeout(closePhoto, PHOTO_CLOSE_MS);
}

function closePhoto() {
  clearTimeout(photoTimer);
  disarmDelete();
  if (!shownPhoto) return;
  shownPhoto = null;
  $('photo').classList.add('hidden');
  $('photo-img').removeAttribute('src');
  URL.revokeObjectURL(photoUrl);
}

const photoFile = (photo) => new File([photo.blob], photoName(photo.at), { type: 'image/jpeg' });

function canShare(photo) {
  return !!navigator.canShare && navigator.canShare({ files: [photoFile(photo)] });
}

// Al tocarla ya no se quita sola; tocar fuera de la foto la cierra
$('photo').addEventListener('click', (event) => {
  clearTimeout(photoTimer);
  if (event.target === $('photo')) closePhoto();
});
$('photo-close').addEventListener('click', closePhoto);

$('photo-share').addEventListener('click', async () => {
  try {
    await navigator.share({ files: [photoFile(shownPhoto)] });
  } catch (err) {
    if (err.name !== 'AbortError') log.error(`No se pudo compartir la foto: ${err.message}`);
  }
});

$('photo-save').addEventListener('click', () => {
  const url = URL.createObjectURL(shownPhoto.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = photoName(shownPhoto.at);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  log.info(`Foto guardada en Descargas: ${a.download}`);
});

let deleteArmed = null;
function disarmDelete() {
  clearTimeout(deleteArmed);
  deleteArmed = null;
  $('photo-delete').textContent = 'Borrar';
  $('photo-delete').classList.remove('confirm');
}

$('photo-delete').addEventListener('click', async () => {
  if (!deleteArmed) {
    $('photo-delete').textContent = '¿Seguro?';
    $('photo-delete').classList.add('confirm');
    deleteArmed = setTimeout(disarmDelete, 3000);
    return;
  }
  const { id } = shownPhoto;
  closePhoto();
  try {
    await album.remove(id);
    log.info('Foto borrada');
  } catch (err) {
    log.error(`No se pudo borrar la foto: ${err.message}`);
  }
  renderAlbum();
});

$('photo-take').addEventListener('click', () => {
  chirps.unlock();
  if (!talking) shootPhoto();
});

async function renderAlbum() {
  let photos = [];
  try {
    photos = await album.list();
  } catch (err) {
    log.error(`No se pudo abrir el álbum: ${err.message}`);
  }
  albumUrls.forEach((url) => URL.revokeObjectURL(url));
  albumUrls = [];
  $('album').replaceChildren(...photos.map((photo) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    const img = document.createElement('img');
    img.src = URL.createObjectURL(photo.thumb);
    img.alt = `Foto del ${new Date(photo.at).toLocaleString('es-ES')}`;
    albumUrls.push(img.src);
    btn.append(img);
    btn.addEventListener('click', () => openPhoto(photo));
    return btn;
  }));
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
    if (aiConfig.provider === 'gemini') $('gemini-key').value = aiConfig.keys.gemini;
    geminiVoice.pausedUntil = 0;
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
    syncVoiceFields();
    loadSpainVoices();
  });
  $('gemini-voice').addEventListener('change', () => {
    aiConfig.geminiVoice = $('gemini-voice').value;
    save();
  });
  $('gemini-key').addEventListener('input', () => {
    aiConfig.keys.gemini = $('gemini-key').value.trim();
    if (aiConfig.provider === 'gemini') $('ai-key').value = aiConfig.keys.gemini;
    geminiVoice.pausedUntil = 0; // con otra clave, vuelve a intentarlo
    save();
  });
  $('gemini-key').addEventListener('change', loadSpainVoices);
  $('voice-test').addEventListener('click', testVoice);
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
  loadSpainVoices();
}

// Pide a Google sus voces con acento de España, una sola vez. Si la voz elegida
// no es de España, la cambia por una que lo sea.
let loadingVoices = false;
async function loadSpainVoices() {
  if (aiConfig.voiceURI !== GEMINI || !geminiKey() || aiConfig.spainVoices.length || loadingVoices) return;
  loadingVoices = true;
  $('voice-status').textContent = 'Buscando voces de España…';
  let note = '';
  try {
    const voices = await listSpainVoices(geminiKey());
    if (voices.length) {
      aiConfig.spainVoices = voices;
      aiConfig.geminiVoice = pickRobotVoice(voices).id;
      saveAiConfig(aiConfig);
      note = `${voices.length} voces de España para elegir.`;
      log.info(`Voces de Gemini de España: ${voices.length}. Elegida: ${aiConfig.geminiVoice}`);
    } else {
      note = 'Google no ofrece voces de España con esta clave.';
      log.warn(note);
    }
  } catch (err) {
    note = 'No se han podido buscar las voces de España: el motivo está en el Registro.';
    log.error(`Voces de España: ${err.message}`);
  } finally {
    loadingVoices = false;
  }
  syncVoiceFields();
  $('voice-status').textContent = note;
}

function fillGeminiVoices() {
  const group = (label, voices) => {
    const el = document.createElement('optgroup');
    el.label = label;
    for (const [id, text] of voices) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = text;
      el.appendChild(option);
    }
    return el;
  };
  const spain = aiConfig.spainVoices.map((v) => [v.id, v.label]);
  const general = Object.entries(GEMINI_VOICES).map(([id, about]) => [id, `${id} (${about})`]);
  $('gemini-voice').replaceChildren(...(spain.length ? [group('De España', spain)] : []), group('Generales, sin acento de España', general));
  $('gemini-voice').value = aiConfig.geminiVoice;
}

async function testVoice() {
  chirps.unlock();
  if (talking || shooting || commenting || behavior.talk) return;
  const status = $('voice-status');
  geminiVoice.pausedUntil = 0;
  if (aiConfig.voiceURI === GEMINI && !geminiKey()) {
    status.textContent = 'Falta la clave de Google AI Studio.';
    return;
  }
  status.textContent = 'Probando…';
  await speakReply({ say: '¡Hola! Soy MyLooi. ¿Qué te parece mi voz?', expression: 'happy' });
  status.textContent = geminiVoice.paused ? 'La voz de Gemini ha fallado: el motivo está en el Registro.' : '';
}

function syncVoiceFields() {
  const gemini = aiConfig.voiceURI === GEMINI;
  $('gemini-fields').classList.toggle('hidden', !gemini);
  $('tone-fields').classList.toggle('hidden', gemini); // Gemini pone el tono según la emoción
  fillGeminiVoices();
  $('gemini-key').value = aiConfig.keys.gemini || '';
  $('voice-status').textContent = '';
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
  const add = (value, text) => {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    sel.appendChild(option);
  };
  add(CHIRPS, 'Silbidos robóticos (sin palabras)');
  add(GEMINI, 'Voz natural de Gemini (internet y clave)');
  add('', 'Voz sintética automática (español)');
  for (const v of voice.voices()) {
    const option = document.createElement('option');
    option.value = v.voiceURI;
    option.textContent = `${v.name} (${v.lang})`;
    sel.appendChild(option);
  }
  sel.value = aiConfig.voiceURI;
  if (sel.value !== aiConfig.voiceURI) sel.value = CHIRPS; // voz que ya no existe en el móvil
  syncVoiceFields();
}

// ---------------------------------------------------------------------------
// Registro (sección del panel)

function renderLog() {
  const ol = $('log-list');
  ol.textContent = '';
  if (!log.entries.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'Sin mensajes';
    ol.appendChild(li);
    return;
  }
  for (let i = log.entries.length - 1; i >= 0; i--) {
    const entry = log.entries[i];
    const li = document.createElement('li');
    li.className = entry.level;
    const time = document.createElement('time');
    time.textContent = formatTime(entry.time);
    li.append(time, entry.text);
    ol.appendChild(li);
  }
}

// Un error nuevo con el panel cerrado: punto rojo en ⚙ y rayita roja en el borde
function setLogAlert(on) {
  $('btn-panel').classList.toggle('alert', on);
  $('edge-hint').classList.toggle('alert', on);
}

log.onChange((entry) => {
  if (entry && entry.level === 'error' && !panelOpen) setLogAlert(true);
  if (panelOpen) renderLog();
});

$('log-copy').addEventListener('click', async () => {
  const btn = $('log-copy');
  try {
    await navigator.clipboard.writeText(log.toText());
    btn.textContent = 'Copiado';
  } catch (err) {
    // Sin portapapeles: selecciona el texto para copiarlo a mano
    const range = document.createRange();
    range.selectNodeContents($('log-list'));
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    btn.textContent = 'Seleccionado';
  }
  setTimeout(() => {
    btn.textContent = 'Copiar';
  }, 2000);
});

$('log-clear').addEventListener('click', () => {
  log.clear();
  setLogAlert(false);
  renderLog();
});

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
    renderAlbum();
    checkVersion();
    renderLog();
    setLogAlert(false);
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
  { key: 'faceTolerance', type: 'number' },
  { key: 'volume', type: 'number' },
  { key: 'sfx', type: 'bool' },
  { key: 'see', type: 'bool' },
  { key: 'objects', type: 'bool' },
  { key: 'aiComments', type: 'bool' },
  { key: 'mirror', type: 'bool' },
  { key: 'wake', type: 'bool' },
  { key: 'wakeSensitivity', type: 'number' },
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
  log.info('Ajustes restaurados');
});

for (const name of EXPRESSION_NAMES) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = MOOD_LABELS[name] || name;
  btn.addEventListener('click', () => {
    behavior.force(name, performance.now());
    chirps.unlock();
    chirps.stop();
    chirps.speak(['Así es como sueno cuando me siento así.'], {
      mood: name,
      pitch: aiConfig.pitch,
      rate: aiConfig.rate,
    });
  });
  $('expr-buttons').appendChild(btn);
}

const GESTURE_LABELS = {
  kiss: 'Beso',
  sniff: 'Oler',
  ear: 'Oreja',
  thought: 'Pensar',
  question: '¿?',
  exclaim: '¡!',
  sweat: 'Sudor',
  tear: 'Lágrima',
  anger: 'Enfado',
  notes: 'Música',
  hearts: 'Corazones',
  stars: 'Estrellas',
};

for (const [name, label] of Object.entries(GESTURE_LABELS)) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  btn.addEventListener('click', () => {
    chirps.unlock();
    behavior.gesture(name, performance.now());
  });
  $('gesture-buttons').appendChild(btn);
}

function applySettings() {
  eyes.setColor(settings.color);
  eyes.setGlow(settings.glow);
  eyes.depth = settings.depth3d;
  eyes.glint = settings.glint;
  chirps.setVolume(settings.volume);
  tracker.setRate(settings.detectHz);
  document.documentElement.style.setProperty('--accent', settings.color);
  if (behavior.mirrorOn !== settings.mirror) {
    behavior.mirrorOn = settings.mirror;
    if (!settings.mirror) behavior.mirror = null;
  }
  $('btn-mirror').classList.toggle('on', settings.mirror);
  if (!settings.see) {
    moodReader.reset();
    actionReader.reset();
    behavior.userMood = 'neutral';
    behavior.currentAction = null;
  }
  if (!settings.objects) watcher.reset();
  tunePerception();
  applyWake();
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
  const now = performance.now();
  const faceFresh = perception.face && now - perception.face.at < 1500;
  $('st-user-mood').textContent = !settings.see && !settings.mirror ? 'desactivado'
    : faceFresh ? `${USER_MOODS[moodReader.mood]}${moodReader.mood !== 'neutral' ? ` (${Math.round(Math.min(1, moodReader.strength() / 2) * 100)}%)` : ''}` : '—';
  $('st-action').textContent = actionReader.describe(now) || '—';
  const hands = now - perception.handsAt < 1500 ? perception.hands : [];
  $('st-hands').textContent = hands.length
    ? hands.map((h) => h.gesture || 'mano').join(', ')
    : perception.rates.hands ? 'ninguna' : '—';
  const objs = now - perception.objectsAt < 3000 ? perception.objects.filter((o) => o.score >= 0.4) : [];
  $('st-objects').textContent = objs.length
    ? objs.map((o) => `${objectInfo(o.name).es} ${Math.round(o.score * 100)}%`).join(', ')
    : perception.rates.objects ? 'ninguno' : '—';
  const names = { face: 'cara', hands: 'manos', objects: 'objetos' };
  $('st-perception').textContent = Object.keys(names)
    .filter((k) => perception.status[k] !== 'off')
    .map((k) => {
      const st = perception.status[k];
      if (st !== 'ready') return `${names[k]}: ${st === 'loading' ? 'cargando…' : 'error'}`;
      return perception.rates[k] ? `${names[k]} ${Math.round(perception.ms[k])} ms` : `${names[k]}: en pausa`;
    })
    .join(' · ') || 'apagados';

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
  const now = performance.now();
  const W = canvas.width;
  const H = canvas.height;
  // Objetos (el que está mirando, más grueso), manos y boca
  if (now - perception.objectsAt < 3000) {
    for (const o of perception.objects) {
      if (o.score < 0.4) continue;
      const focused = watcher.focus && watcher.focus.name === o.name;
      ctx.strokeStyle = focused ? '#ffd166' : 'rgba(255, 209, 102, 0.6)';
      ctx.lineWidth = focused ? 3 : 1.5;
      ctx.strokeRect(o.x * W, o.y * H, o.w * W, o.h * H);
    }
  }
  if (now - perception.handsAt < 1500) {
    ctx.fillStyle = '#ff7eb6';
    for (const h of perception.hands) for (const p of h.points) ctx.fillRect(p.x * W - 1.5, p.y * H - 1.5, 3, 3);
  }
  if (perception.face && now - perception.face.at < 1500) {
    ctx.fillStyle = '#7CFFB2';
    const m = perception.face.mouth;
    ctx.beginPath();
    ctx.arc(m.x * W, m.y * H, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  // Nombres de los objetos (fuera del espejo, para que se lean bien)
  if (now - perception.objectsAt < 3000) {
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = '#ffd166';
    for (const o of perception.objects) {
      if (o.score < 0.4) continue;
      ctx.fillText(objectInfo(o.name).es, W - (o.x + o.w) * W + 3, o.y * H + 12);
    }
  }
}

// ---------------------------------------------------------------------------

applySettings();
syncControls();
renderPeople();
initAiPanel();
log.info(`MyLooi ${VERSION} arrancado · ${navigator.userAgent}`);

// --- Versión y actualización ------------------------------------------------

let newVersion = null; // publicada y distinta de la que está en marcha

function showVersion(note = '') {
  $('version').textContent = [`Tienes la ${VERSION}`, newVersion ? `Hay una nueva: ${newVersion}` : note].filter(Boolean).join('. ');
  $('version-check').textContent = newVersion ? 'Actualizar ahora' : 'Buscar actualización';
  $('start-version').textContent = VERSION;
}

async function checkVersion() {
  const published = await publishedVersion();
  newVersion = published && published !== VERSION ? published : null;
  showVersion(published ? 'Es la última' : 'No se ha podido comprobar si hay otra');
  // Antes de tocar la pantalla se actualiza sola; en marcha, solo avisa
  if (newVersion && !started && firstTry(newVersion)) {
    $('start-version').textContent = 'Actualizando…';
    await updateApp();
  }
}

$('version-check').addEventListener('click', () => {
  if (newVersion) {
    $('version').textContent = 'Actualizando…';
    updateApp();
  } else {
    $('version').textContent = 'Buscando…';
    checkVersion();
  }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkVersion();
});
showVersion();
checkVersion();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Para depurar desde la consola de Chrome (chrome://inspect)
window.mylooi = {
  eyes, behavior, tracker, recognizer, people, settings, aiConfig, voice, chirps, conversation, talk, log,
  perception, moodReader, actionReader, watcher, mirrorMapper, setMirror, album, shootPhoto, geminiVoice,
  wakeDetector, wakeListener, wakeStore,
};
