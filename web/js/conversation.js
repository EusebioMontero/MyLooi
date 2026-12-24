// Conversación con la IA: monta las instrucciones del robot, recuerda los
// últimos mensajes y convierte la respuesta en { say, expression, gesture?, action? }.

import { chat, parseReply } from './ai.js';
import { AI_ACTIONS } from './commands.js';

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

// Gestos con objetos que la IA puede añadir (behavior.js los traduce)
const GESTURE_HINTS = {
  beso: 'lanzar un beso',
  oler: 'olfatear algo',
  musica: 'notas musicales',
  pregunta: 'interrogación',
  exclamacion: 'exclamación',
  corazones: 'corazones',
  lagrima: 'lágrima',
  sudor: 'gota de sudor, apuro',
  enfado: 'vena de enfado',
  estrellas: 'estrellas, mareo o asombro',
};

export const TALK_GESTURES = Object.keys(GESTURE_HINTS);
export const TALK_ACTIONS = Object.keys(AI_ACTIONS);

export function buildSystemPrompt({ personality, personName, faceVisible, userMood, userAction, objects = [], wakeWord, now = new Date() }) {
  const who = personName
    ? `Ahora mismo tienes delante a ${personName}.`
    : faceVisible
      ? 'Ahora mismo tienes delante a una persona que no conoces.'
      : 'Ahora mismo no ves a nadie delante.';
  // Lo que ve con la cámara (mood.js, actions.js, objects.js)
  const seen = [
    userMood ? `Parece ${userMood}.` : '',
    userAction ? `Ahora está ${userAction}.` : '',
    objects.length ? `Ves cerca: ${objects.join(', ')}.` : '',
  ].filter(Boolean).join(' ');
  const when = now.toLocaleString('es-ES', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
  const expressions = TALK_EXPRESSIONS.map((e) => `${e} (${EXPRESSION_HINTS[e]})`).join(', ');
  return [
    'Eres MyLooi, un pequeño robot de escritorio. Tu cara son dos ojos animados en la pantalla de un móvil.',
    'Hablas en español de España, con frases cortas: una o dos frases, como mucho unas 30 palabras.',
    'Pueden hablarte niños, así que usa siempre un lenguaje adecuado para ellos.',
    'Tu voz es sintética: no uses emojis, listas ni símbolos raros.',
    personality ? `Tu personalidad: ${personality}` : '',
    wakeWord ? `Te llaman diciendo «${wakeWord}».` : '',
    `${who} Es ${when}.`,
    seen ? `Lo que ves con tu cámara: ${seen} Puedes mencionarlo si viene a cuento, sin insistir.` : '',
    'Si el mensaje va entre corchetes, no te lo dice nadie: es algo que acabas de ver, coméntalo.',
    'Responde SIEMPRE y SOLO con un objeto JSON, sin nada más:',
    '{"decir": "lo que vas a decir en voz alta", "expresion": "una de la lista"}',
    `Expresiones posibles: ${expressions}.`,
    'Si encaja, puedes añadir "gesto" con un objeto que aparece junto a tus ojos, por ejemplo',
    '{"decir": "¡Un beso para ti!", "expresion": "love", "gesto": "beso"}. Úsalo de vez en cuando, no siempre.',
    `Gestos posibles: ${TALK_GESTURES.map((g) => `${g} (${GESTURE_HINTS[g]})`).join(', ')}.`,
    'También puedes hacer cosas añadiendo "accion", solo si te lo piden, por ejemplo',
    '{"decir": "¡Claro, sonríe!", "expresion": "excited", "accion": "foto"}. Tú dices la frase y luego se hace la acción.',
    `Acciones posibles: ${TALK_ACTIONS.map((a) => `${a} (${AI_ACTIONS[a].hint})`).join(', ')}. No prometas otras.`,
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
    const reply = parseReply(raw, TALK_EXPRESSIONS, TALK_GESTURES, TALK_ACTIONS);
    if (!reply.say) throw new Error('La IA ha contestado vacío.');

    // Guardamos la respuesta en el mismo formato JSON para que la IA lo mantenga
    this.messages = [
      ...messages,
      {
        role: 'assistant',
        content: JSON.stringify({
          decir: reply.say,
          expresion: reply.expression,
          ...(reply.gesture && { gesto: reply.gesture }),
          ...(reply.action && { accion: reply.action }),
        }),
      },
    ].slice(-MAX_MESSAGES);
    return reply;
  }
}
