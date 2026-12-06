// Objetos que ve el robot (los 80 tipos del conjunto COCO que reconoce
// EfficientDet): su nombre en español, qué decir de ellos y un "vigilante"
// que avisa cuando aparece algo nuevo y lo sigue mientras se mueve.

// nombre: [español, género (m/f, plural mp/fp), grupo]
const NAMES = {
  person: ['persona', 'f', 'ignore'],
  bicycle: ['bicicleta', 'f', 'vehicle'],
  car: ['coche', 'm', 'vehicle'],
  motorcycle: ['moto', 'f', 'vehicle'],
  airplane: ['avión', 'm', 'vehicle'],
  bus: ['autobús', 'm', 'vehicle'],
  train: ['tren', 'm', 'vehicle'],
  truck: ['camión', 'm', 'vehicle'],
  boat: ['barco', 'm', 'vehicle'],
  'traffic light': ['semáforo', 'm', 'thing'],
  'fire hydrant': ['boca de incendios', 'f', 'thing'],
  'stop sign': ['señal de stop', 'f', 'thing'],
  'parking meter': ['parquímetro', 'm', 'thing'],
  bench: ['banco', 'm', 'ignore'],
  bird: ['pájaro', 'm', 'animal'],
  cat: ['gato', 'm', 'animal'],
  dog: ['perro', 'm', 'animal'],
  horse: ['caballo', 'm', 'animal'],
  sheep: ['oveja', 'f', 'animal'],
  cow: ['vaca', 'f', 'animal'],
  elephant: ['elefante', 'm', 'animal'],
  bear: ['oso', 'm', 'animal'],
  zebra: ['cebra', 'f', 'animal'],
  giraffe: ['jirafa', 'f', 'animal'],
  backpack: ['mochila', 'f', 'thing'],
  umbrella: ['paraguas', 'm', 'thing'],
  handbag: ['bolso', 'm', 'thing'],
  tie: ['corbata', 'f', 'thing'],
  suitcase: ['maleta', 'f', 'thing'],
  frisbee: ['frisbi', 'm', 'toy'],
  skis: ['esquís', 'mp', 'toy'],
  snowboard: ['tabla de snowboard', 'f', 'toy'],
  'sports ball': ['pelota', 'f', 'toy'],
  kite: ['cometa', 'f', 'toy'],
  'baseball bat': ['bate', 'm', 'toy'],
  'baseball glove': ['guante de béisbol', 'm', 'toy'],
  skateboard: ['monopatín', 'm', 'toy'],
  surfboard: ['tabla de surf', 'f', 'toy'],
  'tennis racket': ['raqueta', 'f', 'toy'],
  bottle: ['botella', 'f', 'drink'],
  'wine glass': ['copa', 'f', 'drink'],
  cup: ['taza', 'f', 'drink'],
  fork: ['tenedor', 'm', 'utensil'],
  knife: ['cuchillo', 'm', 'danger'],
  spoon: ['cuchara', 'f', 'utensil'],
  bowl: ['cuenco', 'm', 'utensil'],
  banana: ['plátano', 'm', 'food'],
  apple: ['manzana', 'f', 'food'],
  sandwich: ['sándwich', 'm', 'food'],
  orange: ['naranja', 'f', 'food'],
  broccoli: ['brócoli', 'm', 'food'],
  carrot: ['zanahoria', 'f', 'food'],
  'hot dog': ['perrito caliente', 'm', 'food'],
  pizza: ['pizza', 'f', 'food'],
  donut: ['dónut', 'm', 'food'],
  cake: ['pastel', 'm', 'food'],
  chair: ['silla', 'f', 'ignore'],
  couch: ['sofá', 'm', 'ignore'],
  'potted plant': ['planta', 'f', 'ignore'],
  bed: ['cama', 'f', 'ignore'],
  'dining table': ['mesa', 'f', 'ignore'],
  toilet: ['váter', 'm', 'ignore'],
  tv: ['tele', 'f', 'ignore'],
  laptop: ['portátil', 'm', 'tech'],
  mouse: ['ratón', 'm', 'tech'],
  remote: ['mando', 'm', 'tech'],
  keyboard: ['teclado', 'm', 'tech'],
  'cell phone': ['móvil', 'm', 'tech'],
  microwave: ['microondas', 'm', 'ignore'],
  oven: ['horno', 'm', 'ignore'],
  toaster: ['tostadora', 'f', 'thing'],
  sink: ['fregadero', 'm', 'ignore'],
  refrigerator: ['nevera', 'f', 'ignore'],
  book: ['libro', 'm', 'book'],
  clock: ['reloj', 'm', 'thing'],
  vase: ['jarrón', 'm', 'thing'],
  scissors: ['tijeras', 'fp', 'danger'],
  'teddy bear': ['osito de peluche', 'm', 'cuddly'],
  'hair drier': ['secador', 'm', 'thing'],
  toothbrush: ['cepillo de dientes', 'm', 'thing'],
};

