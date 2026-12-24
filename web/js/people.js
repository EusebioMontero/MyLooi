// Personas conocidas, sus huellas faciales y una foto pequeña (avatar),
// guardadas solo en este navegador.

const KEY = 'mylooi.people.v2';
const OLD_KEY = 'mylooi.people.v1'; // huellas del modelo anterior: no sirven con este
const MAX_SAMPLES = 12; // por persona: guardamos las más recientes

const CLOSEST = 3;          // el parecido con alguien es la media de sus muestras más cercanas
const MIN_MARGIN = 0.06;    // si dos personas se parecen casi igual, no elige ninguna
const DOUBT_ZONE = 0.1;     // pasado el límite por menos de esto, duda en vez de descartar
const ONE_VIEW_EXTRA = 0.08; // con una sola imagen hay que parecerse más

// Aprender sola a alguien que ya conoce (otra luz, gafas, otra postura…)
const LEARN_UP_TO = 8;       // muestras
const LEARN_DISTANCE = 0.45; // solo si está muy segura de quién es
const LEARN_NOVELTY = 0.2;   // y la muestra es distinta de las que ya tiene

const SAME_FACE = 0.7; // más lejos de lo que venía viendo = ya no es la misma cara
const MAX_VIEWS = 5;

const normalize = (name) =>
  name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

// 0 = iguales; hacia 1 = no se parecen en nada
export function distance(a, b) {
  let dot = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    aa += a[i] * a[i];
    bb += b[i] * b[i];
  }
  return 1 - dot / (Math.sqrt(aa * bb) || 1);
}

function average(vectors) {
  return vectors[0].map((_, i) => vectors.reduce((s, v) => s + v[i], 0) / vectors.length);
}

function distanceTo(person, descriptor) {
  const nearest = person.samples
    .map((s) => distance(descriptor, s))
    .sort((a, b) => a - b)
    .slice(0, CLOSEST);
  return nearest.length ? nearest.reduce((s, d) => s + d, 0) / nearest.length : Infinity;
}

// Junta las últimas huellas de la cara que hay delante: la media es mucho más
// fiable que una imagen suelta. Si de pronto no se parece, empieza de cero.
export class FaceViews {
  constructor() {
    this.views = [];
  }

  reset() {
    this.views = [];
  }

  add(descriptor) {
    if (this.views.length && distance(descriptor, average(this.views)) > SAME_FACE) this.views = [];
    this.views.push(descriptor);
    if (this.views.length > MAX_VIEWS) this.views.shift();
    return { descriptor: average(this.views), views: this.views.length };
  }
}

export class People {
  constructor() {
    this.list = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        const data = JSON.parse(raw);
        return Array.isArray(data) ? data : [];
      }
      // De la versión anterior se conservan el nombre y la foto. La huella se
      // vuelve a sacar de la foto (ver main.js).
      const old = JSON.parse(localStorage.getItem(OLD_KEY) || '[]');
      return Array.isArray(old) ? old.map((p) => ({ ...p, samples: [] })) : [];
    } catch (err) {
      return [];
    }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.list));
      localStorage.removeItem(OLD_KEY);
    } catch (err) {
      console.warn('[people] no se pudo guardar', err);
    }
  }

  findByName(name) {
    const n = normalize(name);
    return this.list.find((p) => normalize(p.name) === n) || null;
  }

  // Si ya existe alguien con ese nombre, le añade las muestras.
  // photo (opcional): data URL de su cara; solo se pone si aún no tiene.
  addSamples(name, descriptors, photo = null) {
    let person = this.findByName(name);
    if (!person) {
      person = {
        id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim(),
        samples: [],
      };
      this.list.push(person);
    }
    for (const d of descriptors) {
      person.samples.push(d.map((v) => Math.round(v * 1e4) / 1e4));
    }
    if (person.samples.length > MAX_SAMPLES) {
      person.samples = person.samples.slice(-MAX_SAMPLES);
    }
    if (photo && !person.photo) person.photo = photo;
    this.save();
    return person;
  }

  remove(id) {
    this.list = this.list.filter((p) => p.id !== id);
    this.save();
  }

  // ¿De quién es esta cara? Devuelve { person, distance, unsure }.
  // person es null si nadie se parece lo suficiente; unsure indica además que
  // está en duda y conviene mirar otra vez antes de darlo por desconocido.
  // views: de cuántas imágenes sale la huella (ver FaceViews).
  match(descriptor, threshold, views = Infinity) {
    const ranking = this.list
      .map((person) => ({ person, distance: distanceTo(person, descriptor) }))
      .sort((a, b) => a.distance - b.distance);
    const best = ranking[0];
    if (!best || best.distance > threshold + DOUBT_ZONE) {
      return { person: null, distance: best ? best.distance : Infinity, unsure: false };
    }
    const limit = views < 2 ? threshold - ONE_VIEW_EXTRA : threshold;
    const tie = ranking.length > 1 && ranking[1].distance - best.distance < MIN_MARGIN;
    if (best.distance > limit || tie) return { person: null, distance: best.distance, unsure: true };
    return { person: best.person, distance: best.distance, unsure: false };
  }

  // Añade una muestra a alguien ya reconocido si aporta algo nuevo.
  // match: lo que devolvió match() con la media de varias imágenes.
  learn(match, descriptor) {
    const { person } = match;
    if (!person || match.distance > LEARN_DISTANCE || person.samples.length >= LEARN_UP_TO) return false;
    if (distanceTo(person, descriptor) > LEARN_DISTANCE + 0.05) return false;
    if (person.samples.some((s) => distance(s, descriptor) < LEARN_NOVELTY)) return false;
    this.addSamples(person.name, [descriptor]);
    return true;
  }
}
