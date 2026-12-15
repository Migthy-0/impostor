import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPresenceTracker } from '../src/shared/presence.js';

const mk = () => createPresenceTracker({ staleAfterMs: 120000 });

test('first observation is alive', () => {
  assert.equal(mk().observe('a', 1000), 'alive');
});

test('unchanged below threshold is alive', () => {
  const t = mk();
  t.observe('a', 0);
  assert.equal(t.observe('a', 119999), 'alive');
});

test('unchanged at threshold is gone, and after', () => {
  const t = mk();
  t.observe('a', 0);
  assert.equal(t.observe('a', 120000), 'gone');
  assert.equal(t.observe('a', 500000), 'gone');
});

test('a change resets the timer', () => {
  const t = mk();
  t.observe('a', 0);
  assert.equal(t.observe('b', 100000), 'alive');
  assert.equal(t.observe('b', 219999), 'alive');
  assert.equal(t.observe('b', 220000), 'gone');
});

test('recovers to alive when the value changes again', () => {
  const t = mk();
  t.observe('a', 0);
  assert.equal(t.observe('a', 130000), 'gone');
  assert.equal(t.observe('c', 140000), 'alive');
});

test('null/undefined count as unchanged and do not throw', () => {
  const t = mk();
  t.observe('a', 0);
  assert.equal(t.observe(null, 50000), 'alive');
  assert.equal(t.observe(undefined, 120000), 'gone');
  const t2 = mk();
  assert.equal(t2.observe(null, 0), 'alive');
  assert.equal(t2.observe(null, 120000), 'gone');
});
