// Personas conocidas, sus huellas faciales y una foto pequeña (avatar),
// guardadas solo en este navegador.

const KEY = 'mylooi.people.v1';
const MAX_SAMPLES = 12; // por persona: guardamos las más recientes

const normalize = (name) =>
  name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

function distance(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

export class People {
  constructor() {
    this.list = this._load();
  }

  _load() {
    try {
      const raw = localStorage.getItem(KEY);
      const data = raw ? JSON.parse(raw) : [];
      return Array.isArray(data) ? data : [];
    } catch (err) {
      return [];
    }
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.list));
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

  // Devuelve { person, distance }. person es null si nadie se parece lo suficiente.
  match(descriptor, threshold) {
    let best = null;
    for (const person of this.list) {
      for (const sample of person.samples) {
        const d = distance(descriptor, sample);
        if (!best || d < best.distance) best = { person, distance: d };
      }
    }
    if (best && best.distance <= threshold) return best;
    return { person: null, distance: best ? best.distance : Infinity };
  }
}
