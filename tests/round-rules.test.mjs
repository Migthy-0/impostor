import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as rules from '../supabase/functions/_shared/round-rules.js';
import { revealResult } from '../supabase/functions/_shared/round-rules.js';

test('round-rules only exports revealResult after voting removal', () => {
  assert.deepEqual(Object.keys(rules), ['revealResult']);
});

test('revealResult publishes the impostor players and word without any vote tally or win state', () => {
  const res = revealResult({
    players: [
      { id: 'a', name: 'Ana', avatar: 'cat' },
      { id: 'b', name: 'Bea', avatar: null },
      { id: 'c', name: 'Cy', avatar: 'pizza' },
    ],
    impostorIds: ['b', 'c'],
    word: 'Tacos',
  });
  assert.deepEqual(res, {
    phase: 'reveal',
    impostors: ['Bea', 'Cy'],
    impostor_players: [
      { id: 'b', name: 'Bea', avatar: null },
      { id: 'c', name: 'Cy', avatar: 'pizza' },
    ],
    word: 'Tacos',
    votes: [],
    tie: false,
    caught: false,
  });
});
