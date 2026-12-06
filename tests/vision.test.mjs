// Pruebas de lo que ve el robot: tu ánimo (mood.js), lo que haces (actions.js),
// los objetos (objects.js), el modo espejo (mirror.js) y cómo reacciona.
// Ejecutar con:  node --test tests/*.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { MoodReader } from '../web/js/mood.js';
import { ActionReader } from '../web/js/actions.js';
import { ObjectWatcher, reactionFor, withArticle, isInteresting } from '../web/js/objects.js';
import { MirrorMapper } from '../web/js/mirror.js';
import { summarizeFace, summarizeObjects } from '../web/js/perception.js';
import { Behavior } from '../web/js/behavior.js';
import { buildSystemPrompt } from '../web/js/conversation.js';

// Cara de prueba (coordenadas normalizadas de la imagen)
function face(bs = {}, at = 0, extra = {}) {
  return {
    at,
    bs,
    mouth: { x: 0.5, y: 0.6 },
    nose: { x: 0.5, y: 0.5 },
    cheekR: { x: 0.4, y: 0.5 },
    cheekL: { x: 0.6, y: 0.5 },
    width: 0.2,
    height: 0.3,
    center: { x: 0.5, y: 0.5 },
    yaw: 0,
    pitch: 0.4,
    ...extra,
  };
}

// Llama a update cada 250 ms (4 veces por segundo, como en el móvil)
function feed(reader, from, ms, bs) {
  let changed = null;
  for (let t = from; t <= from + ms; t += 250) changed = reader.update(bs, t) || changed;
  return changed;
}

test('ánimo: una sonrisa mantenida es "contento"; una fugaz no', () => {
  const m = new MoodReader();
  feed(m, 0, 2000, {});
  assert.equal(m.mood, 'neutral');
  assert.equal(feed(m, 2250, 250, { mouthSmileLeft: 0.9, mouthSmileRight: 0.9 }), null, 'sonrisa de un instante');
  feed(m, 2500, 2000, {});
  assert.equal(m.mood, 'neutral');
  assert.equal(feed(m, 5000, 1500, { mouthSmileLeft: 0.8, mouthSmileRight: 0.85 }), 'happy');
  assert.equal(feed(m, 6750, 2500, {}), 'neutral', 'vuelve a tranquilo');
});

test('ánimo: aprende la cara normal (cejas algo bajas en reposo no es enfado)', () => {
  const m = new MoodReader();
  const rest = { browDownLeft: 0.35, browDownRight: 0.35 };
  feed(m, 0, 10000, rest);
  assert.equal(m.mood, 'neutral');
  assert.equal(feed(m, 10250, 1500, { browDownLeft: 0.9, browDownRight: 0.9, mouthPressLeft: 0.4, mouthPressRight: 0.4 }), 'angry');
});

test('ánimo: boca abierta sola no es sorpresa; con los ojos muy abiertos, sí. Y la pena', () => {
  const m = new MoodReader();
  feed(m, 0, 1000, {});
  feed(m, 1250, 1500, { jawOpen: 0.6 });
  assert.equal(m.mood, 'neutral');
  assert.equal(feed(m, 3000, 1500, { jawOpen: 0.6, eyeWideLeft: 0.5, eyeWideRight: 0.5, browOuterUpLeft: 0.5, browOuterUpRight: 0.5 }), 'surprised');
  const s = new MoodReader();
  feed(s, 0, 1000, {});
  assert.equal(feed(s, 1250, 1500, { mouthFrownLeft: 0.4, mouthFrownRight: 0.4, browInnerUp: 0.5 }), 'sad');
});

// Objeto de prueba
const obj = (name, x, y, w = 0.1, h = 0.1, score = 0.8, at = 0) => ({ name, x, y, w, h, score, at });

function runActions(reader, from, ms, getInput) {
  const events = [];
  for (let t = from; t <= from + ms; t += 250) events.push(...reader.update(getInput(t), t).map((e) => ({ ...e, t })));
  return events;
}

test('comer: una manzana en la boca y masticar', () => {
  const a = new ActionReader();
  const apple = obj('apple', 0.45, 0.55);
  const ev = runActions(a, 0, 3000, (t) => ({
    face: face({ jawOpen: Math.floor(t / 250) % 2 ? 0.35 : 0.02 }, t),
    objects: [{ ...apple, at: t }],
  }));
  const eat = ev.find((e) => e.type === 'eating');
  assert.ok(eat, JSON.stringify(ev));
  assert.equal(eat.detail, 'una manzana');
  assert.match(a.describe(3000), /comiendo \(una manzana\)/);
});

