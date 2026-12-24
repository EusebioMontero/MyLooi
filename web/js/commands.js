// Órdenes por voz que el robot hace él mismo, sin preguntar a la IA:
// «hazme una foto», «enséñame la última foto», «modo espejo», «sube el volumen»…
//
// Para añadir una acción nueva:
//   1. una regla en RULES (cómo se pide),
//   2. si también puede pedirla la IA, una línea en AI_ACTIONS,
//   3. qué hacer, en runCommand (main.js).
//
// Las frases se comparan enteras desde el principio, para que «ayer hice una
// foto» o «no me hagas una foto» no cuenten como órdenes.

// "¡Hazme una FOTO, por favor!" → "hazme una foto por favor"
export function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const POLITE = ['por favor', 'porfa', 'porfi', 'porfavor', 'oye', 'hola', 'eh', 'venga', 'vale', 'bueno', 'anda', 'ahora', 'robot', 'mylooi', 'looi'];

// Quita saludos, «por favor» y el nombre del robot del principio y del final
function strip(text, names) {
  const words = [...POLITE, ...names.map(normalizeText).filter(Boolean)];
  let t = text;
  for (let changed = true; changed; ) {
    changed = false;
    for (const w of words) {
      if (t.startsWith(`${w} `)) {
        t = t.slice(w.length + 1);
        changed = true;
      }
      if (t.endsWith(` ${w}`)) {
        t = t.slice(0, -w.length - 1);
        changed = true;
      }
    }
  }
  return t;
}

// «¿me puedes…», «¿podrías…», «quiero que me…», «vamos a…»
const ASK = '(?:(?:me |nos )?(?:puedes |podrias |quieres )|quiero que |vamos a )?(?:me |nos |le |les )?';
const WHO = '(?:me|nos|le|les)?';
const SHOOT = `(?:(?:haz|saca|toma|echa|tira)${WHO}|(?:hacer|sacar|tomar|echar|tirar)${WHO}|haces|sacas|tomas|echas|tiras|hagas|saques|tomes|eches|tires|hacemos|sacamos|hagamos|hagamonos)`;
const PHOTO = '(?:foto|fotos|fotito|fotografia|selfie|selfi)';
const VOLUME = '(?:el |la |tu )?(?:volumen|voz|sonido)';

const RULES = [
  [new RegExp(`^${ASK}${SHOOT} (?:una |otra |la |un |otro |unas )?${PHOTO}\\b`), () => ({ type: 'photo' })],
  [new RegExp(`^(?:quiero |queremos )?(?:una |otra |un |otro )?(?:foto|fotito|selfie|selfi)$`), () => ({ type: 'photo' })],

  [new RegExp(`^${ASK}(?:ensena|ensename|ensenanos|ensenar|ensenarme|ensenas|muestra|muestrame|muestranos|mostrar|mostrarme|abre|quiero ver|queremos ver|a ver|ver) (?:la |las |mi |mis |nuestra |tus )?(?:ultima |ultimas )?fotos?(?: que (?:me |nos )?has (?:hecho|sacado))?$`),
    () => ({ type: 'showPhoto' })],

  [/^(?:desactiva|quita|apaga|para|termina|sal del|deja) (?:el )?(?:modo )?espejo$|^deja de (?:imitarme|copiarme)$/, () => ({ type: 'mirror', on: false })],
  [/^(?:(?:activa|pon|ponte en|enciende|inicia|empieza) (?:el )?)?modo espejo$|^(?:imitame|copiame)$/, () => ({ type: 'mirror', on: true })],

  [new RegExp(`^(?:(?:sube|baja|pon) )?${VOLUME} (?:a |al )(\\d{1,3})(?: por ciento)?$`), (m) => ({ type: 'volume', to: Math.min(100, Number(m[1])) / 100 })],
  [new RegExp(`^(?:sube |pon )?${VOLUME} al maximo$`), () => ({ type: 'volume', to: 1 })],
  [new RegExp(`^${ASK}(?:sube|subir|subes|aumenta) ${VOLUME}(?: un poco| mas)?$|^${ASK}(?:habla|hablar) mas (?:alto|fuerte)$`), () => ({ type: 'volume', by: 0.2 })],
  [new RegExp(`^${ASK}(?:baja|bajar|bajas) ${VOLUME}(?: un poco| mas)?$|^${ASK}(?:habla|hablar) mas (?:bajo|bajito|flojo)$`), () => ({ type: 'volume', by: -0.2 })],
  [/^(?:quita|apaga) el (?:sonido|volumen)$|^silencio$/, () => ({ type: 'volume', to: 0 })],
  [/^(?:pon|activa|enciende) el sonido$/, () => ({ type: 'volume', to: 0.8 })],
];

// Texto de una orden → { type, … }, o null si no es ninguna (entonces, a la IA).
// names: otros nombres del robot, como la palabra para llamarle.
export function parseCommand(text, names = []) {
  const t = strip(normalizeText(text), names);
  if (!t) return null;
  for (const [re, make] of RULES) {
    const m = t.match(re);
    if (m) return make(m);
  }
  return null;
}

// Acciones que puede pedir la IA añadiendo "accion" a su respuesta, para lo que
// no encaja con las reglas («quiero un recuerdo de este momento»)
export const AI_ACTIONS = {
  foto: { hint: 'hacer una foto con tu cámara', command: { type: 'photo' } },
  ver_foto: { hint: 'enseñar la última foto que hiciste', command: { type: 'showPhoto' } },
  espejo: { hint: 'empezar el modo espejo: imitas su cara', command: { type: 'mirror', on: true } },
  quitar_espejo: { hint: 'terminar el modo espejo', command: { type: 'mirror', on: false } },
  subir_volumen: { hint: 'sonar más alto', command: { type: 'volume', by: 0.2 } },
  bajar_volumen: { hint: 'sonar más bajo', command: { type: 'volume', by: -0.2 } },
};
