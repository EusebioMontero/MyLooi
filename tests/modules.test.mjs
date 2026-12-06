// Comprueba que todos los módulos de la web se pueden cargar (sin errores de
// sintaxis). main.js necesita el navegador, así que solo se comprueba su sintaxis.
// Ejecutar con:  node --test tests/*.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const DIR = new URL('../web/js/', import.meta.url);

test('todos los módulos cargan', async () => {
  for (const f of readdirSync(DIR).filter((f) => f.endsWith('.js') && f !== 'main.js')) {
    await assert.doesNotReject(import(new URL(f, DIR).href), f);
  }
});

test('main.js no tiene errores de sintaxis', () => {
  // node --check con extensión .mjs para que lo trate como módulo
  const tmp = join(mkdtempSync(join(tmpdir(), 'mylooi-')), 'main.mjs');
  writeFileSync(tmp, readFileSync(new URL('main.js', DIR), 'utf8'));
  execFileSync(process.execPath, ['--check', tmp]);
});

test('ajustes por defecto', async () => {
  const { DEFAULTS } = await import(new URL('settings.js', DIR).href);
  assert.equal(DEFAULTS.wake, true);
  assert.equal(DEFAULTS.wakeSensitivity, 1);
  assert.equal(DEFAULTS.recogThreshold, 0.5);
});
