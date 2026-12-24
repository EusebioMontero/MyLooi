import { PROP_NAMES, PROP_DURATIONS } from './props.js';

// "Cerebro" del robot: decide qué expresión poner y hacia dónde mirar
// según lo que ve la cámara, a quién reconoce, si le tocas o le zarandean.

const LOST_AFTER_MS = 700;       // sin ver la cara este tiempo = la ha perdido
const GREET_AFTER_MS = 4000;     // si vuelves tras este tiempo, te saluda
const BORED_AFTER_MS = 15000;    // sin nadie delante: se aburre...
const SLEEPY_AFTER_MS = 30000;   // ...le entra sueño...
const SLEEP_AFTER_MS = 75000;    // ...y acaba durmiéndose
const CLOSE_FACE_WIDTH = 0.42;   // cara muy cerca (fracción del ancho de imagen)
const FAR_FACE_WIDTH = 0.1;      // cara lejos: entorna los ojos para verte

// Reconocimiento
const MIN_FACE_WIDTH = 0.1;      // caras más pequeñas no se intentan reconocer
const CHECK_EVERY_MS = 700;      // mientras no sabe quién eres
const RECHECK_EVERY_MS = 3000;   // cuando ya sabe quién eres, por si cambia la persona
const MAX_DOUBTS = 6;           // dudas seguidas antes de contarlas como «no se parece»
const MISSES_TO_RESET = 2;       // recomprobaciones seguidas sin parecido = otra persona
const UNKNOWN_AFTER = 3;         // intentos sin parecido antes de darte por desconocido
const MAX_UNKNOWN_SAMPLES = 6;

// Un salto así entre dos detecciones seguidas = es otra cara
const JUMP_POSITION = 0.3;       // fracción del ancho/alto de la imagen
const JUMP_SIZE = 1.8;           // la cara crece o encoge este factor de golpe

const SEARCH_MS = 7000;          // tras perder una cara, la busca con la mirada
const GOODBYE_AFTER_MS = 2500;   // si no vuelves en este tiempo, se despide...
const GOODBYE_MIN_KNOWN_MS = 8000; // ...pero solo si estuviste un rato

// Objeto que acompaña a cada emoción al entrar en ella (ver props.js)
const MOOD_PROPS = {
  surprised: 'exclaim',
  sad: 'tear',
  angry: 'anger',
  scared: 'sweat',
  dizzy: 'stars',
  love: 'hearts',
  content: 'notes',
};

// Gestos que puede pedir la IA (en español) → gesto interno
export const GESTURE_NAMES = {
  beso: 'kiss',
  oler: 'sniff',
  musica: 'notes',
  pregunta: 'question',
  exclamacion: 'exclaim',
  corazones: 'hearts',
  lagrima: 'tear',
  sudor: 'sweat',
  enfado: 'anger',
  estrellas: 'stars',
};

