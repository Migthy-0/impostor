import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATEGORIES } from '../src/games/impostor/wordpacks.js';
import { DESCRIPTIONS, describeWord } from '../src/games/impostor/descriptions.js';

test('every word of every pack has a short description', () => {
  for (const c of CATEGORIES) {
    for (const w of c.words) {
      const d = DESCRIPTIONS[w];
      assert.ok(typeof d === 'string' && d.length >= 15, `missing description: ${c.id} / ${w}`);
      assert.ok(d.length <= 110, `too long (${d.length}): ${w}`);
    }
  }
});

test('descriptions are a single sentence ending in a period', () => {
  for (const [w, d] of Object.entries(DESCRIPTIONS)) {
    assert.ok(d.endsWith('.'), `no final period: ${w}`);
    assert.equal(d.slice(0, -1).includes('. '), false, `more than one sentence: ${w}`);
  }
});

test('there are no descriptions for words that are not in any pack', () => {
  const all = new Set(CATEGORIES.flatMap((c) => c.words));
  for (const w of Object.keys(DESCRIPTIONS)) assert.ok(all.has(w), `orphan description: ${w}`);
});

test('describeWord returns the text, or null for an unknown word', () => {
  assert.equal(describeWord('Pato Donald'), DESCRIPTIONS['Pato Donald']);
  assert.equal(describeWord('palabra inventada por la IA'), null);
  assert.equal(describeWord(undefined), null);
});