test('comer sin ver la comida: la mano en la boca y masticar', () => {
  const a = new ActionReader();
  const hand = (t) => ({ at: t, points: Array.from({ length: 21 }, () => ({ x: 0.52, y: 0.62 })), gesture: null, score: 0 });
  const ev = runActions(a, 0, 3000, (t) => ({ face: face({ jawOpen: Math.floor(t / 250) % 2 ? 0.35 : 0.02 }, t), hands: [hand(t)] }));
  const eat = ev.find((e) => e.type === 'eating');
  assert.ok(eat);
  assert.equal(eat.detail, null);
});

test('beber, móvil, teléfono en la oreja y leer', () => {
  const a = new ActionReader();
  let ev = runActions(a, 0, 500, (t) => ({ face: face({}, t), objects: [obj('cup', 0.46, 0.55, 0.1, 0.12, 0.8, t)] }));
  assert.deepEqual(ev.map((e) => e.type), ['drinking']);
  assert.equal(ev[0].detail, 'una taza');

  const b = new ActionReader();
  ev = runActions(b, 0, 500, (t) => ({ face: face({}, t), objects: [obj('cell phone', 0.36, 0.42, 0.08, 0.15, 0.7, t)] }));
  assert.deepEqual(ev.map((e) => e.type), ['calling'], 'junto a la mejilla');
  const c = new ActionReader();
  ev = runActions(c, 0, 500, (t) => ({ face: face({}, t), objects: [obj('cell phone', 0.6, 0.8, 0.1, 0.15, 0.7, t)] }));
  assert.deepEqual(ev.map((e) => e.type), ['phone']);
  const d = new ActionReader();
  ev = runActions(d, 0, 500, (t) => ({ face: face({}, t), objects: [obj('book', 0.3, 0.7, 0.3, 0.2, 0.7, t)] }));
  assert.deepEqual(ev.map((e) => e.type), ['reading']);
});

test('bostezo: boca muy abierta y quieta; masticar no cuenta', () => {
  const a = new ActionReader();
  let ev = runActions(a, 0, 2000, (t) => ({ face: face({ jawOpen: 0.75 }, t) }));
  assert.deepEqual(ev.map((e) => e.type), ['yawn']);
  const b = new ActionReader();
  ev = runActions(b, 0, 2000, (t) => ({ face: face({ jawOpen: Math.floor(t / 250) % 2 ? 0.8 : 0.02 }, t) }));
  assert.ok(!ev.some((e) => e.type === 'yawn'));
});

test('gestos de la mano: dos lecturas seguidas; la misma lectura no cuenta dos veces', () => {
  const pts = (y) => Array.from({ length: 21 }, () => ({ x: 0.7, y }));
  const a = new ActionReader();
  const thumb = { at: 100, points: pts(0.5), gesture: 'Thumb_Up', score: 0.9 };
  assert.deepEqual(a.update({ face: face({}, 100), hands: [thumb] }, 100), []);
  assert.deepEqual(a.update({ face: face({}, 350), hands: [thumb] }, 350), [], 'misma lectura de las manos');
  assert.deepEqual(a.update({ face: face({}, 600), hands: [{ ...thumb, at: 600 }] }, 600).map((e) => e.type), ['thumbsUp']);

  const b = new ActionReader();
  const low = (t) => ({ at: t, points: pts(0.95), gesture: 'Open_Palm', score: 0.9 });
  assert.equal(runActions(b, 0, 1000, (t) => ({ face: face({}, t), hands: [low(t)] })).length, 0, 'mano abierta bajada: no saluda');
  const c = new ActionReader();
  const up = (t) => ({ at: t, points: pts(0.3), gesture: 'Open_Palm', score: 0.9 });
  assert.deepEqual(runActions(c, 0, 1000, (t) => ({ face: face({}, t), hands: [up(t)] })).map((e) => e.type), ['wave']);
});

