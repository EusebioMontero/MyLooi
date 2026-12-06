// Pruebas de los gestos con objetos (props.js + behavior.js) y del "gesto" de la IA.
// Ejecutar con:  node --test tests/*.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { Behavior, GESTURE_NAMES } from '../web/js/behavior.js';
import { PROP_NAMES, PROP_DURATIONS, drawProps } from '../web/js/props.js';
import { parseReply } from '../web/js/ai.js';
import { TALK_EXPRESSIONS, TALK_GESTURES, buildSystemPrompt } from '../web/js/conversation.js';
import { Chirps } from '../web/js/chirps.js';

function fakeEyes() {
  return {
    gazeTarget: { x: 0, y: 0 },
    expr: 'neutral',
    said: [],
    props: new Map(),
    shown: [],
    blinkEnabled: true,
    blinkDur: 190,
    gazeSpeed: 10,
    setExpression(name) { this.expr = name; },
    setGaze(x, y) { this.gazeTarget = { x, y }; },
    bounce() {},
    say(text) { this.said.push(text); },
    showProp(name, ms) { this.props.set(name, ms); this.shown.push(name); },
    hideProp(name) { this.props.delete(name); },
  };
}

function setup() {
  const eyes = fakeEyes();
  const b = new Behavior(eyes, { mirrorX: true, mirrorY: false, gain: 1.3, offsetX: 0, offsetY: 0 });
  b.nextQuirkAt = Infinity;
  const sounds = [];
  b.onSound = (name) => sounds.push(name);
  return { b, eyes, sounds, t0: performance.now() };
}

const run = (b, from, ms) => {
  let t = from;
  for (; t <= from + ms; t += 33) b.update(0.033, t);
  return t;
};

test('beso: boca, sonido y ojos cerrados de gusto, sin notas musicales encima', () => {
  const { b, eyes, sounds, t0 } = setup();
  assert.equal(b.gesture('beso', t0), true, 'acepta el nombre en español');
  run(b, t0, 300);
  assert.ok(eyes.props.has('kiss'));
  assert.deepEqual(sounds, ['kiss']);
  assert.equal(eyes.expr, 'content');
  assert.ok(!eyes.shown.includes('notes'), 'el gesto tapa el objeto de la emoción');
});

test('oler: nariz, mira hacia abajo y suena a olfateo', () => {
  const { b, eyes, sounds, t0 } = setup();
  b.gesture('sniff', t0);
  run(b, t0, 300);
  assert.ok(eyes.props.has('nose'));
  assert.equal(eyes.expr, 'focused');
  assert.ok(eyes.gazeTarget.y > 0.2, 'mira hacia abajo');
  assert.deepEqual(sounds, ['sniff']);
});

test('escuchando saca la oreja, pensando el bocadillo, y se quitan al cambiar', () => {
  const { b, eyes, t0 } = setup();
  b.setTalk('listening', null, t0);
  assert.ok(eyes.props.has('ear'));
  b.setTalk('thinking', null, t0 + 1000);
  assert.ok(!eyes.props.has('ear') && eyes.props.has('thought'));
  b.setTalk('speaking', 'happy', t0 + 2000);
  assert.ok(!eyes.props.has('thought'));
  b.setTalk(null, null, t0 + 3000);
  assert.equal(eyes.props.size, 0);
});

test('cada emoción saca su objeto al entrar en ella', () => {
  const { b, eyes, t0 } = setup();
  for (const [expr, prop] of [['sad', 'tear'], ['angry', 'anger'], ['surprised', 'exclaim'], ['dizzy', 'stars']]) {
    eyes.props.clear();
    b.force(expr, t0);
    run(b, t0, 100);
    assert.ok(eyes.props.has(prop), `${expr} → ${prop}`);
  }
});

test('gesto desconocido: no hace nada; un objeto suelto dura un rato aunque sea la oreja', () => {
  const { b, eyes, t0 } = setup();
  assert.equal(b.gesture('bailar', t0), false);
  assert.equal(eyes.props.size, 0);
  b.gesture('ear', t0);
  assert.equal(eyes.props.get('ear'), 2500);
});

test('los gestos de la IA están todos traducidos y existen como objetos', () => {
  for (const g of TALK_GESTURES) {
    const internal = GESTURE_NAMES[g];
    assert.ok(internal, `falta ${g}`);
    assert.ok(internal === 'kiss' || internal === 'sniff' || PROP_NAMES.includes(internal), internal);
  }
  for (const p of PROP_NAMES) assert.ok(p in PROP_DURATIONS, p);
  assert.match(buildSystemPrompt({ faceVisible: true }), /"gesto"/);
});

test('parseReply entiende "gesto" con o sin tildes e ignora los inventados', () => {
  const r = parseReply('{"decir":"Muac","expresion":"love","gesto":"Beso"}', TALK_EXPRESSIONS, TALK_GESTURES);
  assert.deepEqual(r, { say: 'Muac', expression: 'love', gesture: 'beso' });
  assert.equal(parseReply('{"decir":"x","expresion":"sad","gesto":"lágrima"}', TALK_EXPRESSIONS, TALK_GESTURES).gesture, 'lagrima');
  assert.equal(parseReply('{"decir":"x","expresion":"sad","gesto":"volar"}', TALK_EXPRESSIONS, TALK_GESTURES).gesture, undefined);
});

test('todos los objetos se dibujan sin errores y caducan', () => {
  const calls = [];
  const ctx = new Proxy({}, {
    get(target, key) {
      if (key in target) return target[key];
      return (...args) => { calls.push(key); };
    },
    set(target, key, value) { target[key] = value; return true; },
  });
  const L = { left: { x: 300, y: 400 }, right: { x: 700, y: 400 }, cx: 500, cy: 400, bw: 200, bh: 240, W: 1000, H: 800, color: '#38e1ff' };
  const props = new Map(PROP_NAMES.map((n) => [n, { from: 0, until: 1000 }]));
  for (const now of [10, 300, 600, 990]) drawProps(ctx, props, L, now);
  assert.ok(calls.length > 50, 'dibuja algo');
  drawProps(ctx, props, L, 2000);
  assert.equal(props.size, 0, 'los caducados se quitan');
});

test('los sonidos de beso y olfateo suenan (y sin ruido si el navegador no puede)', () => {
  const tones = [];
  const node = () => ({ connect() {}, start() {}, stop() {} });
  const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
  const ctx = {
    currentTime: 0,
    state: 'running',
    destination: {},
    createGain: () => ({ ...node(), gain: param() }),
    createDynamicsCompressor: () => node(),
    createOscillator: () => { const o = { ...node(), frequency: param() }; tones.push(o); return o; },
  };
  const c = new Chirps(ctx);
  c.effect('kiss');
  const kiss = tones.length;
  assert.ok(kiss >= 3, 'mmm + muac');
  c.effect('sniff');
  assert.equal(tones.length, kiss + 1, 'sin createBuffer solo suena el "¿mm?"');
});
