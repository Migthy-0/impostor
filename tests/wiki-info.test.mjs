import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQuery, buildUrl, parseInfo } from '../src/wiki-info.js';

test('buildQuery appends the franchise for franchise packs', () => {
  assert.equal(buildQuery('Mate', 'pixar'), 'Mate Pixar');
  assert.equal(buildQuery('Goku', 'dragonball'), 'Goku Dragon Ball');
  assert.equal(buildQuery('Mickey', 'disney'), 'Mickey Disney');
  assert.equal(buildQuery('Patricio', 'bobesponja'), 'Patricio Bob Esponja');
});

test('buildQuery uses the trimmed word alone for other categories', () => {
  for (const c of ['animales', 'comida', 'lugares', 'deportes', 'custom', undefined]) {
    assert.equal(buildQuery('  Perro ', c), 'Perro');
  }
});

test('buildUrl targets es.wikipedia with encoded query and required params', () => {
  const u = buildUrl('Mate Pixar & más');
  assert.ok(u.startsWith('https://es.wikipedia.org/w/api.php?'));
  const p = new URL(u).searchParams;
  assert.equal(p.get('gsrsearch'), 'Mate Pixar & más');
  assert.ok(u.includes('origin=*'));
  assert.ok(!u.includes('Mate Pixar & más'));
  assert.equal(p.get('generator'), 'search');
  assert.equal(p.get('gsrlimit'), '1');
  assert.equal(p.get('prop'), 'pageimages|extracts|info');
  assert.equal(p.get('inprop'), 'url');
  assert.equal(p.get('exintro'), '1');
  assert.equal(p.get('explaintext'), '1');
  assert.equal(p.get('exsentences'), '2');
  assert.equal(p.get('piprop'), 'thumbnail');
  assert.equal(p.get('pithumbsize'), '480');
  assert.equal(p.get('format'), 'json');
  assert.equal(p.get('redirects'), '1');
});

const full = {
  query: { pages: { 6081753: {
    pageid: 6081753, title: 'Canis familiaris', index: 1,
    extract: '  El perro​ es un mamífero.  ',
    thumbnail: { source: 'https://img/x.jpg', width: 480, height: 500 },
    fullurl: 'https://es.wikipedia.org/wiki/Canis_familiaris',
  } } },
};

test('parseInfo parses a full page', () => {
  assert.deepEqual(parseInfo(full), {
    title: 'Canis familiaris',
    extract: 'El perro es un mamífero.',
    image: 'https://img/x.jpg',
    url: 'https://es.wikipedia.org/wiki/Canis_familiaris',
  });
});

test('parseInfo gives image null without thumbnail', () => {
  const j = { query: { pages: { 1: { title: 'T', extract: 'E', fullurl: 'u' } } } };
  assert.deepEqual(parseInfo(j), { title: 'T', extract: 'E', image: null, url: 'u' });
});

test('parseInfo picks the page with lowest index', () => {
  const j = { query: { pages: {
    2: { title: 'B', extract: 'b', index: 2 },
    1: { title: 'A', extract: 'a', index: 1 },
  } } };
  assert.equal(parseInfo(j).title, 'A');
});

test('parseInfo returns null for empty/missing query or no extract', () => {
  assert.equal(parseInfo({}), null);
  assert.equal(parseInfo({ query: {} }), null);
  assert.equal(parseInfo({ query: { pages: {} } }), null);
  assert.equal(parseInfo({ query: { pages: { 1: { title: 'T', extract: '   ' } } } }), null);
  assert.equal(parseInfo({ query: { pages: { 1: { title: 'T' } } } }), null);
});

test('parseInfo returns null for malformed input without throwing', () => {
  for (const bad of [null, undefined, 42, 'x', [], { query: null }, { query: { pages: null } }, { query: { pages: [null, 3] } }, { query: { pages: { 1: null } } }]) {
    assert.equal(parseInfo(bad), null);
  }
});
