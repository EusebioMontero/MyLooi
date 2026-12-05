// Pruebas del "cerebro" (web/js/behavior.js) sin navegador.
// Ejecutar con:  node --test tests/*.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { Behavior } from '../web/js/behavior.js';

const ANA = { id: 'ana', name: 'Ana' };
const BETO = { id: 'beto', name: 'Beto' };
const DESC = new Array(128).fill(0);

function fakeEyes() {
  return {
    gazeTarget: { x: 0, y: 0 },
    expr: 'neutral',
    said: [],
    zzz: false,
    blinkEnabled: true,
    blinkDur: 190,
    gazeSpeed: 10,
    setExpression(name) { this.expr = name; },
    setGaze(x, y) { this.gazeTarget = { x, y }; },
    bounce() {},
    say(text) { this.said.push(text); },
  };
}

function setup() {
  const eyes = fakeEyes();
  const settings = { mirrorX: true, mirrorY: false, gain: 1.3, offsetX: 0, offsetY: 0 };
  const b = new Behavior(eyes, settings);
  b.recognition = true;
  b.nextQuirkAt = Infinity; // sin microgestos aleatorios en las pruebas
  return { b, eyes, t0: performance.now() };
}

const face = (x = 0.5, y = 0.5, w = 0.2) => ({ found: true, x, y, w, h: w * 1.2, score: 0.9 });

// Simula la cámara viendo una cara durante `ms` (6 detecciones por segundo)
function see(b, from, ms, f = face()) {
  let t = from;
  for (; t <= from + ms; t += 166) {
    b.onFace(f, t);
    b.update(0.166, t);
  }
  return t;
}

// Simula que no hay nadie durante `ms`
function nobody(b, from, ms) {
  let t = from;
  for (; t <= from + ms; t += 100) b.update(0.1, t);
  return t;
}

test('reconoce, se va y al volver lo reconoce otra vez', () => {
  const { b, eyes, t0 } = setup();
  let t = see(b, t0, 200);
  assert.equal(b.wantsRecognition(t), true);
  b.markAttempt(t);
  b.onDescriptor(DESC, { person: ANA, distance: 0.3 }, t);
  assert.equal(b.identity.status, 'known');
  assert.deepEqual(eyes.said, ['¡Hola, Ana!']);

  t = nobody(b, t, 1000);
  assert.equal(b.faceVisible, false);
  assert.equal(b.identity.status, 'none', 'al irse olvida quién era');

  t = see(b, t, 200);
  assert.equal(b.wantsRecognition(t), true, 'vuelve a intentar reconocer');
  b.markAttempt(t);
  b.onDescriptor(DESC, { person: ANA, distance: 0.3 }, t);
  assert.equal(b.identity.person.id, 'ana');
  assert.equal(eyes.said.length, 1, 'si vuelve enseguida no repite el saludo');

  t = nobody(b, t, 6000);
  t = see(b, t, 200);
  b.markAttempt(t);
  b.onDescriptor(DESC, { person: ANA, distance: 0.3 }, t);
  assert.equal(eyes.said.at(-1), '¡Hola, Ana!', 'tras un rato fuera la saluda otra vez');
});

test('si cambia la persona sin hueco, lo nota al recomprobar', () => {
  const { b, eyes, t0 } = setup();
  let t = see(b, t0, 200);
  b.markAttempt(t);
  b.onDescriptor(DESC, { person: ANA, distance: 0.3 }, t);

  t = see(b, t, 3200);
  assert.equal(b.wantsRecognition(t), true, 'recomprueba cada 3 s');
  b.markAttempt(t);
  b.onDescriptor(DESC, { person: BETO, distance: 0.35 }, t);
  assert.equal(b.identity.person.id, 'beto');
  assert.equal(eyes.said.at(-1), '¡Hola, Beto!');
});

test('si entra un desconocido sin hueco, acaba preguntando su nombre', () => {
  const { b, t0 } = setup();
  let asked = 0;
  b.onUnknown = () => asked++;
  let t = see(b, t0, 200);
  b.markAttempt(t);
  b.onDescriptor(DESC, { person: ANA, distance: 0.3 }, t);

  // Recomprobaciones sin parecido hasta que lo da por desconocido
  for (let i = 0; i < 6 && b.identity.status !== 'unknown'; i++) {
    t = see(b, t, 3200);
    if (!b.wantsRecognition(t)) continue;
    b.markAttempt(t);
    b.onDescriptor(DESC, { person: null, distance: 0.8 }, t);
  }
  assert.equal(b.identity.status, 'unknown');
  assert.equal(asked, 1);
  b.update(0.1, t + 600);
  assert.equal(b.mood, 'curious');
});