test('beso y guiño', () => {
  const a = new ActionReader();
  assert.deepEqual(runActions(a, 0, 500, (t) => ({ face: face({ mouthPucker: 0.8 }, t) })).map((e) => e.type), ['kiss']);
  const b = new ActionReader();
  const ev = runActions(b, 0, 250, (t) => ({ face: face({ eyeBlinkLeft: 0.85, eyeBlinkRight: 0.05 }, t) }));
  assert.deepEqual(ev.map((e) => [e.type, e.detail]), [['wink', 'left']]);
  const c = new ActionReader();
  assert.equal(runActions(c, 0, 500, (t) => ({ face: face({ eyeBlinkLeft: 0.85, eyeBlinkRight: 0.8 }, t) })).length, 0, 'parpadeo normal');
});

test('objetos: nombres en español y frases', () => {
  assert.equal(withArticle('apple'), 'una manzana');
  assert.equal(withArticle('scissors', 'el'), 'las tijeras');
  assert.equal(withArticle('cell phone', 'ese'), 'ese móvil');
  assert.ok(!isInteresting('person') && !isInteresting('chair') && isInteresting('banana'));
  const r = reactionFor('banana', () => 0);
  assert.equal(r.say, '¡Mmm, un plátano! ¿Me das?');
  assert.equal(r.gesture, 'sniff');
  assert.equal(reactionFor('knife', () => 0).expression, 'scared');
  assert.equal(reactionFor('dog', () => 0).say, '¡Un perro! ¡Guau!');
  assert.match(reactionFor('vase', () => 0.99).say, /^¿Eso es un jarrón\?/);
});

test('vigilante: el decorado del arranque no se comenta; lo nuevo sí, y lo sigue mientras se mueve', () => {
  const w = new ObjectWatcher();
  const t0 = 1000;
  // Al arrancar hay una botella en la mesa (decorado) y una persona
  for (let t = t0; t < t0 + 3000; t += 1000) assert.equal(w.update([obj('bottle', 0.1, 0.7), obj('person', 0.3, 0.1, 0.4, 0.9)], t), null);
  // Aparece un plátano: primera vez no (hace falta confirmar), segunda sí
  assert.equal(w.update([obj('banana', 0.5, 0.5)], t0 + 5000), null);
  const fresh = w.update([obj('banana', 0.5, 0.5)], t0 + 6000);
  assert.equal(fresh && fresh.name, 'banana');
  assert.deepEqual(w.focusPoint(t0 + 6000), { x: 0.55, y: 0.55 });
  // Lo mueves: la mirada lo sigue
  w.update([obj('banana', 0.2, 0.3)], t0 + 6250);
  const p = w.focusPoint(t0 + 6250);
  assert.ok(Math.abs(p.x - 0.25) < 1e-9 && Math.abs(p.y - 0.35) < 1e-9);
  // No lo repite mientras siga por aquí
  assert.equal(w.update([obj('banana', 0.2, 0.3)], t0 + 7000), null);
  // Si desaparece, deja de mirarlo
  w.update([], t0 + 9000);
  assert.equal(w.focusPoint(t0 + 9000), null);
  // Mucho después vuelve a ser nuevo
  w.update([obj('banana', 0.5, 0.5)], t0 + 60000);
  assert.equal(w.update([obj('banana', 0.5, 0.5)], t0 + 61000).name, 'banana');
  assert.deepEqual(w.describe([obj('banana', 0, 0), obj('person', 0, 0), obj('cup', 0, 0, 0.1, 0.1, 0.3)]), ['un plátano']);
});

test('espejo: cierras el ojo derecho → se cierra el ojo de la derecha de la pantalla', () => {
  const m = new MirrorMapper();
  const open = m.map(face({}), { mirrorX: true });
  assert.ok(open.l.open > 0.95 && open.r.open > 0.95);
  const wink = m.map(face({ eyeBlinkRight: 0.8, eyeBlinkLeft: 0.05 }), { mirrorX: true });
  assert.ok(wink.r.open < 0.2 && wink.l.open > 0.95, JSON.stringify(wink));
  // Si la cámara ya da la imagen en espejo, se cambia de lado
  const m2 = new MirrorMapper();
  const flipped = m2.map(face({ eyeBlinkRight: 0.8, eyeBlinkLeft: 0.05 }), { mirrorX: false });
  assert.ok(flipped.l.open < 0.2 && flipped.r.open > 0.95);
});

