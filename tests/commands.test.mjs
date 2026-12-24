// Pruebas de las órdenes por voz (web/js/commands.js) y de la foto (photo.js).
// Ejecutar con:  node --test tests/*.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCommand, AI_ACTIONS } from '../web/js/commands.js';
import { fitSize, photoName } from '../web/js/photo.js';
import { parseReply } from '../web/js/ai.js';
import { buildSystemPrompt, TALK_ACTIONS, TALK_EXPRESSIONS, TALK_GESTURES } from '../web/js/conversation.js';

const type = (text, names) => parseCommand(text, names)?.type ?? null;

test('pedir una foto de muchas maneras', () => {
  for (const t of [
    'hazme una foto', '¡Hazme una foto, por favor!', 'Haznos una foto', 'haz una foto', 'sácame una foto', 'Sácanos otra foto',
    'échame una foto', 'tómame una foto', '¿me haces una foto?', '¿Puedes hacerme una foto?', '¿me puedes hacer una foto?',
    'quiero que me hagas una foto', 'vamos a hacernos una foto', 'oye looi, hazme un selfie', 'una foto', 'otra foto', 'foto',
    'hazle una foto a mi perro', 'hagámonos una foto',
  ]) assert.equal(type(t), 'photo', t);
});

test('hablar de fotos no es pedir una', () => {
  for (const t of [
    'no me hagas una foto', 'ayer hice una foto', 'me gusta la foto', '¿qué es una foto?', 'cuéntame un chiste',
    'mi madre me saca una foto todos los días', 'enséñame una foto de un gato', 'hazme un favor', '',
  ]) assert.equal(type(t), null, t);
});

test('la palabra para llamarle se ignora', () => {
  assert.equal(type('Pepito hazme una foto', ['Pepito']), 'photo');
  assert.equal(type('Pepito hazme una foto'), null);
});

test('enseñar la última foto', () => {
  for (const t of ['enséñame la última foto', 'muéstrame la foto', 'quiero ver las fotos', 'a ver la foto', 'enséñame la foto que me has hecho'])
    assert.equal(type(t), 'showPhoto', t);
});

test('modo espejo', () => {
  assert.deepEqual(parseCommand('Activa el modo espejo'), { type: 'mirror', on: true });
  assert.deepEqual(parseCommand('modo espejo'), { type: 'mirror', on: true });
  assert.deepEqual(parseCommand('imítame'), { type: 'mirror', on: true });
  assert.deepEqual(parseCommand('quita el modo espejo'), { type: 'mirror', on: false });
  assert.deepEqual(parseCommand('deja de imitarme'), { type: 'mirror', on: false });
});

test('volumen', () => {
  assert.deepEqual(parseCommand('sube el volumen'), { type: 'volume', by: 0.2 });
  assert.deepEqual(parseCommand('habla más bajito'), { type: 'volume', by: -0.2 });
  assert.deepEqual(parseCommand('pon el volumen al 50 %'), { type: 'volume', to: 0.5 });
  assert.deepEqual(parseCommand('volumen al máximo'), { type: 'volume', to: 1 });
  assert.deepEqual(parseCommand('silencio'), { type: 'volume', to: 0 });
});

test('la IA puede pedir acciones, pero solo las de la lista', () => {
  const parse = (o) => parseReply(JSON.stringify(o), TALK_EXPRESSIONS, TALK_GESTURES, TALK_ACTIONS);
  assert.equal(parse({ decir: '¡Sonríe!', expresion: 'excited', accion: 'Foto' }).action, 'foto');
  assert.equal(parse({ decir: 'x', expresion: 'happy', accion: 'borrar_todo' }).action, undefined);
  assert.equal(parse({ decir: 'x', expresion: 'happy', accion: 'constructor' }).action, undefined);
  const prompt = buildSystemPrompt({ faceVisible: true });
  for (const a of Object.keys(AI_ACTIONS)) assert.ok(prompt.includes(a), a);
});

test('tamaño y nombre de la foto', () => {
  assert.deepEqual(fitSize(3264, 2448, 1920), { width: 1920, height: 1440 });
  assert.deepEqual(fitSize(640, 480, 1920), { width: 640, height: 480 }, 'no amplía');
  assert.equal(photoName(new Date(2026, 11, 24, 23, 7, 5)), 'mylooi-2026-12-24-23.07.05.jpg');
});
