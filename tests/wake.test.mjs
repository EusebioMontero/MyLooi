// Pruebas del detector de palabra clave (wake.js) con audios de prueba:
// tres grabaciones de "looi" como plantillas, otras formas de decirlo que
// debe reconocer y palabras parecidas que no.
// Los audios están hechos con espeak-ng (voz sintética).
// Ejecutar con:  node --test tests/*.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { analyze, trim, calibrate, resample, Segmenter, WakeDetector, dtw, normalize } from '../web/js/wake.js';

const DIR = new URL('./audio/', import.meta.url);

function wav(name) {
  const b = readFileSync(new URL(name, DIR));
  let off = 12;
  while (b.toString('ascii', off, off + 4) !== 'data') off += 8 + b.readUInt32LE(off + 4);
  const n = b.readUInt32LE(off + 4) / 2;
  const s = new Float32Array(n);
  for (let i = 0; i < n; i++) s[i] = b.readInt16LE(off + 8 + i * 2) / 32768;
  return s;
}

// Pasa un audio por el detector como si llegara del micrófono (trozos de 4096 a 48 kHz)
function listen(det, samples16k) {
  let seed = 1;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.002;
  const silence = (n) => Float32Array.from({ length: n }, noise);
  const audio = [silence(16000), samples16k.map((v) => v + noise()), silence(8000)];
  for (const part of audio) {
    // De 16 kHz a 48 kHz (repetimos muestras) y otra vez a 16 kHz, como en el móvil
    const up = new Float32Array(part.length * 3).map((_, i) => part[Math.floor(i / 3)]);
    for (let i = 0; i < up.length; i += 4096) det.feed(resample(up.subarray(i, i + 4096), 48000));
  }
}

const templates = ['plantilla1.wav', 'plantilla2.wav', 'plantilla3.wav'].map((f) => trim(analyze(wav(f))).map((x) => Array.from(x.mfcc)));
const { threshold } = calibrate(templates);

function run(file) {
  const det = new WakeDetector({ templates, threshold });
  const checks = [];
  let woke = 0;
  det.onCheck = (c) => checks.push(c.distance);
  det.onWake = () => woke++;
  listen(det, wav(file));
  return { woke, checks };
}

test('reconoce "looi" dicho de otras formas (más agudo, otra voz, seguido de una petición)', () => {
  for (const f of readdirSync(DIR).filter((f) => f.startsWith('si_'))) {
    const r = run(f);
    assert.equal(r.woke, 1, `${f}: ${r.checks.map((d) => d.toFixed(3))} (umbral ${threshold.toFixed(3)})`);
  }
});

test('no salta con otras palabras, ni con las que se le parecen ("hoy", "oye", "luis")', () => {
  for (const f of readdirSync(DIR).filter((f) => f.startsWith('no_'))) {
    const r = run(f);
    assert.equal(r.woke, 0, `${f}: ${r.checks.map((d) => d.toFixed(3))} (umbral ${threshold.toFixed(3)})`);
    assert.ok(r.checks.length >= 1, `${f}: tiene que oír algo`);
  }
});

test('grabar una muestra: el siguiente trozo de voz, sin silencios', async () => {
  const det = new WakeDetector();
  const p = det.record();
  listen(det, wav('plantilla2.wav'));
  const t = await p;
  assert.ok(t && t.length >= 30 && t.length <= 70, `largo ${t && t.length}`);
  assert.equal(t[0].length, 12);
});

test('calibración: umbral entre 0,12 y 0,28 según lo que se parecen las grabaciones', () => {
  assert.ok(threshold >= 0.12 && threshold <= 0.28);
  const loose = calibrate([templates[0], trim(analyze(wav('no_hola.wav'))).map((x) => Array.from(x.mfcc))]);
  assert.equal(loose.threshold, 0.28, 'grabaciones muy distintas: umbral máximo (y aviso en el panel)');
  assert.ok(calibrate(templates, 1.2).threshold > threshold, 'más sensibilidad = umbral más alto');
});

test('DTW: idéntico = 0; misma palabra más lenta, cerca; otra palabra, lejos', () => {
  const a = normalize(templates[0]);
  assert.ok(dtw(a, a) < 1e-9);
  const slow = a.flatMap((f) => [f, f]);
  assert.ok(dtw(a, slow) < 0.02);
  const hola = normalize(trim(analyze(wav('no_hola.wav'))).map((x) => x.mfcc));
  assert.ok(dtw(a, hola) > 0.15);
});

test('detector de voz: empieza con la voz y termina tras 250 ms de silencio', () => {
  const seg = new Segmenter();
  const evs = [];
  const frame = (energy) => ({ energy, mfcc: new Float32Array(12) });
  for (let i = 0; i < 50; i++) seg.push(frame(-60));
  for (let i = 0; i < 40; i++) { const e = seg.push(frame(-30)); if (e && e.type !== 'grow') evs.push([e.type, e.frames.length]); }
  for (let i = 0; i < 30; i++) { const e = seg.push(frame(-60)); if (e && e.type !== 'grow') evs.push([e.type, e.frames.length]); }
  assert.equal(evs[0][0], 'start');
  assert.equal(evs[1][0], 'end');
  assert.ok(evs[1][1] >= 40 && evs[1][1] <= 50, `largo ${evs[1][1]}`);
});

test('resample: 48 kHz → 16 kHz conserva un tono de 440 Hz', () => {
  const s = Float32Array.from({ length: 48000 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / 48000));
  const r = resample(s, 48000);
  assert.equal(r.length, 16000);
  let crossings = 0;
  for (let i = 1; i < r.length; i++) if (r[i - 1] < 0 && r[i] >= 0) crossings++;
  assert.ok(Math.abs(crossings - 440) <= 2, `cruces ${crossings}`);
});

test('de varias grabaciones se queda con las 3 que más se parecen', async () => {
  const { bestSubset } = await import('../web/js/wake.js');
  const odd = trim(analyze(wav('no_hola.wav'))).map((x) => Array.from(x.mfcc));
  const { picked, spread } = bestSubset([templates[0], odd, templates[1], templates[2]], 3);
  assert.equal(picked.length, 3);
  assert.ok(!picked.includes(odd), 'descarta la rara');
  assert.ok(spread < 0.1);
});
