// Pruebas de la voz de Gemini (web/js/gemini-voice.js) sin red.
// Ejecutar con:  node --test tests/*.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { GeminiVoice, GEMINI_VOICES, buildRequest, listSpainVoices, pickRobotVoice, readAudio, sentenceTimes } from '../web/js/gemini-voice.js';
import { loadAiConfig, CHIRPS } from '../web/js/aiconfig.js';

const OPTIONS = { key: ' k ', voice: 'Leda', mood: 'sad' };
const AUDIO = { steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'audio', data: btoa('RIFF') }] }] };
const fakeChirps = () => ({ ready: true, ctx: { decodeAudioData: async (b) => ({ duration: 1, bytes: b.byteLength }) } });

function fakeFetch(body, status = 200) {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: status < 300, status, json: async () => body };
  };
  return calls;
}

test('por defecto siguen los silbidos: nada se envía a Google', () => {
  const config = loadAiConfig();
  assert.equal(config.voiceURI, CHIRPS);
  assert.ok(GEMINI_VOICES[config.geminiVoice]);
});

test('la petición separa el texto del tono y pide no guardarla', () => {
  const r = buildRequest('Hola <risa>', { voice: 'Puck', mood: 'sad' });
  const [part] = r.input[0].content;
  assert.equal(part.text, 'Hola  risa ');
  assert.equal(part.annotations[0].type, 'speech_metadata');
  assert.match(part.annotations[0].style, /sad/);
  assert.deepEqual(r.generation_config, { speech_config: [{ voice: 'Puck' }] });
  assert.equal(r.store, false);
});

test('lee el audio de la respuesta', () => {
  assert.equal(new TextDecoder().decode(readAudio(AUDIO)), 'RIFF');
  assert.throws(() => readAudio({ steps: [] }), /no trae audio/);
});

test('una frase repetida no se vuelve a pedir', async () => {
  const calls = fakeFetch(AUDIO);
  const v = new GeminiVoice(fakeChirps());
  await v.prepare('Hola', OPTIONS);
  await v.prepare('Hola', OPTIONS);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.headers['x-goog-api-key'], 'k');
  await v.prepare('Hola', { ...OPTIONS, mood: 'happy' });
  assert.equal(calls.length, 2, 'otro tono, otro audio');
});

test('si falla, da el motivo y descansa un rato', async () => {
  fakeFetch([{ error: { message: 'API key not valid' } }], 400);
  const v = new GeminiVoice(fakeChirps());
  await assert.rejects(v.prepare('Hola', OPTIONS), /400: API key not valid/);
  assert.equal(v.paused, true);
});

test('cancelar no cuenta como fallo', async () => {
  globalThis.fetch = (url, { signal }) =>
    new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('x', 'AbortError'))));
  const v = new GeminiVoice(fakeChirps());
  const pending = v.prepare('Hola', OPTIONS);
  v.stop();
  assert.equal(await pending, null);
  assert.equal(v.paused, false);
});

test('los subtítulos se reparten según la longitud de cada frase', () => {
  assert.deepEqual(sentenceTimes(['aaaa', 'bbbbbbbbbbbb'], 4), [0, 1]);
});

test('voces de España: descarta otros países y prefiere una de robot', async () => {
  const calls = fakeFetch({ voices: [
    { id: 'a', display_name: 'Ana', language_code: 'es-ES', gender: 'female', pitch: 'low', persona: 'Narrator' },
    { id: 'b', display_name: 'Beto', language_code: 'es-ES', gender: 'male', pitch: 'high', persona: 'Playful, Friendly' },
    { id: 'c', display_name: 'Caro', language_code: 'es-MX', pitch: 'high', persona: 'Playful, Friendly, Cute' },
  ] });
  const voices = await listSpainVoices('k');
  assert.match(calls[0].url, /\/voices\?language_code=es-ES/);
  assert.deepEqual(voices.map((v) => v.label), ['Ana (mujer, grave)', 'Beto (hombre, aguda)']);
  assert.equal(pickRobotVoice(voices).id, 'b');
  assert.equal(pickRobotVoice([]), null);
});
