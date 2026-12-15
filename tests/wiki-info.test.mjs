import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildQuery, buildUrl, buildExactUrl, parseInfo, titleMatches, firstSentence } from '../src/games/impostor/wiki-info.js';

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

test('buildExactUrl targets the exact title with redirects and no search generator', () => {
  const u = buildExactUrl('  Pulpo ');
  assert.ok(u.startsWith('https://es.wikipedia.org/w/api.php?'));
  const p = new URL(u).searchParams;
  assert.equal(p.get('titles'), 'Pulpo');
  assert.equal(p.get('redirects'), '1');
  assert.equal(p.get('generator'), null);
  assert.equal(p.get('gsrsearch'), null);
  assert.equal(p.get('gsrlimit'), null);
  assert.equal(p.get('prop'), 'pageimages|extracts|info');
  assert.equal(p.get('inprop'), 'url');
  assert.equal(p.get('exintro'), '1');
  assert.equal(p.get('explaintext'), '1');
  assert.equal(p.get('exsentences'), '2');
  assert.equal(p.get('piprop'), 'thumbnail');
  assert.equal(p.get('pithumbsize'), '480');
  assert.equal(p.get('format'), 'json');
  assert.ok(u.includes('origin=*'));
  assert.ok(buildExactUrl('Pato Donald').includes('titles=Pato%20Donald'), 'spaces encoded as %20, not +');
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

test('titleMatches accepts the article of the word itself', () => {
  assert.equal(titleMatches('Capitán Garfio', 'Capitán Garfio'), true);
  assert.equal(titleMatches('Perro', 'Perro'), true);
  assert.equal(titleMatches('Gary', 'Gary (Bob Esponja)'), true);
  assert.equal(titleMatches('capitan garfio', 'Capitán Garfio'), true);
});

test('titleMatches rejects articles that only mention the word', () => {
  assert.equal(titleMatches('Mate', 'Cars 2'), false);
  assert.equal(titleMatches('Mate', 'Los cortometrajes de Pixar - Volumen 1'), false);
  assert.equal(titleMatches('Gary', 'Garfield'), false);
});

test('titleMatches also accepts any alternative name given', () => {
  assert.equal(titleMatches('Rayo McQueen', 'Lightning McQueen', ['Lightning McQueen']), true);
});

test('titleMatches is false for empty input', () => {
  assert.equal(titleMatches('', 'Cars 2'), false);
  assert.equal(titleMatches('Mate', ''), false);
  assert.equal(titleMatches(undefined, undefined), false);
});

test('firstSentence keeps only the first sentence', () => {
  assert.equal(firstSentence('El perro es un animal. Vive con humanos. Ladra.'), 'El perro es un animal.');
  assert.equal(firstSentence('Sin punto final'), 'Sin punto final');
});

test('firstSentence does not cut at abbreviations and caps the length', () => {
  assert.equal(firstSentence('El Dr. Strange es un hechicero. Otra cosa.'), 'El Dr. Strange es un hechicero.');
  const long = 'a'.repeat(300);
  assert.ok(firstSentence(long).length <= 141);
  assert.equal(firstSentence(''), '');
  assert.equal(firstSentence(undefined), '');
});