test('un fallo suelto al recomprobar no le hace olvidar', () => {
  const { b, t0 } = setup();
  let t = see(b, t0, 200);
  b.markAttempt(t);
  b.onDescriptor(DESC, { person: ANA, distance: 0.3 }, t);
  t = see(b, t, 3200);
  b.markAttempt(t);
  b.onDescriptor(DESC, { person: null, distance: 0.6 }, t);
  assert.equal(b.identity.status, 'known');
  b.onDescriptor(DESC, { person: ANA, distance: 0.4 }, t + 3200);
  assert.equal(b.identity.misses, 0);
});

test('si la cara salta de sitio de golpe, es otra persona', () => {
  const { b, t0 } = setup();
  let t = see(b, t0, 200, face(0.2));
  b.markAttempt(t);
  b.onDescriptor(DESC, { person: ANA, distance: 0.3 }, t);
  b.onFace(face(0.75), t + 166);
  assert.equal(b.identity.status, 'none');
});

test('se despide si te vas después de un rato, pero no por girar la cabeza', () => {
  const { b, eyes, t0 } = setup();
  let t = see(b, t0, 200);
  b.markAttempt(t);
  b.onDescriptor(DESC, { person: ANA, distance: 0.3 }, t);
  t = see(b, t, 9000);

  t = nobody(b, t, 1500); // girar la cabeza
  t = see(b, t, 200);
  assert.ok(!eyes.said.some((s) => s.startsWith('¡Adiós')));

  b.markAttempt(t);
  b.onDescriptor(DESC, { person: ANA, distance: 0.3 }, t);
  b.identity.knownSince = t - 9000;
  t = nobody(b, t, 3500);
  assert.equal(eyes.said.at(-1), '¡Adiós, Ana!');
  assert.equal(b.mood, 'sad');
});

test('toques: tres rápidos = enamorado, muchos = enfadado', () => {
  const { b, t0 } = setup();
  b.onTouch(t0);
  b.onTouch(t0 + 300);
  b.onTouch(t0 + 600);
  b.update(0.1, t0 + 700);
  assert.equal(b.mood, 'love');

  for (let i = 0; i < 6; i++) b.onTouch(t0 + 900 + i * 200);
  b.update(0.1, t0 + 2200);
  assert.equal(b.mood, 'angry');
});

test('caricia = a gusto; zarandeo = asustado y luego mareado', () => {
  const { b, t0 } = setup();
  b.onPet(true, t0);
  b.update(0.1, t0 + 100);
  assert.equal(b.mood, 'content');
  b.onPet(false, t0 + 200);

  let t = t0 + 5000;
  for (let i = 0; i < 10; i++) b.onShake(t + i * 100);
  b.update(0.1, t + 900);
  assert.equal(b.mood, 'scared');
  b.update(0.1, t + 1600);
  assert.equal(b.mood, 'dizzy');
});

test('al perderte, busca primero hacia donde te fuiste y luego al otro lado', () => {
  const { b, eyes, t0 } = setup();
  // Cara a la izquierda de la imagen = a la derecha del robot (la cámara invierte)
  let t = see(b, t0, 500, face(0.2));
  assert.ok(eyes.gazeTarget.x > 0);

  t = nobody(b, t, 800);
  assert.equal(b.faceVisible, false);
  assert.equal(eyes.gazeTarget.x, 1, 'gira hacia donde se fue');
  assert.equal(b.mood, 'focused', 'entorna los ojos mientras busca');

  t = nobody(b, t, 1200);
  assert.equal(eyes.gazeTarget.x, -1, 'después mira al otro lado');
});

test('sin nadie: se aburre, le entra sueño y se duerme', () => {
  const { b, t0 } = setup();
  b.update(0.1, t0 + 16000);
  assert.equal(b.mood, 'bored');
  b.update(0.1, t0 + 31000);
  assert.equal(b.mood, 'sleepy');
  b.update(0.1, t0 + 76000);
  assert.equal(b.mood, 'sleeping');
});