test('espejo: sonrisa, ceño, boca y giro de cabeza', () => {
  const m = new MirrorMapper();
  const smile = m.map(face({ mouthSmileLeft: 0.9, mouthSmileRight: 0.9 }));
  assert.ok(smile.l.bottom > 0.6 && smile.mouth.smile > 0.8);
  const angry = m.map(face({ browDownLeft: 0.8, browDownRight: 0.8 }));
  assert.ok(angry.l.tilt > 0.8 && angry.r.top > 0.3);
  const sad = m.map(face({ browInnerUp: 0.8, mouthFrownLeft: 0.5, mouthFrownRight: 0.5 }));
  assert.ok(sad.l.tilt < -0.5);
  assert.ok(m.map(face({ jawOpen: 0.7 })).mouth.open > 0.9);
  // La nariz se va a la derecha de la imagen (la persona gira a su izquierda):
  // en espejo, los ojos miran a la izquierda de la pantalla
  assert.ok(m.map(face({}, 0, { yaw: 0.4 }), { mirrorX: true }).gaze.x < -0.3);
});

test('resúmenes de MediaPipe', () => {
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  lm[234] = { x: 0.4, y: 0.5 };
  lm[454] = { x: 0.6, y: 0.5 };
  lm[1] = { x: 0.55, y: 0.5 };
  lm[10] = { x: 0.5, y: 0.3 };
  lm[152] = { x: 0.5, y: 0.7 };
  lm[168] = { x: 0.5, y: 0.45 };
  const f = summarizeFace({ faceLandmarks: [lm], faceBlendshapes: [{ categories: [{ categoryName: 'jawOpen', score: 0.3 }] }] }, 5);
  assert.equal(f.bs.jawOpen, 0.3);
  assert.ok(Math.abs(f.width - 0.2) < 1e-9);
  assert.ok(Math.abs(f.yaw - 0.5) < 1e-9);
  assert.equal(summarizeFace({ faceLandmarks: [] }, 0), null);
  const o = summarizeObjects({ detections: [{ categories: [{ categoryName: 'cup', score: 0.7 }], boundingBox: { originX: 64, originY: 48, width: 128, height: 96 } }] }, 640, 480, 9);
  assert.deepEqual(o, [{ at: 9, name: 'cup', score: 0.7, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }]);
});

// --- Reacciones del comportamiento ------------------------------------------

function fakeEyes() {
  return {
    gazeTarget: { x: 0, y: 0 },
    expr: 'neutral',
    said: [],
    props: new Map(),
    custom: null,
    mouth: null,
    blinkEnabled: true,
    gazeSpeed: 10,
    setExpression(name) { this.expr = name; },
    setGaze(x, y) { this.gazeTarget = { x, y }; },
    bounce() {},
    say(text) { this.said.push(text); },
    showProp(name, ms) { this.props.set(name, ms); },
    hideProp(name) { this.props.delete(name); },
    setCustom(p) { this.custom = p; },
    setMouth(m) { this.mouth = m; },
  };
}

function setup() {
  const eyes = fakeEyes();
  const b = new Behavior(eyes, { mirrorX: true, mirrorY: false, gain: 1.3, offsetX: 0, offsetY: 0 });
  b.nextQuirkAt = Infinity;
  const spoken = [];
  b.onSpeak = (text, expr) => spoken.push([text, expr]);
  const t0 = performance.now();
  b.onFace({ found: true, x: 0.5, y: 0.5, w: 0.25, h: 0.3, score: 0.9 }, t0);
  return { b, eyes, spoken, t0 };
}

const run = (b, from, ms) => {
  let t = from;
  for (; t <= from + ms; t += 33) {
    b.onFace({ found: true, x: 0.5, y: 0.5, w: 0.25, h: 0.3, score: 0.9 }, t);
    b.update(0.033, t);
  }
  return t;
};

test('si estás triste, pregunta y luego te anima', () => {
  const { b, eyes, spoken, t0 } = setup();
  b.onUserMood('sad', t0);
  run(b, t0, 3500);
  assert.deepEqual(spoken.map((s) => s[0]), ['¿Estás bien?', '¡Ánimo! Aquí estoy yo.']);
  assert.ok(eyes.props.has('hearts'));
  // Contagio: con la cara triste delante, él también
  b.onUserMood('sad', t0 + 6000);
  run(b, t0 + 6000, 300);
  assert.equal(eyes.expr, 'sad');
  assert.equal(spoken.length, 2, 'no se repite enseguida');
});

