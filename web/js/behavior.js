// "Cerebro" del robot: decide qué expresión poner y hacia dónde mirar
// según lo que ve la cámara, a quién reconoce y si le tocas la pantalla.

const LOST_AFTER_MS = 700;       // sin ver la cara este tiempo = la ha perdido
const GREET_AFTER_MS = 4000;     // si vuelves tras este tiempo, te saluda
const SLEEPY_AFTER_MS = 30000;   // sin nadie delante: le entra sueño...
const SLEEP_AFTER_MS = 75000;    // ...y acaba durmiéndose
const CLOSE_FACE_WIDTH = 0.42;   // cara muy cerca (fracción del ancho de imagen)

// Reconocimiento
const MIN_FACE_WIDTH = 0.1;      // caras más pequeñas no se intentan reconocer
const CHECK_EVERY_MS = 700;      // mientras no sabe quién eres
const RECHECK_EVERY_MS = 15000;  // cuando ya sabe quién eres, por si cambia la persona
const UNKNOWN_AFTER = 3;         // intentos sin parecido antes de darte por desconocido
const MAX_UNKNOWN_SAMPLES = 6;

const rand = (min, max) => min + Math.random() * (max - min);

export const MOOD_LABELS = {
  neutral: 'normal',
  happy: 'feliz',
  sad: 'triste',
  angry: 'enfadado',
  surprised: 'sorprendido',
  sleepy: 'con sueño',
  sleeping: 'dormido',
};

const newIdentity = () => ({
  status: 'none', // none | checking | known | unknown
  person: null,
  distance: null,
  unknownSamples: [],
  lastAttemptAt: -Infinity,
});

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
    this.onUnknown = null;     // callback(samples) cuando confirma un desconocido
  }

  // Resultado de cada detección de la cámara
  onFace(result, now) {
    if (!result || !result.found) return;
    const wasVisible = this.faceVisible;
    const absentFor = now - this.lastFaceAt;

    this.face = result;
    this.faceVisible = true;
    this.lastFaceAt = now;

    if (!wasVisible) {
      if (this.mood === 'sleeping' || this.mood === 'sleepy') {
        this.sequence([['surprised', 700], ['happy', 1600]], now);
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
    if (id.status === 'known') return now - id.lastAttemptAt > RECHECK_EVERY_MS;
    if (id.status === 'unknown' && id.unknownSamples.length >= MAX_UNKNOWN_SAMPLES) {
      return now - id.lastAttemptAt > RECHECK_EVERY_MS;
    }
    return now - id.lastAttemptAt > CHECK_EVERY_MS;
  }

  markAttempt(now) {
    this.identity.lastAttemptAt = now;
  }

  // match: { person, distance } de People.match()
  onDescriptor(descriptor, match, now) {
    const id = this.identity;
    if (match.person) {
      const isNew = id.status !== 'known' || !id.person || id.person.id !== match.person.id;
      id.status = 'known';
      id.person = match.person;
      id.distance = match.distance;
      if (isNew) this.greet(`¡Hola, ${match.person.name}!`, now);
      return;
    }

    if (id.status === 'known') return; // un intento fallido no te convierte en desconocido
    id.distance = match.distance;
    if (id.unknownSamples.length < MAX_UNKNOWN_SAMPLES) id.unknownSamples.push(descriptor);
    if (id.status !== 'unknown' && id.unknownSamples.length >= UNKNOWN_AFTER) {
      id.status = 'unknown';
      this.sequence([['surprised', 500]], now);
      if (this.onUnknown) this.onUnknown(id.unknownSamples);
    } else if (id.status === 'none') {
      id.status = 'checking';
    }
  }

  // Cuando alguien acaba de decir su nombre en el formulario
  setKnown(person, now, text) {
    this.identity.status = 'known';
    this.identity.person = person;
    this.identity.lastAttemptAt = now;
    this.greet(text || `¡Hola, ${person.name}!`, now);
  }

  greet(text, now) {
    this.sequence([['happy', 2400]], now);
    this.eyes.bounce(0.7);
    this.eyes.say(text, 2600);
    this.lastActivityAt = now;
  }

  // ---------------------------------------------------------------------

  // Toque en la pantalla
  onTouch(now) {
    if (this.mood === 'sleeping' || this.mood === 'sleepy') {
      this.sequence([['surprised', 600], ['happy', 1200]], now);
    } else {
      this.sequence([['happy', 1400]], now);
    }
    this.eyes.bounce(1);
    this.lastActivityAt = now;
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

  update(dt, now) {
    if (this.faceVisible && now - this.lastFaceAt > LOST_AFTER_MS) {
      this.faceVisible = false;
      this.identity = newIdentity(); // la próxima cara puede ser otra persona
    }

    // 1. ¿Qué expresión toca?
    let expr = 'neutral';
    const idleFor = now - this.lastActivityAt;
    if (!this.faceVisible) {
      if (idleFor > SLEEP_AFTER_MS) expr = 'sleeping';
      else if (idleFor > SLEEPY_AFTER_MS) expr = 'sleepy';
    } else if (this.face && this.face.w > CLOSE_FACE_WIDTH) {
      expr = 'happy';
    }

    if (this.steps) {
      const step = this.steps.find((s) => now >= s.from && now < s.until);
      if (step) expr = step.expr;
      else if (now >= this.steps[this.steps.length - 1].until) this.steps = null;
    }

    if (this.forced) {
      if (now < this.forced.until) expr = this.forced.expr;
      else this.forced = null;
    }

    this.mood = expr;
    this.eyes.setExpression(expr);
    this.eyes.zzz = expr === 'sleeping';
    this.eyes.blinkEnabled = expr !== 'sleeping';
    this.eyes.blinkDur = expr === 'sleepy' ? 380 : 190;

    // 2. ¿Hacia dónde mira?
    if (this.faceVisible && this.face) {
      const s = this.settings;
      let fx = this.face.x - 0.5;
      let fy = this.face.y - 0.5;
      if (s.mirrorX) fx = -fx;
      if (s.mirrorY) fy = -fy;
      this.eyes.setGaze((fx * 2 + s.offsetX) * s.gain, (fy * 2 + s.offsetY) * s.gain);
      this.eyes.gazeSpeed = 10;
    } else if (expr === 'sleeping') {
      this.eyes.setGaze(0, 0.15);
      this.eyes.gazeSpeed = 2;
    } else if (now >= this.nextLookAt) {
      // Nadie delante: mira alrededor de vez en cuando
      const sleepy = expr === 'sleepy';
      const center = Math.random() < 0.3;
      this.eyes.setGaze(center ? 0 : rand(-0.7, 0.7), center ? 0 : rand(-0.45, 0.45));
      this.eyes.gazeSpeed = sleepy ? 4 : 16;
      this.nextLookAt = now + (sleepy ? rand(2500, 5000) : rand(900, 3200));
    }
  }
}
