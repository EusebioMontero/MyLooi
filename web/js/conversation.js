// Conversación con la IA: monta las instrucciones del robot, recuerda los
// últimos mensajes y convierte la respuesta en { say, expression }.

import { chat, parseReply } from './ai.js';

const MAX_MESSAGES = 12;            // últimos 6 intercambios
const FORGET_AFTER_MS = 5 * 60000;  // tras 5 min sin hablar, empieza de cero

// Qué significa cada expresión, para que la IA elija bien
const EXPRESSION_HINTS = {
  neutral: 'normal',
  happy: 'contento',
  excited: 'muy emocionado',
  content: 'a gusto, tranquilo',
  love: 'cariño, ojos de corazón',
  wink: 'guiño, complicidad o broma',
  sad: 'triste',
  angry: 'enfadado',
  annoyed: 'molesto, poco impresionado',
  surprised: 'sorprendido',
  scared: 'asustado',
  curious: 'curioso, con interés',
  suspicious: 'desconfiado',
  focused: 'pensativo, concentrado',
  bored: 'aburrido',
  sleepy: 'con sueño',
  dizzy: 'mareado, confuso',
};

export const TALK_EXPRESSIONS = Object.keys(EXPRESSION_HINTS);

export function buildSystemPrompt({ personality, personName, faceVisible, now = new Date() }) {
  const who = personName
    ? `Ahora mismo tienes delante a ${personName}.`
    : faceVisible
      ? 'Ahora mismo tienes delante a una persona que no conoces.'
      : 'Ahora mismo no ves a nadie delante.';
  const when = now.toLocaleString('es-ES', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
  const expressions = TALK_EXPRESSIONS.map((e) => `${e} (${EXPRESSION_HINTS[e]})`).join(', ');
  return [
    'Eres MyLooi, un pequeño robot de escritorio. Tu cara son dos ojos animados en la pantalla de un móvil.',
    'Hablas en español de España, con frases cortas: una o dos frases, como mucho unas 30 palabras.',
    'Pueden hablarte niños, así que usa siempre un lenguaje adecuado para ellos.',
    'Tu voz es sintética: no uses emojis, listas ni símbolos raros.',
    personality ? `Tu personalidad: ${personality}` : '',
    `${who} Es ${when}.`,
    'Responde SIEMPRE y SOLO con un objeto JSON, sin nada más:',
    '{"decir": "lo que vas a decir en voz alta", "expresion": "una de la lista"}',
    `Expresiones posibles: ${expressions}.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export class Conversation {
  constructor() {
    this.messages = [];
    this.personKey = null;
    this.lastAt = 0;
  }

  reset() {
    this.messages = [];
  }

  // cfg: proveedor activo (ai.js). context: { personality, personId, personName, faceVisible }
  async ask(cfg, text, context) {
    const now = Date.now();
    // Si cambia la persona o hace mucho que no habláis, empieza de cero
    const key = context.personId || null;
    if (key !== this.personKey || now - this.lastAt > FORGET_AFTER_MS) this.reset();
    this.personKey = key;
    this.lastAt = now;

    const system = buildSystemPrompt(context);
    const messages = [...this.messages, { role: 'user', content: text }];
    const raw = await chat(cfg, system, messages);
    const reply = parseReply(raw, TALK_EXPRESSIONS);
    if (!reply.say) throw new Error('La IA ha contestado vacío.');

    // Guardamos la respuesta en el mismo formato JSON para que la IA lo mantenga
    this.messages = [
      ...messages,
      { role: 'assistant', content: JSON.stringify({ decir: reply.say, expresion: reply.expression }) },
    ].slice(-MAX_MESSAGES);
    return reply;
  }
}
