// The host's last used theme is remembered on this device (same pattern as
// the player's name/avatar in src/shared/saved-name.js): it outlives any room
// so the next room can default to the theme this host actually plays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLastTheme, saveLastTheme } from '../src/games/impostor/last-theme.js';

function fakeStorage() {
  const store = new Map();
  return {
    getItem(key) { return store.has(key) ? store.get(key) : null; },
    setItem(key, value) { store.set(key, String(value)); },
    removeItem(key) { store.delete(key); },
    _dump: () => [...store.entries()],
  };
}

test('saveLastTheme stores a valid trimmed theme and loadLastTheme returns it', () => {
  const storage = fakeStorage();
  saveLastTheme('  Animales  ', storage);
  assert.equal(loadLastTheme(storage), 'Animales');
});

test('saveLastTheme rejects invalid themes and never stores them', () => {
  const storage = fakeStorage();
  for (const bad of ['', '   ', 'ab', null, undefined, 42]) {
    saveLastTheme(bad, storage);
  }
  assert.deepEqual(storage._dump(), []);
  assert.equal(loadLastTheme(storage), null);
});

test('saveLastTheme trims to the prompt length ceiling', () => {
  const storage = fakeStorage();
  saveLastTheme('a'.repeat(80), storage);
  assert.equal(loadLastTheme(storage), 'a'.repeat(40));
});

test('saveLastTheme and loadLastTheme refuse card-like numbers but keep safe themes', () => {
  const storage = fakeStorage();
  for (const bad of ['4111 1111 1111 1111', '4111-1111-1111-1111', '4111111111111111']) {
    saveLastTheme(bad, storage);
  }
  assert.deepEqual(storage._dump(), [], 'card-like themes must never be stored');
  assert.equal(loadLastTheme(storage), null);

  storage.setItem('impostor:last-theme', '4111 1111 1111 1111');
  assert.equal(loadLastTheme(storage), null, 'a stored card-like value must never be reused');

  for (const safe of ['Ale123', 'Jugador99', 'Migthy-0']) {
    saveLastTheme(safe, storage);
    assert.equal(loadLastTheme(storage), safe);
  }
});

test('loadLastTheme returns null when there is no value or storage is unavailable', () => {
  assert.equal(loadLastTheme(fakeStorage()), null);
  const blocked = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.equal(loadLastTheme(blocked), null);
  assert.doesNotThrow(() => saveLastTheme('Animales', blocked));
  assert.equal(loadLastTheme(null), null);
  assert.doesNotThrow(() => saveLastTheme('Animales', null));
});
