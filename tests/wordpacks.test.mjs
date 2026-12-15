import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTER_CATEGORIES } from '../src/games/impostor/wordpacks.characters.js';
import { CHARACTER_WORDS } from '../supabase/functions/start-round/characters.ts';

const wordsOf = (id) => CHARACTER_CATEGORIES.find((c) => c.id === id)?.words ?? [];

test('client and server packs hold the same words per category', () => {
  assert.deepEqual(
    Object.fromEntries(CHARACTER_CATEGORIES.map((c) => [c.id, c.words])),
    CHARACTER_WORDS,
  );
});

test('franchise packs use Spanish names for well-known characters', () => {
  assert.ok(wordsOf('disney').includes('Pato Donald'));
  assert.ok(wordsOf('disney').includes('Cenicienta'));
  assert.ok(wordsOf('disney').includes('Capitán Garfio'));
  assert.ok(wordsOf('pixar').includes('Rayo McQueen'));
  assert.ok(wordsOf('pixar').includes('Mate'));
  assert.ok(wordsOf('bobesponja').includes('Bob Esponja'));
  assert.ok(wordsOf('bobesponja').includes('Calamardo Tentáculos'));
  assert.ok(wordsOf('dragonball').includes('Maestro Roshi'));
});

test('no English name from the old packs is left', () => {
  const old = [
    'Donald Duck', 'Cinderella', 'Evil Queen', 'Captain Hook', 'Chip and Dale', 'Clarabelle Cow',
    'Lightning McQueen', 'Tow Mater', 'Sadness', 'Disgust', 'Tractors', 'Omnidroids',
    'SpongeBob SquarePants', 'Patrick Star', 'Squidward Tentacles', 'Sandy Cheeks', 'Gary the Snail',
    'Master Roshi', 'Grand Priest', 'Mr. Satan',
  ];
  const all = CHARACTER_CATEGORIES.flatMap((c) => c.words);
  for (const name of old) assert.ok(!all.includes(name), `still in English: ${name}`);
});

test('every pack keeps at least 10 words and no duplicates', () => {
  for (const c of CHARACTER_CATEGORIES) {
    assert.ok(c.words.length >= 10, c.id);
    assert.equal(new Set(c.words.map((w) => w.toLowerCase())).size, c.words.length, `duplicates in ${c.id}`);
  }
});
