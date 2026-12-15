import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNewRound } from '../src/games/impostor/redeal.js';

const A = '2026-01-01T10:00:00.000Z';
const B = '2026-01-01T10:05:00.000Z';

test('equal started_at is not a new round', () => assert.equal(isNewRound(A, A), false));
test('different started_at is a new round', () => assert.equal(isNewRound(A, B), true));
test('unknown known value is never a new round (caller adopts it)', () => {
  assert.equal(isNewRound(null, B), false);
  assert.equal(isNewRound(undefined, B), false);
  assert.equal(isNewRound('', B), false);
});
test('missing incoming value is never a new round', () => {
  assert.equal(isNewRound(A, null), false);
  assert.equal(isNewRound(A, undefined), false);
  assert.equal(isNewRound(A, ''), false);
});
test('non-string values are never a new round', () => {
  assert.equal(isNewRound(1, 2), false);
  assert.equal(isNewRound(A, 2), false);
  assert.equal(isNewRound({}, B), false);
  assert.equal(isNewRound(A, []), false);
});
