// Pruebas de quién es quién: people.js, el enderezado de recognizer.js y las dudas.
// Ejecutar con:  node --test tests/*.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const { People, FaceViews, distance } = await import('../web/js/people.js');
const { similarity, isClearFace } = await import('../web/js/recognizer.js');
const { Behavior } = await import('../web/js/behavior.js');

const LIMIT = 0.58;
// Huella con un parecido (coseno) dado a cada persona: Ana es el eje 0 y Beto el 1
const vec = (ana, beto = 0, axis = 2) => {
  const v = new Array(8).fill(0);
  v[0] = ana;
  v[1] = beto;
  v[axis] = Math.sqrt(1 - ana * ana - beto * beto);
  return v;
};

function anaAndBeto() {
  store.clear();
  const people = new People();
  people.addSamples('Ana', [vec(1)]);
  people.addSamples('Beto', [vec(0, 1)]);
  return people;
}

test('reconoce a quien se parece y descarta a quien no', () => {
  const people = anaAndBeto();
  assert.equal(people.match(vec(0.7), LIMIT).person.name, 'Ana');
  assert.equal(people.match(vec(0.1, 0.7), LIMIT).person.name, 'Beto');
  const stranger = people.match(vec(0.1, 0.1), LIMIT);
  assert.equal(stranger.person, null);
  assert.equal(stranger.unsure, false);
});

test('si se parece casi igual a dos personas, no elige', () => {
  const m = anaAndBeto().match(vec(0.6, 0.57), LIMIT);
  assert.equal(m.person, null);
  assert.equal(m.unsure, true);
});

test('con una sola imagen pide más parecido que con varias', () => {
  const people = anaAndBeto();
  assert.equal(people.match(vec(0.45), LIMIT, 1).unsure, true);
  assert.equal(people.match(vec(0.45), LIMIT, 2).person.name, 'Ana');
  assert.equal(people.match(vec(0.6), LIMIT, 1).person.name, 'Ana');
});

test('junta varias imágenes, pero no las de dos personas', () => {
  const views = new FaceViews();
  views.add(vec(0.8, 0, 2));
  const two = views.add(vec(0.8, 0, 3));
  assert.equal(two.views, 2);
  assert.ok(distance(two.descriptor, vec(1)) < 0.2, 'la media se parece más que cada una');
  const other = views.add(vec(0, 1));
  assert.equal(other.views, 1, 'cara distinta: empieza de cero');
});

test('aprende muestras nuevas solo si está muy segura', () => {
  const people = anaAndBeto();
  const ana = people.findByName('Ana');
  const fresh = vec(0.7);
  assert.equal(people.learn(people.match(fresh, LIMIT), fresh), true);
  assert.equal(ana.samples.length, 2);
  assert.equal(people.learn(people.match(fresh, LIMIT), fresh), false, 'repetida');
  const far = vec(0.45, 0, 4);
  assert.equal(people.learn({ person: ana, distance: 0.55 }, far), false, 'poco segura');
});

test('de la versión anterior conserva nombre y foto, pero no la huella', () => {
  store.clear();
  store.set('mylooi.people.v1', JSON.stringify([{ id: 'x', name: 'Ana', photo: 'data:,a', samples: [[1, 2]] }]));
  const people = new People();
  assert.deepEqual(people.list, [{ id: 'x', name: 'Ana', photo: 'data:,a', samples: [] }]);
  assert.equal(people.match(vec(1), LIMIT).person, null, 'sin muestras no coincide con nadie');
  people.addSamples('Ana', [vec(1)]);
  assert.equal(store.has('mylooi.people.v1'), false);
  assert.equal(new People().list[0].samples.length, 1);
});

test('endereza una cara ladeada', () => {
  const to = [[38, 52], [74, 52], [56, 72]];
  const turn = ([x, y]) => [100 + 2 * (x * Math.cos(0.4) - y * Math.sin(0.4)), 30 + 2 * (x * Math.sin(0.4) + y * Math.cos(0.4))];
  const from = to.map(turn);
  const [a, b, c, d, e, f] = similarity(from, to);
  from.forEach(([x, y], i) => {
    assert.ok(Math.hypot(a * x + c * y + e - to[i][0], b * x + d * y + f - to[i][1]) < 1e-6);
  });
});

test('no usa caras de perfil ni demasiado pequeñas', () => {
  assert.equal(isClearFace([[0, 0], [40, 0], [22, 20]]), true);
  assert.equal(isClearFace([[0, 0], [40, 0], [45, 20]]), false, 'de perfil');
  assert.equal(isClearFace([[0, 0], [40, 0], [22, 20]], 4), false, 'pequeña');
});

test('con dudas no saluda ni pregunta el nombre hasta mirar varias veces', () => {
  const eyes = { gazeTarget: { x: 0, y: 0 }, said: [], setExpression() {}, setGaze() {}, bounce() {}, say(t) { this.said.push(t); } };
  const b = new Behavior(eyes, { mirrorX: true, mirrorY: false, gain: 1, offsetX: 0, offsetY: 0 });
  b.recognition = true;
  let asked = 0;
  b.onUnknown = () => asked++;
  let t = performance.now();
  const look = (match) => {
    t += 800;
    b.onFace({ found: true, x: 0.5, y: 0.5, w: 0.2, h: 0.24 }, t);
    b.markAttempt(t);
    b.onDescriptor(vec(0.4), match, t);
  };
  const unsure = { person: null, distance: 0.62, unsure: true };
  for (let i = 0; i < 6; i++) look(unsure);
  assert.equal(asked, 0);
  assert.equal(b.identity.status, 'checking');
  look({ person: { id: 'ana', name: 'Ana' }, distance: 0.4, unsure: false });
  assert.equal(b.identity.status, 'known');
  look(unsure);
  assert.equal(b.identity.person.name, 'Ana', 'una duda no la hace olvidar');
  b.onFace({ found: true, x: 0.5, y: 0.5, w: 0.2, h: 0.24 }, t + 750);
  assert.equal(b.wantsRecognition(t + 750), true, 'y vuelve a mirar enseguida');
  for (let i = 0; i < 12; i++) look(unsure);
  assert.equal(asked, 1, 'si sigue sin saberlo, acaba preguntando');
});