// Comida, bebida y cubiertos: sirven para saber si estás comiendo o bebiendo
export const FOOD = new Set(Object.keys(NAMES).filter((k) => NAMES[k][2] === 'food'));
export const DRINKS = new Set(Object.keys(NAMES).filter((k) => NAMES[k][2] === 'drink'));
export const UTENSILS = new Set(['fork', 'spoon', 'knife', 'bowl']);

const ARTICLES = {
  un: { m: 'un', f: 'una', mp: 'unos', fp: 'unas' },
  el: { m: 'el', f: 'la', mp: 'los', fp: 'las' },
  ese: { m: 'ese', f: 'esa', mp: 'esos', fp: 'esas' },
};

// Expresión de los ojos y gesto según el grupo
const GROUP_REACTION = {
  food: { expression: 'love', gesture: 'sniff' },
  drink: { expression: 'happy' },
  utensil: { expression: 'curious' },
  animal: { expression: 'love', gesture: 'hearts' },
  toy: { expression: 'excited', gesture: 'stars' },
  cuddly: { expression: 'love', gesture: 'hearts' },
  tech: { expression: 'curious' },
  book: { expression: 'focused' },
  vehicle: { expression: 'excited' },
  danger: { expression: 'scared', gesture: 'sweat' },
  thing: { expression: 'curious', gesture: 'exclaim' },
};

// Frases: {un} = "una manzana", {el} = "la manzana", {ese} = "esa manzana"
const GROUP_PHRASES = {
  food: ['¡Mmm, {un}! ¿Me das?', '¡Qué buena pinta tiene {ese}!', '¡{un}! Yo solo como electricidad.'],
  drink: ['¿Qué hay en {ese}?', '¡{un}! ¡Salud!'],
  utensil: ['¿Vamos a comer? Veo {un}.', '¡{un}! ¿Qué hay de comer?'],
  animal: ['¡{un}! ¡Hola, amigo!', '¡Qué bonito {ese}!'],
  toy: ['¿Jugamos con {el}?', '¡{un}! ¡Me encanta!'],
  cuddly: ['¡Qué {nombre} más mono!', '¡{un}! ¿Me lo prestas?'],
  tech: ['¡{un}! ¿Somos primos?', '¡{un}! Ahí dentro vive alguien como yo.'],
  book: ['¿Qué lees? ¿Me lo cuentas?', '¡{un}! ¿De qué va?'],
  vehicle: ['¡{un}! ¡Brum, brum!', '¡Qué chulo {ese}!'],
  danger: ['¡Cuidado con {el}!', '¡Uy, {un}! Con cuidado, ¿eh?'],
  thing: ['¡Oh, {un}!', '¿Eso es {un}? ¡Qué interesante!'],
};

// Algunos objetos tienen frases propias
const SPECIAL_PHRASES = {
  'cell phone': ['¿Me haces una foto?', '¡Un móvil! ¿Somos primos?'],
  mouse: ['¡Un ratón! Ah, no, que es del ordenador.'],
  toothbrush: ['¿Te vas a lavar los dientes?'],
  umbrella: ['¿Va a llover?'],
  clock: ['¿Ya es tan tarde?'],
  cake: ['¿Es mi cumpleaños?', '¡Un pastel! ¿Lo celebramos?'],
  'sports ball': ['¿Jugamos a la pelota?', '¡Una pelota! ¡Pásamela!'],
  'hair drier': ['¡No me seques, que me apago!'],
  remote: ['¿Ponemos dibujos?'],
  cat: ['¡Un gato! Miau.'],
  dog: ['¡Un perro! ¡Guau!'],
};

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function objectInfo(name) {
  const [es, gender, group] = NAMES[name] || [name, 'm', 'thing'];
  return { name, es, gender, group };
}

// "una manzana", "la manzana", "esa manzana"
export function withArticle(name, kind = 'un') {
  const { es, gender } = objectInfo(name);
  return `${ARTICLES[kind][gender]} ${es}`;
}

export function isInteresting(name) {
  return objectInfo(name).group !== 'ignore';
}

export function fillPhrase(template, name) {
  const { es } = objectInfo(name);
  const text = template
    .replace('{un}', withArticle(name, 'un'))
    .replace('{el}', withArticle(name, 'el'))
    .replace('{ese}', withArticle(name, 'ese'))
    .replace('{nombre}', es);
  // Mayúscula al principio, también tras "¡" o "¿"
  return text.replace(/^([¡¿]?)(\p{L})/u, (m, p, c) => p + c.toUpperCase());
}