const rand = (min, max) => min + Math.random() * (max - min);
const pick = (options) => {
  // options: [[peso, valor], ...]
  const total = options.reduce((s, [w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [w, v] of options) {
    r -= w;
    if (r <= 0) return v;
  }
  return options[options.length - 1][1];
};

export const MOOD_LABELS = {
  neutral: 'normal',
  happy: 'feliz',
  excited: 'emocionado',
  content: 'a gusto',
  love: 'enamorado',
  wink: 'guiño',
  sad: 'triste',
  angry: 'enfadado',
  annoyed: 'molesto',
  surprised: 'sorprendido',
  scared: 'asustado',
  curious: 'curioso',
  suspicious: 'desconfiado',
  focused: 'concentrado',
  bored: 'aburrido',
  sleepy: 'con sueño',
  sleeping: 'dormido',
  dizzy: 'mareado',
  mirror: 'en modo espejo',
};

const newIdentity = () => ({
  status: 'none', // none | checking | known | unknown
  person: null,
  distance: null,
  unknownSamples: [],
  lastAttemptAt: -Infinity,
  misses: 0,
  doubts: 0,
  knownSince: 0,
});

function isJump(prev, next) {
  if (!prev || !next) return false;
  const ratio = next.w / prev.w;
  return (
    Math.abs(next.x - prev.x) > JUMP_POSITION ||
    Math.abs(next.y - prev.y) > JUMP_POSITION ||
    ratio > JUMP_SIZE ||
    ratio < 1 / JUMP_SIZE
  );
}

export class Behavior {
  constructor(eyes, settings) {
    this.eyes = eyes;
    this.settings = settings;

    const now = performance.now();
    this.face = null;
    this.faceVisible = false;
    this.lastFaceAt = -Infinity;
    this.lastActivityAt = now; // última vez que vio una cara o le tocaron
    this.steps = null;         // secuencia de expresiones temporales
    this.forced = null;        // expresión forzada desde el panel
    this.nextLookAt = now + 1000;
    this.mood = 'neutral';

    this.recognition = false;  // se activa cuando carga el reconocimiento
    this.identity = newIdentity();
    this.lastIdentified = null; // { id, at }: a quién vio por última vez y cuándo
    this.searchUntil = 0;
    this.scan = null;           // posiciones del barrido al buscar
    this.goodbye = null;        // { name, at }: despedida pendiente
    this.onUnknown = null;      // callback(samples) cuando confirma un desconocido
    this.onSound = null;        // callback(nombre) para los efectos de sonido

    this.talk = null;          // conversación con la IA: { state, expr }
    this.suppressPropsUntil = 0; // durante un gesto no se añaden objetos de la emoción
    this.taps = [];
    this.angryUntil = 0;
    this.petting = false;
    this.shake = { active: false, since: 0, lastAt: 0 };
    this.jitter = { x: 0, y: 0 };
    this.nextJitterAt = now;
    this.nextQuirkAt = now + rand(8000, 15000);

    // Lo que ve de ti (percepción): ánimo, acciones, objetos y modo espejo
    this.userMood = 'neutral';
    this.mirrorOn = false;
    this.mirror = null;         // { params, at } con lo último que copiar
    this.look = null;           // { x, y, until }: objeto al que mirar (coordenadas de la cámara)
    this.lastSpeechAt = -Infinity;
    this.reactedAt = {};        // cuándo reaccionó a cada cosa, para no repetirse
    this.busyUntil = 0;         // reaccionando: no empieza otra reacción
    this.quietUntil = 0;        // hablando por teléfono: sin pitidos
    this.later = [];            // [{ at, fn }] cosas que hacer dentro de un rato
    this.onSpeak = null;        // callback(texto, expresión) para que suene la frase
    this.currentAction = null;  // lo que estás haciendo ahora (actions.js)
  }

  // ---------------------------------------------------------------------
  // Lo que ve de ti: ánimo, acciones, objetos y modo espejo

  // Dice una frase corta (subtítulo + pitidos)
  speak(text, expr, now) {
    this.eyes.say(text, Math.min(4500, 1400 + text.length * 70));
    this.lastSpeechAt = now;
    this.lastActivityAt = now;
    if (this.onSpeak && now >= this.quietUntil) this.onSpeak(text, expr);
  }

  // ¿Puede reaccionar ahora? (no está hablando con la IA, ni en otra reacción,
  // ni en modo espejo, y no ha reaccionado a lo mismo hace poco)
  canReact(key, now, cooldown) {
    if (this.talk || this.mirrorActive(now) || now < this.busyUntil) return false;
    if (now - (this.reactedAt[key] ?? -Infinity) < cooldown) return false;
    this.reactedAt[key] = now;
    this.busyUntil = now + 2500;
    return true;
  }

  after(ms, fn, now) {
    this.later.push({ at: now + ms, fn });
  }

  // Tu ánimo ha cambiado (mood.js)
  onUserMood(mood, now) {
    this.userMood = mood;
    if (mood === 'neutral' || !this.faceVisible) return;
    if (!this.canReact(`mood:${mood}`, now, 40000)) return;
    this.lastActivityAt = now;
    if (mood === 'happy') {
      this.sequence([['happy', 2200]], now);
      this.eyes.bounce(0.4);
      if (Math.random() < 0.5) this.speak(pick([[1, '¡Qué sonrisa!'], [1, '¡Me encanta verte contento!'], [1, '¡Jiji!']]), 'happy', now);
    } else if (mood === 'sad') {
      this.sequence([['sad', 2600], ['love', 2400]], now);
      this.speak('¿Estás bien?', 'sad', now);
      this.after(2700, (t) => {
        this.prop('hearts');
        this.speak('¡Ánimo! Aquí estoy yo.', 'love', t);
      }, now);
    } else if (mood === 'angry') {
      this.sequence([['scared', 2000]], now);
      this.prop('sweat');
      this.speak('¡Uy! ¿Qué he hecho?', 'scared', now);
    } else if (mood === 'surprised') {
      this.sequence([['surprised', 1600]], now);
      this.prop('exclaim');
      this.speak('¿Qué pasa?', 'surprised', now);
    } else if (mood === 'disgusted') {
      this.gesture('sniff', now);
      this.after(1900, (t) => this.speak('¿Huele raro?', 'suspicious', t), now);
    }
  }

  // Has hecho algo (actions.js): { type, detail }
  onUserAction(ev, now) {
    const { type, detail } = ev;
    if (type === 'calling') {
      // Hablando por teléfono: se calla y escucha
      this.quietUntil = now + 8000;
    }
    if (!this.canReact(`action:${type}`, now, type === 'wave' || type === 'kiss' || type === 'wink' ? 6000 : 30000)) return;
    this.lastActivityAt = now;
    const name = this.identity.status === 'known' && this.identity.person ? this.identity.person.name : null;
    switch (type) {
      case 'eating':
        this.gesture('sniff', now);
        this.after(2000, (t) => {
          this.sequence([['happy', 1800]], t);
          this.speak(detail ? `¡Mmm, ${detail}! ¿Me das?` : pick([[1, '¡Que aproveche!'], [1, '¿Qué comes? ¡Huele bien!']]), 'happy', t);
        }, now);
        break;
      case 'drinking':
        this.sequence([['happy', 1800]], now);
        this.eyes.bounce(0.5);
        this.speak('¡Salud!', 'happy', now);
        break;
      case 'phone':
        this.sequence([['suspicious', 1800]], now);
        this.prop('question');
        this.after(15000, (t) => {
          if (this.currentAction === 'phone' && !this.talk) {
            this.sequence([['annoyed', 1800]], t);
            this.speak('Ejem… ¿me haces caso?', 'annoyed', t);
          }
        }, now);
        break;
      case 'calling':
        this.sequence([['focused', 2000]], now);
        this.prop('ear', 2500);
        this.eyes.say('Shhh…', 1500); // sin pitidos: estás hablando
        break;
      case 'reading':
        this.sequence([['focused', 1800], ['curious', 1200]], now);
        this.speak('¿Qué lees?', 'curious', now);
        break;
      case 'yawn':
        // Los bostezos se pegan
        this.sequence([['sleepy', 1600], ['sleeping', 500], ['content', 900]], now);
        this.sound('sleep');
        this.after(1200, (t) => this.speak('Uaaah… ¡Me lo has pegado!', 'sleepy', t), now);
        break;
      case 'wave':
        this.greet(name ? `¡Hola, ${name}!` : '¡Hola!', now);
        break;
      case 'thumbsUp':
        this.sequence([['excited', 1800], ['happy', 800]], now);
        this.prop('stars');
        this.speak('¡Bien!', 'excited', now);
        break;
      case 'thumbsDown':
        this.sequence([['sad', 2000]], now);
        this.speak('Vaya…', 'sad', now);
        break;
      case 'victory':
        this.sequence([['excited', 1800]], now);
        this.eyes.bounce(0.8);
        this.speak('¡Sí! ¡Victoria!', 'excited', now);
        break;
      case 'loveSign':
        this.sequence([['love', 2600]], now);
        this.prop('hearts');
        this.speak('¡Yo también te quiero!', 'love', now);
        break;
      case 'pointing':
        this.sequence([['curious', 1800]], now);
        this.look = { x: 0.5, y: 0, until: now + 1600, screen: true };
        this.speak('¿Qué hay ahí arriba?', 'curious', now);
        break;
      case 'fist':
        this.sequence([['happy', 1400]], now);
        this.eyes.bounce(1);
        this.speak('¡Choca ese puño!', 'happy', now);
        break;
      case 'kiss':
        this.gesture('kiss', now);
        this.speak('¡Muac!', 'love', now);
        break;
      case 'wink':
        this.sequence([['wink', 900]], now);
        this.sound('touch');
        break;
      default:
        break;
    }
  }

  // Mirar a un punto de la imagen de la cámara (x, y de 0 a 1), p. ej. un objeto
  lookAt(point, now, ms = 400) {
    if (!point) return;
    this.look = { x: point.x, y: point.y, until: now + ms };
  }

  // Le has llamado por su nombre ("looi"): se espabila y te mira
  onWake(now) {
    const asleep = this.mood === 'sleeping' || this.mood === 'sleepy' || this.mood === 'bored';
    this.lastActivityAt = now;
    this.busyUntil = now + 1500;
    this.sequence(asleep ? [['surprised', 500], ['curious', 1500]] : [['surprised', 300], ['curious', 1500]], now);
    this.eyes.bounce(0.6);
  }

  // Comentario sobre un objeto: { say, expression, gesture }
  react(reply, now) {
    if (this.talk || this.mirrorActive(now)) return;
    this.busyUntil = now + 3000;
    this.lastActivityAt = now;
    this.sequence([[reply.expression || 'curious', 2600]], now);
    if (reply.gesture) this.gesture(reply.gesture, now);
    if (reply.say) this.speak(reply.say, reply.expression || 'curious', now);
  }

  // Modo espejo: lo último que hay que copiar (mirror.js)
  setMirror(params, now) {
    this.mirror = { params, at: now };
  }

  mirrorActive(now) {
    // Margen amplio: en un móvil lento puede pasar casi un segundo entre lecturas
    return this.mirrorOn && !!this.mirror && now - this.mirror.at < 1500;
  }

  // ---------------------------------------------------------------------
  // Lo que ve la cámara

  onFace(result, now) {
    if (!result || !result.found) return;
    const wasVisible = this.faceVisible;
    const absentFor = now - this.lastFaceAt;

    // Si la cara salta de sitio o de tamaño de golpe, es otra persona
    if (wasVisible && isJump(this.face, result)) this.identity = newIdentity();

    this.face = result;
    this.faceVisible = true;
    this.lastFaceAt = now;
    this.searchUntil = 0;
    this.goodbye = null; // ha vuelto alguien: no hay despedida

    const id = this.identity;
    if (id.status === 'known' && id.person) this.lastIdentified = { id: id.person.id, at: now };

    if (!wasVisible) {
      if (this.mood === 'sleeping' || this.mood === 'sleepy') {
        this.sequence([['surprised', 700], ['happy', 1600]], now);
        this.sound('wake');
      } else if (absentFor > GREET_AFTER_MS) {
        // Con reconocimiento, la alegría llega cuando sabe quién eres
        this.sequence(this.recognition ? [['surprised', 450]] : [['surprised', 450], ['happy', 1400]], now);
      }
    }
    this.lastActivityAt = now;
  }

  // ---------------------------------------------------------------------
  // Reconocimiento de personas

  wantsRecognition(now) {
    if (!this.recognition || !this.faceVisible || !this.face) return false;
    if (this.face.w < MIN_FACE_WIDTH) return false;
    const id = this.identity;
    // Si la última vez no lo tuvo claro, vuelve a mirar enseguida
    const sure = id.misses === 0 && id.doubts === 0;
    if (id.status === 'known' && sure) return now - id.lastAttemptAt > RECHECK_EVERY_MS;
    if (id.status === 'unknown' && id.unknownSamples.length >= MAX_UNKNOWN_SAMPLES) {
      return now - id.lastAttemptAt > RECHECK_EVERY_MS;
    }
    return now - id.lastAttemptAt > CHECK_EVERY_MS;
  }

  markAttempt(now) {
    this.identity.lastAttemptAt = now;
  }

  // match: { person, distance, unsure } de People.match()
  onDescriptor(descriptor, match, now) {
    let id = this.identity;
    if (match.person) {
      const same = id.status === 'known' && id.person && id.person.id === match.person.id;
      if (!same) id.knownSince = now;
      id.status = 'known';
      id.person = match.person;
      id.distance = match.distance;
      id.misses = 0;
      id.doubts = 0;
      if (!same) {
        // Si es la misma persona que se fue hace nada, no repite el saludo
        const last = this.lastIdentified;
        const justSeen = last && last.id === match.person.id && now - last.at < GREET_AFTER_MS;
        if (!justSeen) this.greet(`¡Hola, ${match.person.name}!`, now);
      }
      this.lastIdentified = { id: match.person.id, at: now };
      return;
    }

    // En duda (se parece a medias, o a dos personas): mejor mirar otra vez que
    // equivocarse de nombre o preguntárselo a alguien conocido
    if (match.unsure && id.doubts < MAX_DOUBTS) {
      id.doubts++;
      id.distance = match.distance;
      if (id.status === 'none') id.status = 'checking';
      return;
    }

    if (id.status === 'known') {
      // Un fallo suelto puede ser mala luz o la cabeza girada; dos seguidos, otra persona
      id.misses++;
      id.distance = match.distance;
      if (id.misses < MISSES_TO_RESET) return;
      const { doubts } = id; // las dudas ya gastadas no se repiten
      this.identity = newIdentity();
      id = this.identity;
      id.lastAttemptAt = now;
      id.doubts = doubts;
    }

    id.distance = match.distance;
    if (id.unknownSamples.length < MAX_UNKNOWN_SAMPLES) id.unknownSamples.push(descriptor);
    if (id.status !== 'unknown' && id.unknownSamples.length >= UNKNOWN_AFTER) {
      id.status = 'unknown';
      this.sequence([['surprised', 450], ['curious', 2500]], now);
      this.prop('question', undefined, 450);
      this.sound('curious');
      if (this.onUnknown) this.onUnknown(id.unknownSamples);
    } else if (id.status === 'none') {
      id.status = 'checking';
    }
  }

  // Cuando alguien acaba de decir su nombre en el formulario
  setKnown(person, now, text) {
    const id = this.identity;
    id.status = 'known';
    id.person = person;
    id.lastAttemptAt = now;
    id.misses = 0;
    id.doubts = 0;
    id.knownSince = now;
    this.lastIdentified = { id: person.id, at: now };
    this.greet(text || `¡Hola, ${person.name}!`, now);
  }

  greet(text, now) {
    this.sequence(
      pick([
        [35, [['excited', 1800], ['happy', 800]]],
        [30, [['happy', 2400]]],
        [20, [['wink', 800], ['happy', 1600]]],
        [15, [['love', 2200]]],
      ]),
      now,
    );
    this.eyes.bounce(0.7);
    this.eyes.say(text, 2600);
    this.sound('greet');
    this.lastActivityAt = now;
  }

  sound(name) {
    if (this.onSound && performance.now() >= this.quietUntil) this.onSound(name);
  }

  // ---------------------------------------------------------------------
  // Toques, caricias y zarandeos

  onTouch(now) {
    this.taps = this.taps.filter((t) => now - t < 3000);
    this.taps.push(now);
    const quick = this.taps.filter((t) => now - t < 1500).length;

    if (this.mood === 'sleeping' || this.mood === 'sleepy') {
      // Le has despertado: primero susto y luego un poco de mal humor
      this.sequence([['surprised', 600], ['annoyed', 1100]], now);
      this.sound('wake');
    } else if (now < this.angryUntil) {
      // Sigues dándole: sigue enfadado
      this.sequence([['angry', 1500], ['annoyed', 900]], now);
      this.angryUntil = now + 1500;
      this.sound('angry');
    } else if (this.taps.length >= 8) {
      this.sequence([['angry', 2200], ['annoyed', 900]], now);
      this.eyes.say('¡Eh! ¡Para ya!', 1800);
      this.angryUntil = now + 2200;
      this.taps = [];
      this.sound('angry');
    } else if (quick >= 3) {
      this.sequence([['love', 2200]], now);
      if (quick === 3) this.sound('love');
    } else {
      this.sound('touch');
      this.sequence(
        pick([
          [45, [['happy', 1400]]],
          [30, [['excited', 1200]]],
          [25, [['wink', 800], ['happy', 600]]],
        ]),
        now,
      );
    }
    this.eyes.bounce(1);
    this.lastActivityAt = now;
  }

  // Dedo apoyado un rato en la pantalla = caricia
  onPet(active, now) {
    if (active === this.petting) return;
    this.petting = active;
    this.steps = null;
    if (!active) this.sequence([['happy', 1200]], now);
    this.lastActivityAt = now;
  }

  // Aceleración fuerte del móvil (le cogen o le zarandean)
  onShake(now) {
    if (!this.shake.active) {
      this.shake.active = true;
      this.shake.since = now;
      this.sound('scared');
    }
    this.shake.lastAt = now;
    this.lastActivityAt = now;
  }

  // Conversación con la IA: 'listening' (escucha), 'thinking' (espera la
  // respuesta), 'speaking' (habla con la expresión que eligió la IA) o null
  setTalk(state, expr, now) {
    const prev = this.talk ? this.talk.state : null;
    if (prev !== state) {
      if (prev === 'listening') this.unprop('ear');
      if (prev === 'thinking') this.unprop('thought');
      if (state === 'listening') this.prop('ear', null); // oreja mientras escucha
      if (state === 'thinking') this.prop('thought', null); // bocadillo mientras piensa
    }
    this.talk = state ? { state, expr: expr || 'happy' } : null;
    if (state) this.steps = null; // al acabar se respeta lo que venga después (p. ej. tristeza si falló)
    this.lastActivityAt = now;
  }

  // Gestos con objetos: 'kiss' (lanza un beso), 'sniff' (olfatea), o cualquier
  // objeto de props.js ('question', 'notes', 'hearts'…). Acepta los nombres en
  // español que usa la IA ('beso', 'oler'…).
  gesture(name, now) {
    const g = GESTURE_NAMES[name] || name;
    if (g === 'kiss') {
      if (!this.talk) this.sequence([['content', 1700]], now); // ojos cerrados, como al dar un beso
      this.suppressPropsUntil = now + 1800;
      this.prop('kiss');
      this.sound('kiss');
    } else if (g === 'sniff') {
      if (!this.talk) {
        this.sequence([['focused', 1900]], now);
        this.eyes.setGaze(rand(-0.25, 0.25), 0.4); // mira hacia abajo, donde huele
        this.eyes.gazeSpeed = 6;
        this.nextLookAt = now + 1900;
      }
      this.suppressPropsUntil = now + 2000;
      this.prop('nose');
      this.sound('sniff');
    } else if (PROP_NAMES.includes(g)) {
      this.prop(g, PROP_DURATIONS[g] ?? 2500); // la oreja y el bocadillo, solo un rato
    } else {
      return false;
    }
    this.lastActivityAt = now;
    return true;
  }

  prop(name, ms, delay = 0) {
    if (this.eyes.showProp) this.eyes.showProp(name, ms, delay);
  }

  unprop(name) {
    if (this.eyes.hideProp) this.eyes.hideProp(name);
  }

  // Fuerza una expresión durante un rato (botones del panel)
  force(expr, now, ms = 3500) {
    this.forced = { expr, until: now + ms };
    this.lastActivityAt = now;
  }

  sequence(list, now) {
    let t = now;
    this.steps = list.map(([expr, ms]) => {
      const step = { expr, from: t, until: t + ms };
      t += ms;
      return step;
    });
  }

  // ---------------------------------------------------------------------

  update(dt, now) {
    // Cosas pendientes (frases que van después de un gesto…)
    if (this.later.length) {
      const due = this.later.filter((x) => now >= x.at);
      this.later = this.later.filter((x) => now < x.at);
      for (const x of due) x.fn(now);
    }

    // ¿Se ha ido la cara?
    if (this.faceVisible && now - this.lastFaceAt > LOST_AFTER_MS) {
      const id = this.identity;
      if (id.status === 'known' && id.person && now - id.knownSince > GOODBYE_MIN_KNOWN_MS) {
        this.goodbye = { name: id.person.name, at: this.lastFaceAt };
      }
      this.faceVisible = false;
      this.identity = newIdentity(); // la próxima cara puede ser otra persona
      // Empieza a buscar: primero gira hacia donde se fue la cara...
      const g = this.eyes.gazeTarget;
      const dir = g.x < 0 ? -1 : 1;
      this.eyes.setGaze(dir, g.y * 0.5);
      this.eyes.gazeSpeed = 7;
      // ...y luego barre de un lado a otro, cada vez un poco menos
      this.scan = [-dir, dir * 0.85, -dir * 0.85, dir * 0.6, -dir * 0.6, 0];
      this.searchUntil = now + SEARCH_MS;
      this.nextLookAt = now + 1100;
    }

    // Si no vuelve, se despide con pena
    if (this.goodbye && !this.faceVisible && now - this.goodbye.at > GOODBYE_AFTER_MS) {
      this.sequence([['sad', 2200]], now);
      this.eyes.say(`¡Adiós, ${this.goodbye.name}!`, 1800);
      this.sound('bye');
      this.goodbye = null;
    }

    // ¿Ha terminado el zarandeo?
    let shaking = false;
    if (this.shake.active) {
      if (now - this.shake.lastAt > 500) {
        this.shake.active = false;
        const lasted = this.shake.lastAt - this.shake.since;
        this.sequence(lasted > 600 ? [['dizzy', 2600], ['annoyed', 900]] : [['surprised', 600]], now);
        if (lasted > 600) this.sound('dizzy');
      } else {
        shaking = now - this.shake.since > 150;
      }
    }

    // Modo espejo: los ojos copian tu cara y no hace nada más
    if (this.mirrorActive(now)) {
      const m = this.mirror.params;
      this.lastActivityAt = now;
      this.eyes.blinkEnabled = false; // parpadea cuando parpadeas tú
      if (this.eyes.setCustom) {
        this.eyes.setCustom({ l: m.l, r: m.r });
        this.eyes.setMouth(m.mouth);
      }
      this.eyes.setGaze(m.gaze.x, m.gaze.y);
      this.eyes.gazeSpeed = 14;
      this.eyes.zzz = false;
      this.eyes.talking = false;
      this.mood = 'mirror';
      return;
    }
    if (this.eyes.custom) {
      this.eyes.setCustom(null);
      this.eyes.setMouth(null);
    }

    // 1. Expresión de fondo según la situación
    let expr = 'neutral';
    const idleFor = now - this.lastActivityAt;
    if (!this.faceVisible) {
      if (idleFor > SLEEP_AFTER_MS) expr = 'sleeping';
      else if (idleFor > SLEEPY_AFTER_MS) expr = 'sleepy';
      else if (idleFor > BORED_AFTER_MS) expr = 'bored';
      else if (now < this.searchUntil) expr = 'focused'; // buscando: ojos entornados
    } else if (this.face.w > CLOSE_FACE_WIDTH) {
      expr = 'happy';
    } else if (this.face.w < FAR_FACE_WIDTH) {
      expr = 'focused';
    } else if (this.identity.status === 'unknown') {
      expr = 'curious';
    }
    if (this.faceVisible) {
      // Tu ánimo se le contagia un poco
      const echo = { happy: 'happy', sad: 'sad', angry: 'annoyed', surprised: 'surprised', disgusted: 'suspicious' };
      if (echo[this.userMood]) expr = echo[this.userMood];
    }

    // 2. Encima: secuencias, caricias, zarandeos y lo forzado desde el panel
    if (this.steps) {
      const step = this.steps.find((s) => now >= s.from && now < s.until);
      if (step) expr = step.expr;
      else if (now >= this.steps[this.steps.length - 1].until) this.steps = null;
    }
    if (this.petting) expr = 'content';
    if (this.talk) {
      this.lastActivityAt = now; // hablando no se duerme
      if (this.talk.state === 'listening') expr = 'curious';
      else if (this.talk.state === 'thinking') expr = 'focused';
      else expr = this.talk.expr;
    }
    if (shaking) expr = 'scared';
    if (this.forced) {
      if (now < this.forced.until) expr = this.forced.expr;
      else this.forced = null;
    }

    // 3. Microgestos de vez en cuando, para que parezca vivo
    const awake = expr !== 'sleeping' && expr !== 'sleepy';
    if (now >= this.nextQuirkAt) {
      if (awake && !this.steps && !this.forced && !this.petting && !shaking && !this.talk) this.quirk(now);
      this.nextQuirkAt = now + rand(12000, 30000);
    }

    if (expr === 'sleeping' && this.mood !== 'sleeping') this.sound('sleep');
    if (expr !== this.mood && MOOD_PROPS[expr] && now >= this.suppressPropsUntil) this.prop(MOOD_PROPS[expr]);
    this.mood = expr;
    this.eyes.setExpression(expr);
    this.eyes.zzz = expr === 'sleeping';
    this.eyes.blinkEnabled = expr !== 'sleeping' && expr !== 'dizzy';
    this.eyes.blinkDur = expr === 'sleepy' || expr === 'bored' ? 380 : 190;
    this.eyes.talking = !!this.talk && this.talk.state === 'speaking';

    this.updateGaze(expr, now);
  }

  quirk(now) {
    let choice;
    if (this.faceVisible) {
      const known = this.identity.status === 'known';
      choice = known
        ? pick([[30, [['wink', 700]]], [25, [['happy', 1200]]], [15, [['love', 1300]]], [20, 'kiss'], [10, [['curious', 1400]]]])
        : pick([[35, 'curious?'], [25, [['suspicious', 1500]]], [40, 'sniff']]); // a un desconocido, lo huele
    } else {
      choice = pick([[45, 'sniff'], [35, 'glance-curious'], [20, 'glance-suspicious']]);
    }

    if (Array.isArray(choice)) {
      this.sequence(choice, now);
    } else if (choice === 'curious?') {
      this.sequence([['curious', 1400]], now);
      this.prop('question');
    } else if (choice.startsWith('glance-')) {
      // Sin nadie: echa un vistazo de reojo, con cara de curiosidad o desconfianza
      this.sequence([[choice.slice(7), 1500]], now);
      this.eyes.setGaze(Math.random() < 0.5 ? -0.85 : 0.85, rand(-0.1, 0.1));
      this.eyes.gazeSpeed = 10;
      this.nextLookAt = now + 1600;
    } else {
      this.gesture(choice, now);
    }
  }

  updateGaze(expr, now) {
    // Pensando la respuesta: mira hacia arriba, a un lado, como quien piensa
    if (this.talk && this.talk.state === 'thinking') {
      this.eyes.setGaze(0.55, -0.6);
      this.eyes.gazeSpeed = 6;
      return;
    }

    // Mirando un objeto (o hacia arriba, si señalas)
    if (this.look && now < this.look.until) {
      const s = this.settings;
      let fx = this.look.x - 0.5;
      let fy = this.look.y - 0.5;
      if (!this.look.screen) {
        if (s.mirrorX) fx = -fx;
        if (s.mirrorY) fy = -fy;
      }
      this.eyes.setGaze((fx * 2 + s.offsetX) * s.gain, (fy * 2 + s.offsetY) * s.gain);
      this.eyes.gazeSpeed = 9;
      return;
    }

    if (this.faceVisible && this.face) {
      // Pequeños movimientos sueltos, como hacen los ojos de verdad
      if (now >= this.nextJitterAt) {
        this.jitter = { x: rand(-0.05, 0.05), y: rand(-0.04, 0.04) };
        this.nextJitterAt = now + rand(500, 1400);
      }
      const s = this.settings;
      let fx = this.face.x - 0.5;
      let fy = this.face.y - 0.5;
      if (s.mirrorX) fx = -fx;
      if (s.mirrorY) fy = -fy;
      this.eyes.setGaze(
        (fx * 2 + s.offsetX) * s.gain + this.jitter.x,
        (fy * 2 + s.offsetY) * s.gain + this.jitter.y,
      );
      this.eyes.gazeSpeed = 10;
      return;
    }

    if (expr === 'sleeping') {
      this.eyes.setGaze(0, 0.15);
      this.eyes.gazeSpeed = 2;
      return;
    }
    if (expr === 'dizzy' || now < this.nextLookAt) return;

    if (now < this.searchUntil && this.scan && this.scan.length) {
      // Buscando la cara que se ha ido: barrido de lado a lado, girando la "cabeza"
      this.eyes.setGaze(this.scan.shift(), 0);
      this.eyes.gazeSpeed = 7;
      this.nextLookAt = now + 950;
    } else if (expr === 'bored') {
      // Aburrido: mira hacia abajo, despacio
      this.eyes.setGaze(rand(-0.8, 0.8), rand(0.15, 0.5));
      this.eyes.gazeSpeed = 3;
      this.nextLookAt = now + rand(3000, 6000);
    } else {
      // Nadie delante: mira alrededor de vez en cuando
      const sleepy = expr === 'sleepy';
      const center = Math.random() < 0.3;
      this.eyes.setGaze(center ? 0 : rand(-0.7, 0.7), center ? 0 : rand(-0.45, 0.45));
      this.eyes.gazeSpeed = sleepy ? 4 : 16;
      this.nextLookAt = now + (sleepy ? rand(2500, 5000) : rand(900, 3200));
    }
  }
}