test('comer, saludar, pulgar arriba y bostezo tienen su reacción', () => {
  const { b, eyes, spoken, t0 } = setup();
  b.onUserAction({ type: 'eating', detail: 'una manzana' }, t0);
  run(b, t0, 2500);
  assert.ok(eyes.props.has('nose'), 'primero lo huele');
  assert.deepEqual(spoken.at(-1), ['¡Mmm, una manzana! ¿Me das?', 'happy']);

  b.onUserAction({ type: 'wave' }, t0 + 4000);
  assert.ok(eyes.said.includes('¡Hola!'));

  b.onUserAction({ type: 'thumbsUp' }, t0 + 8000);
  assert.ok(eyes.props.has('stars'));

  b.onUserAction({ type: 'yawn' }, t0 + 12000);
  run(b, t0 + 12000, 1400);
  assert.deepEqual(spoken.at(-1)[0], 'Uaaah… ¡Me lo has pegado!');
});

test('al teléfono se calla: subtítulo sin pitidos', () => {
  const { b, eyes, spoken, t0 } = setup();
  const sounds = [];
  b.onSound = (n) => sounds.push(n);
  b.onUserAction({ type: 'calling' }, performance.now());
  assert.ok(eyes.said.includes('Shhh…'));
  b.speak('Hola', 'happy', performance.now());
  assert.equal(spoken.length, 0, 'sin pitidos');
  b.sound('greet');
  assert.equal(sounds.length, 0);
  void t0;
});

test('mira y sigue un objeto; comenta con su expresión y su gesto', () => {
  const { b, eyes, spoken, t0 } = setup();
  b.lookAt({ x: 0.2, y: 0.5 }, t0, 1000);
  run(b, t0, 100);
  assert.ok(eyes.gazeTarget.x > 0.5, 'objeto a la izquierda de la imagen = a la derecha en espejo');
  b.react({ say: '¡Un perro! ¡Guau!', expression: 'love', gesture: 'hearts' }, t0 + 200);
  run(b, t0 + 200, 300);
  assert.equal(eyes.expr, 'love');
  assert.ok(eyes.props.has('hearts'));
  assert.deepEqual(spoken, [['¡Un perro! ¡Guau!', 'love']]);
});

test('modo espejo: copia y, si deja de recibir tu cara, vuelve a lo normal', () => {
  const { b, eyes, spoken, t0 } = setup();
  b.mirrorOn = true;
  const params = new MirrorMapper().map(face({ eyeBlinkRight: 0.9, mouthSmileLeft: 0.7, mouthSmileRight: 0.7 }), { mirrorX: true });
  b.setMirror(params, t0);
  b.update(0.033, t0 + 33);
  assert.ok(eyes.custom && eyes.custom.r.open < 0.2);
  assert.ok(eyes.mouth.smile > 0.5);
  assert.equal(eyes.blinkEnabled, false);
  assert.equal(b.mood, 'mirror');
  // En modo espejo no reacciona a tu ánimo
  b.onUserMood('sad', t0 + 50);
  assert.equal(spoken.length, 0);
  // Sin datos nuevos durante un rato: deja de copiar
  b.update(0.033, t0 + 1000);
  assert.ok(eyes.custom, 'un hueco corto no lo corta');
  b.update(0.033, t0 + 1700);
  assert.equal(eyes.custom, null);
  assert.equal(eyes.mouth, null);
});

test('la IA sabe lo que ve: tu ánimo, lo que haces y los objetos', () => {
  const p = buildSystemPrompt({ faceVisible: true, userMood: 'contento', userAction: 'comiendo (una manzana)', objects: ['una taza'] });
  assert.match(p, /Parece contento\. Ahora está comiendo \(una manzana\)\. Ves cerca: una taza\./);
  assert.doesNotMatch(buildSystemPrompt({ faceVisible: true }), /Lo que ves con tu cámara/);
});

test('percepción: si un modelo no carga, no lo reintenta cada segundo', async () => {
  const { Perception } = await import('../web/js/perception.js');
  const p = new Perception(null);
  p.failedAt.face = performance.now(); // acaba de fallar
  await p.load('face');
  assert.equal(p.status.face, 'off', 'no vuelve a intentarlo enseguida');
  assert.equal(p.loading.face, undefined);
});
