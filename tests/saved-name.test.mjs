import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadName, saveName } from '../src/saved-name.js';

const memory = () => {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
  };
};

test('a saved name is returned on the next load', () => {
  const s = memory();
  saveName('Ale', s);
  assert.equal(loadName(s), 'Ale');
});

test('nothing saved gives an empty string', () => {
  assert.equal(loadName(memory()), '');
});

test('the name is trimmed and capped at 16 characters', () => {
  const s = memory();
  saveName('   Alejandro Jaramillo Ramirez   ', s);
  assert.equal(loadName(s), 'Alejandro Jarami');
});

test('an empty name does not overwrite the saved one', () => {
  const s = memory();
  saveName('Ale', s);
  saveName('   ', s);
  assert.equal(loadName(s), 'Ale');
});

test('a broken or unavailable storage never throws', () => {
  const broken = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('quota'); },
  };
  assert.equal(loadName(broken), '');
  assert.doesNotThrow(() => saveName('Ale', broken));
  assert.equal(loadName(undefined), '');
});