// Qué dice y cómo reacciona al ver un objeto (sin IA)
export function reactionFor(name, random = Math.random) {
  const info = objectInfo(name);
  const phrases = SPECIAL_PHRASES[name] || GROUP_PHRASES[info.group] || GROUP_PHRASES.thing;
  const template = phrases[Math.floor(random() * phrases.length)];
  const r = GROUP_REACTION[info.group] || GROUP_REACTION.thing;
  return { say: capitalize(fillPhrase(template, name)), expression: r.expression, gesture: r.gesture || null };
}

// --- Vigilante de objetos ----------------------------------------------------

const MIN_SCORE = 0.5;        // para dar por visto un objeto nuevo
const KEEP_SCORE = 0.35;      // para seguir considerándolo presente
const CONFIRM = 2;            // detecciones seguidas antes de avisar
const FORGET_MS = 45000;      // si no se ve en este tiempo, vuelve a ser "nuevo"
const WARMUP_MS = 4000;       // lo que se ve al arrancar es el decorado: no se comenta
const FOCUS_MS = 4000;        // cuánto rato lo mira al aparecer
const FOCUS_MAX_MS = 10000;   // máximo, aunque lo sigas moviendo
const LOST_MS = 1500;         // si deja de verlo este tiempo, deja de mirarlo

const center = (o) => ({ x: o.x + o.w / 2, y: o.y + o.h / 2 });

export class ObjectWatcher {
  constructor() {
    this.reset();
  }

  reset(now = 0) {
    this.seen = new Map(); // nombre → { lastAt, streak, announced }
    this.startedAt = now;
    this.focus = null;     // { name, x, y, w, h, since, until, lastSeen }
  }

  // objects: [{ name, score, x, y, w, h }] normalizados. Devuelve el objeto
  // nuevo que merece un comentario, o null.
  update(objects, now) {
    if (!this.startedAt) this.startedAt = now;
    const present = new Set();
    let announce = null;
    for (const o of objects) {
      if (!isInteresting(o.name) || o.score < KEEP_SCORE) continue;
      if (present.has(o.name)) continue; // del mismo tipo, solo el más seguro (vienen ordenados)
      present.add(o.name);
      let s = this.seen.get(o.name);
      if (!s || now - s.lastAt > FORGET_MS) {
        s = { lastAt: now, streak: 0, announced: now - this.startedAt < WARMUP_MS };
        this.seen.set(o.name, s);
      }
      s.lastAt = now;
      s.streak = o.score >= MIN_SCORE || s.streak > 0 ? s.streak + 1 : 0;
      if (!s.announced && s.streak >= CONFIRM) {
        s.announced = true;
        if (!announce || o.score > announce.score) announce = o;
      }
    }
    for (const [name, s] of this.seen) if (!present.has(name)) s.streak = 0;

    // Seguir con la mirada al objeto del que se está hablando
    if (this.focus && (now > this.focus.until || now - this.focus.lastSeen > LOST_MS)) this.focus = null;
    if (announce) {
      this.focus = { ...announce, since: now, until: now + FOCUS_MS, lastSeen: now };
    } else if (this.focus) {
      const same = objects
        .filter((o) => o.name === this.focus.name && o.score >= KEEP_SCORE)
        .sort((a, b) => {
          const ca = center(a);
          const cb = center(b);
          const cf = center(this.focus);
          return Math.hypot(ca.x - cf.x, ca.y - cf.y) - Math.hypot(cb.x - cf.x, cb.y - cf.y);
        })[0];
      if (same) {
        const moved = Math.hypot(center(same).x - center(this.focus).x, center(same).y - center(this.focus).y);
        // Si lo mueves, lo sigue mirando un rato más (con un poco de margen
        // para que no se corte entre una lectura y la siguiente)
        const until = moved > 0.04 ? Math.min(this.focus.since + FOCUS_MAX_MS, now + FOCUS_MS / 2) : this.focus.until;
        this.focus = { ...this.focus, x: same.x, y: same.y, w: same.w, h: same.h, score: same.score, until: Math.max(this.focus.until, until), lastSeen: now };
      }
    }
    if (this.focus && (now > this.focus.until || now - this.focus.lastSeen > LOST_MS)) this.focus = null;
    return announce;
  }

  // Punto al que mirar (normalizado 0..1), o null
  focusPoint(now) {
    if (!this.focus || now > this.focus.until) return null;
    return center(this.focus);
  }

  // Lista legible de lo que ve ahora, para la IA y el panel
  describe(objects) {
    const names = [];
    for (const o of objects) {
      if (o.score < MIN_SCORE || !isInteresting(o.name)) continue;
      const n = withArticle(o.name, 'un');
      if (!names.includes(n)) names.push(n);
    }
    return names;
  }
}
