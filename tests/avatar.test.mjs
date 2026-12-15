import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colorFor, PLAYER_COLORS } from '../src/shared/avatar.js';

const ids = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  '44444444-4444-4444-8444-444444444444',
  '55555555-5555-4555-8555-555555555555',
  '66666666-6666-4666-8666-666666666666',
  '77777777-7777-4777-8777-777777777777',
  '88888888-8888-4888-8888-888888888888',
];

test('the same player always gets the same color', () => {
  assert.equal(colorFor(ids[0]), colorFor(ids[0]));
});

test('every color comes from the palette', () => {
  for (const id of ids) assert.ok(PLAYER_COLORS.includes(colorFor(id)), id);
});

test('different players can get different colors', () => {
  assert.ok(new Set(ids.map(colorFor)).size >= 2);
});
