// Basta — pure game-mode helpers: config, sample draw and safe persistence.
// No DOM, no network, no AI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL } from '../src/games/basta/categories.js';
import {
  MODE_STORAGE_KEY,
  DEFAULT_MODE,
  MODES,
  FIXED_CATEGORIES,
  drawSample,
  storedMode,
  loadMode,
  saveMode,
} from '../src/games/basta/modes.js';

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    removeItem(key) { data.delete(key); },
    snapshot() { return Object.fromEntries(data); },
  };
}

test('mode config offers exactly two modes: Basta tradicional and Revoltijo', () => {
  assert.equal(DEFAULT_MODE, 'trad');
  assert.equal(MODE_STORAGE_KEY, 'basta-mode');
  assert.deepEqual(Object.keys(MODES), ['trad', 'revoltijo']);

  assert.equal(MODES.trad.name, 'Basta tradicional');
  assert.equal(MODES.trad.line, 'Las 6 de siempre');
  assert.equal(MODES.trad.hint, 'Listo: Basta tradicional');
  assert.equal(MODES.trad.pill, '6 fijas');

  assert.equal(MODES.revoltijo.name, 'Revoltijo');
  assert.equal(MODES.revoltijo.line, '10 categorías al azar de más de 600');
  assert.equal(MODES.revoltijo.hint, 'Listo: Revoltijo');
  assert.equal(MODES.revoltijo.pill, 'Al azar');
});

test('mode copy never mentions IA or AI', () => {
  const copy = Object.values(MODES).flatMap((mode) => Object.values(mode)).join(' ');
  assert.doesNotMatch(copy, /\b(ia|ai)\b/i);
});

test('FIXED_CATEGORIES are the first six of the pool in order', () => {
  assert.equal(FIXED_CATEGORIES.length, 6);
  assert.deepEqual(FIXED_CATEGORIES.map((category) => category.key), [
    'nombre', 'apellido', 'lugar', 'fruto', 'animal', 'cosa',
  ]);
  assert.deepEqual(FIXED_CATEGORIES.map((category) => category.label), [
    'Nombre', 'Apellido', 'Lugar', 'Flor o fruto', 'Animal', 'Cosa',
  ]);
  FIXED_CATEGORIES.forEach((category, index) => {
    assert.equal(category, ALL[index], 'fixed category is the pool entry itself');
  });
});

test('drawSample returns the fixed six for trad', () => {
  let calls = 0;
  const sample = drawSample('trad', () => {
    calls += 1;
    return 0.5;
  });
  assert.equal(calls, 0, 'trad does not consume randomness');
  assert.deepEqual(sample, FIXED_CATEGORIES);
});

test('drawSample draws 10 distinct Revoltijo categories from the pool with the rng', () => {
  const sample = drawSample('revoltijo', seeded(7));
  assert.equal(sample.length, 10);
  assert.equal(new Set(sample.map((category) => category.key)).size, 10);
  const allKeys = new Set(ALL.map((category) => category.key));
  for (const category of sample) assert.ok(allKeys.has(category.key), `${category.key} is in ALL`);

  const repeated = drawSample('revoltijo', seeded(7));
  assert.deepEqual(sample.map((category) => category.key), repeated.map((category) => category.key));
  const other = drawSample('revoltijo', seeded(8));
  assert.notDeepEqual(sample.map((category) => category.key), other.map((category) => category.key));
});

test('loadMode defaults to Tradicional when storage is missing, empty or invalid', () => {
  assert.equal(loadMode(null), 'trad');
  assert.equal(loadMode(undefined), 'trad');
  assert.equal(loadMode({}), 'trad');
  assert.equal(loadMode(memoryStorage()), 'trad');
  assert.equal(loadMode(memoryStorage({ 'basta-mode': 'otro' })), 'trad');
  assert.equal(loadMode(memoryStorage({ 'basta-mode': '' })), 'trad');
});

test('saveMode stores under basta-mode and loadMode restores the valid mode', () => {
  const storage = memoryStorage();
  assert.equal(saveMode('revoltijo', storage), true);
  assert.equal(storage.snapshot()['basta-mode'], 'revoltijo');
  assert.equal(storedMode(storage), 'revoltijo');
  assert.equal(loadMode(storage), 'revoltijo');

  assert.equal(saveMode('trad', storage), true);
  assert.equal(loadMode(storage), 'trad');
  assert.equal(storedMode(storage), 'trad');
});

test('saveMode ignores invalid modes and persistence failures never throw', () => {
  const storage = memoryStorage();
  saveMode('revoltijo', storage);
  assert.equal(saveMode('otro', storage), false);
  assert.equal(storage.snapshot()['basta-mode'], 'revoltijo');
  assert.equal(saveMode('trad', null), false);
  assert.equal(saveMode('trad', {}), false);

  const throwing = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.equal(storedMode(throwing), null);
  assert.equal(loadMode(throwing), 'trad');
  assert.equal(saveMode('revoltijo', throwing), false);
});
