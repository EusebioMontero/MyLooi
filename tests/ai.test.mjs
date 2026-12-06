// Pruebas de la conexión con la IA (web/js/ai.js, conversation.js, voice.js)
// sin red: fetch se sustituye por uno falso que guarda la petición.
// Ejecutar con:  node --test tests/*.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { chat, listModels, parseReply, isConfigured } from '../web/js/ai.js';
import { Conversation, buildSystemPrompt, TALK_EXPRESSIONS } from '../web/js/conversation.js';
import { splitSentences } from '../web/js/voice.js';

// fetch falso: responde `body` y guarda lo que se le pidió
function fakeFetch(body, status = 200) {
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options, json: options.body ? JSON.parse(options.body) : null });
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: 'x',
      json: async () => body,
    };
  };
  return calls;
}

const MESSAGES = [{ role: 'user', content: 'hola' }];

test('Anthropic: cabeceras para navegador, system aparte y lectura del texto', async () => {
  const calls = fakeFetch({ content: [{ type: 'text', text: '{"decir":"¡Hola!","expresion":"happy"}' }] });
  const text = await chat({ provider: 'anthropic', key: ' sk-ant-1 ', model: 'claude-haiku-5-5' }, 'SYS', MESSAGES);
  assert.equal(text, '{"decir":"¡Hola!","expresion":"happy"}');
  const c = calls[0];
  assert.equal(c.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(c.options.headers['x-api-key'], 'sk-ant-1');
  assert.equal(c.options.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(c.options.headers['anthropic-version'], '2023-06-01');
  assert.equal(c.json.system, 'SYS');
  assert.deepEqual(c.json.messages, MESSAGES);
  assert.equal(c.json.model, 'claude-haiku-5-5');
});

test('OpenAI: system como primer mensaje, JSON obligatorio y Bearer', async () => {
  const calls = fakeFetch({ choices: [{ message: { content: 'ok' } }] });
  assert.equal(await chat({ provider: 'openai', key: 'sk-1', model: '' }, 'SYS', MESSAGES), 'ok');
  const c = calls[0];
  assert.equal(c.url, 'https://api.openai.com/v1/chat/completions');
  assert.equal(c.options.headers.authorization, 'Bearer sk-1');
  assert.equal(c.json.model, 'gpt-6-luna', 'sin modelo usa el de por defecto');
  assert.deepEqual(c.json.messages[0], { role: 'system', content: 'SYS' });
  assert.deepEqual(c.json.response_format, { type: 'json_object' });
});

test('Compatible con OpenAI: URL propia, sin clave y sin response_format', async () => {
  const calls = fakeFetch({ choices: [{ message: { content: 'ok' } }] });
  await chat({ provider: 'custom', key: '', model: 'mi-modelo', baseUrl: 'https://proxy.ejemplo.es/v1/' }, 'SYS', MESSAGES);
  const c = calls[0];
  assert.equal(c.url, 'https://proxy.ejemplo.es/v1/chat/completions');
  assert.equal(c.options.headers.authorization, undefined);
  assert.equal(c.json.response_format, undefined);
});

test('Gemini: roles user/model, systemInstruction y clave en cabecera', async () => {
  const calls = fakeFetch({ candidates: [{ content: { parts: [{ text: 'a' }, { text: 'b' }] } }] });
  const history = [...MESSAGES, { role: 'assistant', content: 'r' }, { role: 'user', content: 'otra' }];
  assert.equal(await chat({ provider: 'gemini', key: 'AIza1', model: 'gemini-3.5-flash-lite' }, 'SYS', history), 'ab');
  const c = calls[0];
  assert.equal(c.url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
  assert.equal(c.options.headers['x-goog-api-key'], 'AIza1');
  assert.deepEqual(c.json.systemInstruction, { parts: [{ text: 'SYS' }] });
  assert.deepEqual(c.json.contents.map((m) => m.role), ['user', 'model', 'user']);
  assert.equal(c.json.temperature, undefined, 'los Gemini nuevos ya no aceptan temperature');
});

test('errores de la API llegan con su mensaje', async () => {
  fakeFetch({ error: { message: 'invalid x-api-key' } }, 401);
  await assert.rejects(
    chat({ provider: 'anthropic', key: 'mala', model: 'm' }, 'S', MESSAGES),
    /401: invalid x-api-key/,
  );
});

test('sin conexión o bloqueado por CORS: mensaje claro', async () => {
  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch');
  };
  await assert.rejects(chat({ provider: 'openai', key: 'k', model: 'm' }, 'S', MESSAGES), /No se pudo conectar/);
});

test('listar modelos de cada proveedor', async () => {
  fakeFetch({ data: [{ id: 'claude-haiku-5-5' }, { id: 'claude-sonnet-5-5' }] });
  assert.deepEqual(await listModels({ provider: 'anthropic', key: 'k' }), ['claude-haiku-5-5', 'claude-sonnet-5-5']);
  fakeFetch({
    models: [
      { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
      { name: 'models/text-embedding', supportedGenerationMethods: ['embedContent'] },
    ],
  });
  assert.deepEqual(await listModels({ provider: 'gemini', key: 'k' }), ['gemini-3.5-flash-lite']);
});

test('parseReply: JSON limpio, con texto alrededor, en inglés o sin JSON', () => {
  const A = TALK_EXPRESSIONS;
  assert.deepEqual(parseReply('{"decir":"Hola","expresion":"wink"}', A), { say: 'Hola', expression: 'wink' });
  assert.deepEqual(parseReply('Claro: {"decir": "Vale", "expresion": "Sad"} ¡ya!', A), { say: 'Vale', expression: 'sad' });
  assert.deepEqual(parseReply('{"say":"Hi","expression":"curious"}', A), { say: 'Hi', expression: 'curious' });
  assert.deepEqual(parseReply('Solo texto', A), { say: 'Solo texto', expression: 'neutral' });
  assert.equal(parseReply('{"decir":"x","expresion":"bailando"}', A).expression, 'happy', 'expresión desconocida → feliz');
});

test('isConfigured', () => {
  assert.equal(isConfigured({ provider: 'none' }), false);
  assert.equal(isConfigured({ provider: 'anthropic', key: '' }), false);
  assert.equal(isConfigured({ provider: 'anthropic', key: 'k' }), true);
  assert.equal(isConfigured({ provider: 'custom', baseUrl: 'https://x', model: '' }), false);
  assert.equal(isConfigured({ provider: 'custom', baseUrl: 'https://x', model: 'm' }), true);
});

test('el prompt dice quién está delante y las expresiones posibles', () => {
  const p = buildSystemPrompt({ personality: 'Gracioso', personName: 'Ana', faceVisible: true });
  assert.match(p, /tienes delante a Ana/);
  assert.match(p, /Gracioso/);
  assert.match(p, /"decir"/);
  assert.match(p, /wink/);
  assert.match(buildSystemPrompt({ faceVisible: true }), /no conoces/);
  assert.match(buildSystemPrompt({ faceVisible: false }), /no ves a nadie/);
});

test('la conversación recuerda lo hablado y empieza de cero si cambia la persona', async () => {
  const calls = fakeFetch({ content: [{ type: 'text', text: '{"decir":"Bien","expresion":"happy"}' }] });
  const conv = new Conversation();
  const cfg = { provider: 'anthropic', key: 'k', model: 'm' };
  await conv.ask(cfg, '¿Qué tal?', { personId: 'ana', personName: 'Ana', faceVisible: true });
  await conv.ask(cfg, '¿Y tú?', { personId: 'ana', personName: 'Ana', faceVisible: true });
  assert.equal(calls[1].json.messages.length, 3, 'pregunta + respuesta + nueva pregunta');
  assert.equal(calls[1].json.messages[1].role, 'assistant');
  await conv.ask(cfg, 'Hola', { personId: 'beto', personName: 'Beto', faceVisible: true });
  assert.equal(calls[2].json.messages.length, 1, 'otra persona: conversación nueva');
});

test('splitSentences parte por frases (también con ¡! y ¿?)', () => {
  assert.deepEqual(splitSentences('¡Hola, Ana! ¿Qué tal estás? Yo bien.'), ['¡Hola, Ana!', '¿Qué tal estás?', 'Yo bien.']);
  assert.deepEqual(splitSentences('Sin punto final'), ['Sin punto final']);
});
