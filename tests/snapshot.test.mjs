// Pruebas de la foto del desconocido (snapshot.js) y de su guardado (people.js).
// Ejecutar con:  node --test tests/*.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { cropSquare } from '../web/js/snapshot.js';
import { People } from '../web/js/people.js';

// localStorage falso (en Node no existe)
const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

test('el recorte es un cuadrado alrededor de la cara y no se sale de la imagen', () => {
  const box = { originX: 270, originY: 190, width: 100, height: 110 };
  const c = cropSquare(box, 640, 480);
  assert.ok(Math.abs(c.side - 187) < 1, `lado ${c.side}`);
  assert.ok(c.x <= box.originX && c.x + c.side >= box.originX + box.width, 'cabe a lo ancho');
  assert.ok(c.y <= box.originY && c.y + c.side >= box.originY + box.height, 'cabe a lo alto');

  const corner = cropSquare({ originX: 590, originY: -10, width: 80, height: 90 }, 640, 480);
  assert.ok(corner.x >= 0 && corner.x + corner.side <= 640);
  assert.ok(corner.y >= 0 && corner.y + corner.side <= 480);

  const huge = cropSquare({ originX: 0, originY: 0, width: 600, height: 470 }, 640, 480);
  assert.equal(huge.side, 480, 'nunca más grande que la imagen');
});

test('la foto se guarda con la persona solo si aún no tiene', () => {
  const people = new People();
  people.list = [];
  const d = new Array(128).fill(0.1);
  const ana = people.addSamples('Ana', [d], 'data:image/jpeg;base64,AAA');
  assert.equal(ana.photo, 'data:image/jpeg;base64,AAA');
  people.addSamples('ana', [d], 'data:image/jpeg;base64,BBB');
  assert.equal(ana.photo, 'data:image/jpeg;base64,AAA', 'no cambia la foto que ya tenía');
  const beto = people.addSamples('Beto', [d]);
  assert.equal(beto.photo, undefined, 'sin foto no pasa nada');
  people.addSamples('Beto', [d], 'data:image/jpeg;base64,CCC');
  assert.equal(beto.photo, 'data:image/jpeg;base64,CCC', 'si no tenía, se la pone');
  assert.equal(new People().list.find((p) => p.name === 'Ana').photo, 'data:image/jpeg;base64,AAA', 'se guarda en el navegador');
  people.remove(ana.id);
  assert.ok(!localStorage.getItem('mylooi.people.v2').includes('AAA'), 'al borrar a la persona se borra su foto');
});
