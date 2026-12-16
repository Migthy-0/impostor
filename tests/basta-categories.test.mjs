// Basta — the big hand-written category pool and the per-round draw.
// No AI/network: categories.js is a static list and drawCategories is pure.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL,
  ROUND_CATEGORY_COUNT,
  drawCategories,
  drawReplacement,
} from '../src/games/basta/categories.js';

const normalize = (value) => String(value)
  .normalize('NFC')
  .toLowerCase()
  .replace(/ñ/g, '\u0000')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\u0000/g, 'ñ')
  .replace(/\s+/g, ' ')
  .trim();

/** Deterministic LCG: each call advances the sequence. */
function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('ALL is a large hand-written pool of 300+ clean categories', () => {
  assert.ok(Array.isArray(ALL), 'ALL must be an array');
  assert.ok(ALL.length >= 300, `expected 300+ categories, got ${ALL.length}`);
  for (const category of ALL) {
    assert.equal(typeof category.key, 'string', 'key is a string');
    assert.equal(typeof category.label, 'string', 'label is a string');
    assert.match(category.key, /^[a-z][a-z0-9-]*$/, `clean stable slug: ${category.key}`);
    assert.ok(category.label.length > 0, `non-empty label for ${category.key}`);
    assert.equal(category.label.trim(), category.label, `no outer spaces: ${category.key}`);
  }
});

test('ALL has unique keys and unique normalized labels', () => {
  const keys = ALL.map((category) => category.key);
  assert.equal(new Set(keys).size, keys.length, 'keys must be unique');

  const labels = ALL.map((category) => normalize(category.label));
  const duplicates = labels.filter((label, index) => labels.indexOf(label) !== index);
  assert.deepEqual(duplicates, [], `duplicate normalized labels: ${duplicates.join(', ')}`);
});

test('ALL labels never mention IA or AI as a word', () => {
  const flagged = ALL.filter((category) => /\b(ia|ai)\b/i.test(category.label));
  assert.deepEqual(flagged, [], 'player-facing labels must not mention IA/AI');
});

test('ALL covers the requested classic categories and extras', () => {
  const byKey = new Map(ALL.map((category) => [category.key, category.label]));
  assert.equal(byKey.get('nombre'), 'Nombre');
  assert.equal(byKey.get('apellido'), 'Apellido');
  assert.equal(byKey.get('lugar'), 'Lugar');
  assert.equal(byKey.get('fruto'), 'Flor o fruto');
  assert.equal(byKey.get('animal'), 'Animal');
  assert.equal(byKey.get('cosa'), 'Cosa');

  const labels = new Set(ALL.map((category) => category.label));
  for (const label of ['Ciudad o país', 'Fruta o verdura', 'Color', 'Objeto de la casa']) {
    assert.ok(labels.has(label), `missing classic category «${label}»`);
  }
});

test('drawCategories returns exactly ROUND_CATEGORY_COUNT distinct categories', () => {
  assert.equal(ROUND_CATEGORY_COUNT, 10);
  const drawn = drawCategories(ROUND_CATEGORY_COUNT, seeded(7));
  assert.equal(drawn.length, 10);
  assert.equal(new Set(drawn.map((category) => category.key)).size, 10, 'no repeated categories');
  const allKeys = new Set(ALL.map((category) => category.key));
  for (const category of drawn) assert.ok(allKeys.has(category.key), `${category.key} is from ALL`);
});

test('drawCategories is deterministic for the same seeded rng and differs across seeds', () => {
  const first = drawCategories(ROUND_CATEGORY_COUNT, seeded(42));
  const repeated = drawCategories(ROUND_CATEGORY_COUNT, seeded(42));
  const other = drawCategories(ROUND_CATEGORY_COUNT, seeded(43));
  assert.deepEqual(
    first.map((category) => category.key),
    repeated.map((category) => category.key),
  );
  assert.notDeepEqual(
    first.map((category) => category.key),
    other.map((category) => category.key),
  );
});

test('drawCategories respects count and never repeats within a draw', () => {
  assert.equal(drawCategories(3, seeded(1)).length, 3);
  assert.equal(drawCategories(0, seeded(1)).length, 0);
  const many = drawCategories(60, seeded(99));
  assert.equal(many.length, 60);
  assert.equal(new Set(many.map((category) => category.key)).size, 60);
});

test('drawCategories returns the whole pool when count exceeds it', () => {
  const pool = ALL.slice(0, 4);
  const drawn = drawCategories(10, seeded(5), pool);
  assert.equal(drawn.length, 4);
  assert.equal(new Set(drawn.map((category) => category.key)).size, 4);
});

test('drawCategories clamps rng outputs 0 and 1 to valid distinct picks', () => {
  for (const value of [0, 1]) {
    const drawn = drawCategories(10, () => value);
    assert.equal(drawn.length, 10);
    assert.equal(new Set(drawn.map((category) => category.key)).size, 10);
  }
});

test('drawReplacement clamps rng outputs 0 and 1 to valid categories', () => {
  const sample = [
    'nombre', 'apellido', 'lugar', 'fruto', 'animal',
    'cosa', 'color', 'ciudad-pais', 'fruta-verdura', 'karate',
  ];
  const blocked = new Set(sample);
  const poolKeys = new Set(ALL.map((category) => category.key));
  for (const value of [0, 1]) {
    const replacement = drawReplacement(sample, 9, () => value);
    assert.ok(replacement, 'replacement exists');
    assert.ok(poolKeys.has(replacement.key), 'replacement comes from the pool');
    assert.equal(blocked.has(replacement.key), false, 'replacement never repeats any sample key');
  }
});

test('drawReplacement picks a category not among the other nine and not the replaced key', () => {
  const sample = [
    'nombre', 'apellido', 'lugar', 'fruto', 'animal',
    'cosa', 'color', 'ciudad-pais', 'fruta-verdura', 'karate',
  ];
  const otherNine = new Set(sample.slice(0, 9));
  const poolKeys = new Set(ALL.map((category) => category.key));
  for (const seed of [1, 7, 42, 99, 2026]) {
    const replacement = drawReplacement(sample, 9, seeded(seed));
    assert.ok(replacement && typeof replacement.key === 'string');
    assert.equal(replacement, ALL.find((category) => category.key === replacement.key));
    assert.ok(poolKeys.has(replacement.key), `${replacement.key} is in ALL`);
    assert.equal(otherNine.has(replacement.key), false, 'never duplicates the other nine');
    assert.notEqual(replacement.key, 'karate', 'never repeats the replaced key');
  }
  // Replacing any position keeps the same invariant.
  for (let index = 0; index < sample.length; index += 1) {
    const others = new Set(sample.filter((_, i) => i !== index));
    const replacement = drawReplacement(sample, index, seeded(index + 3));
    assert.equal(others.has(replacement.key), false);
    assert.notEqual(replacement.key, sample[index]);
  }
});

test('drawReplacement spreads across the pool without touching the other nine keys', () => {
  const sample = [
    'nombre', 'apellido', 'lugar', 'fruto', 'animal',
    'cosa', 'color', 'ciudad-pais', 'fruta-verdura', 'karate',
  ];
  const blocked = new Set(sample);
  const seen = new Set();
  for (let i = 0; i < 1000; i += 1) {
    const replacement = drawReplacement(sample, 9, () => i / 1000);
    assert.equal(blocked.has(replacement.key), false, `${replacement.key} must be available`);
    seen.add(replacement.key);
  }
  assert.ok(seen.size >= 500, `expected a wide spread over the pool, got ${seen.size}`);
  assert.equal(seen.has('karate'), false);
});
