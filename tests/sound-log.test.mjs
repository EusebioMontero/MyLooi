// Pruebas de los silbidos (chirps.js), los sonidos de las reacciones y el registro.
// Ejecutar con:  node --test tests/*.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { Chirps, countSyllables } from '../web/js/chirps.js';
import { Behavior } from '../web/js/behavior.js';
import { Log } from '../web/js/log.js';

// Contexto de audio falso que apunta cada pitido programado
function fakeAudio() {
  const tones = [];
  const param = () => {
    const p = { value: 0, events: [] };
    p.setValueAtTime = (v, t) => p.events.push(['set', v, t]);
    p.exponentialRampToValueAtTime = (v, t) => p.events.push(['ramp', v, t]);
    p.cancelScheduledValues = () => {};
    return p;
  };
  const node = () => ({ connect() {}, start() {}, stop() {} });
  const ctx = {
    currentTime: 0,
    state: 'running',
    destination: {},
    createGain: () => ({ ...node(), gain: param() }),
    createDynamicsCompressor: () => node(),
    createOscillator: () => {
      const o = { ...node(), type: 'sine', frequency: param() };
      tones.push(o);
      return o;
    },
  };
  return { ctx, tones };
}

const freqs = (o) => o.frequency.events.map((e) => Math.round(e[1]));

test('cuenta sílabas en español', () => {
  assert.equal(countSyllables('¿Cómo te llamas?'), 5);
  assert.equal(countSyllables('Hola'), 2);
});

test('una frase se convierte en pitidos y suena siempre igual', () => {
  const a = fakeAudio();
  const durA = new Chirps(a.ctx).phrase('Hola, soy MyLooi.', 'happy', 0);
  const b = fakeAudio();
  new Chirps(b.ctx).phrase('Hola, soy MyLooi.', 'happy', 0);
  assert.ok(durA > 0.3 && durA < 3, `duración razonable: ${durA}`);
  assert.ok(a.tones.length >= 2);
  assert.deepEqual(a.tones.map(freqs), b.tones.map(freqs), 'misma frase, mismos tonos');
});

test('las preguntas acaban subiendo', () => {
  const { ctx, tones } = fakeAudio();
  new Chirps(ctx).phrase('¿Cómo te llamas?', 'neutral', 0);
  const [from, to] = freqs(tones[tones.length - 1]);
  assert.ok(to > from * 1.5, `último pitido ${from} → ${to} Hz`);
});

test('la emoción cambia el sonido: triste más grave, enfadado áspero', () => {
  const avg = (mood) => {
    const { ctx, tones } = fakeAudio();
    new Chirps(ctx).phrase('Esto es una frase de prueba.', mood, 0);
    const fs = tones.filter((o) => o.frequency.events.length).map((o) => freqs(o)[0]);
    return { mean: fs.reduce((s, f) => s + f, 0) / fs.length, types: new Set(tones.map((o) => o.type)) };
  };
  assert.ok(avg('sad').mean < avg('happy').mean);
  assert.ok(avg('angry').types.has('square'));
});

test('el cerebro avisa con sonidos de sus reacciones', () => {
  const eyes = {
    gazeTarget: { x: 0, y: 0 },
    setExpression() {}, setGaze() {}, bounce() {}, say() {},
  };
  const b = new Behavior(eyes, { mirrorX: true, mirrorY: false, gain: 1, offsetX: 0, offsetY: 0 });
  b.nextQuirkAt = Infinity;
  const sounds = [];
  b.onSound = (name) => sounds.push(name);
  const t0 = performance.now();

  b.greet('¡Hola!', t0);
  b.onTouch(t0 + 3000);
  b.onTouch(t0 + 3200);
  b.onTouch(t0 + 3400);
  for (let i = 0; i < 10; i++) b.onShake(t0 + 6000 + i * 100);
  b.update(0.1, t0 + 7600);
  b.update(0.1, t0 + 90000); // se duerme
  assert.deepEqual(sounds, ['greet', 'touch', 'touch', 'love', 'scared', 'dizzy', 'sleep']);
});

test('el registro guarda, limita, copia y borra', () => {
  const log = new Log();
  const seen = [];
  log.onChange((e) => seen.push(e ? e.level : 'clear'));
  log.info('hola');
  log.error('fallo');
  assert.match(log.toText(), /\[info\] hola\n.*\[error\] fallo/);
  for (let i = 0; i < 250; i++) log.warn(`w${i}`);
  assert.equal(log.entries.length, 200);
  log.clear();
  assert.equal(log.entries.length, 0);
  assert.equal(seen.at(-1), 'clear');
});
