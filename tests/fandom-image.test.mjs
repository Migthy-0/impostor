import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FANDOM_HOSTS, englishName, fandomUrl, parseFandomImage } from '../src/games/impostor/fandom-image.js';

test('englishName reverses NAMES_ES and keeps unknown names', () => {
  assert.equal(englishName('Capitán Garfio'), 'Captain Hook');
  assert.equal(englishName('Goku'), 'Goku');
  assert.equal(englishName('Nombre Inventado'), 'Nombre Inventado');
});

test('FANDOM_HOSTS has one host per franchise', () => {
  assert.equal(FANDOM_HOSTS.disney, 'disney.fandom.com');
  assert.equal(FANDOM_HOSTS.pixar, 'pixar.fandom.com');
  assert.equal(FANDOM_HOSTS.bobesponja, 'spongebob.fandom.com');
  assert.equal(FANDOM_HOSTS.dragonball, 'dragonball.fandom.com');
});

test('fandomUrl is null without a fandom host', () => {
  assert.equal(fandomUrl('León', 'animales'), null);
  assert.equal(fandomUrl('x', 'custom'), null);
  assert.equal(fandomUrl('x', undefined), null);
  assert.equal(fandomUrl('x', 'toString'), null);
});

test('fandomUrl builds the pageimages query with the English title', () => {
  const u = fandomUrl('Capitán Garfio', 'disney');
  assert.ok(u.startsWith('https://disney.fandom.com/api.php?'));
  assert.ok(u.includes('titles=Captain%20Hook'));
  assert.ok(u.includes('piprop=thumbnail'));
  assert.ok(u.includes('prop=pageimages'));
  assert.ok(u.includes('redirects=1'));
  assert.ok(u.endsWith('&origin=*'));
  assert.ok(fandomUrl('Goku', 'dragonball').startsWith('https://dragonball.fandom.com/'));
});

test('parseFandomImage returns the thumbnail url', () => {
  const json = { query: { pages: { 12: { title: 'Goku', thumbnail: { source: 'https://x/g.png' } } } } };
  assert.equal(parseFandomImage(json), 'https://x/g.png');
});

test('parseFandomImage is null without thumbnail, query or on bad input', () => {
  assert.equal(parseFandomImage({ query: { pages: { 5: { title: 'Disambig' } } } }), null);
  assert.equal(parseFandomImage({}), null);
  assert.equal(parseFandomImage({ query: { pages: { '-1': { missing: '' } } } }), null);
  for (const bad of [null, undefined, 'x', 5, [], { query: 'x' }, { query: { pages: [null] } }, { query: { pages: { 1: { thumbnail: { source: 3 } } } } }]) {
    assert.equal(parseFandomImage(bad), null);
  }
});
