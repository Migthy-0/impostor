import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadName, saveName, loadAvatar, saveAvatar, savedIdentity } from '../src/shared/saved-name.js';
import { AVATAR_IDS } from '../src/shared/avatars.js';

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

// The icon picked on the name screen is remembered on the same phone, next to
// the name (its own key): it survives a new room, never leaves the device.

test('a saved avatar is returned on the next load', () => {
  const s = memory();
  saveAvatar('cat', s);
  assert.equal(loadAvatar(s), 'cat');
});

test('nothing saved gives null', () => {
  assert.equal(loadAvatar(memory()), null);
});

test('a value outside the gallery is never stored nor returned', () => {
  const s = memory();
  saveAvatar('unicornio', s);
  assert.equal(loadAvatar(s), null);
  s.setItem('impostor:avatar', 'unicornio');
  assert.equal(loadAvatar(s), null);
});

test('an invalid avatar does not overwrite the saved one', () => {
  const s = memory();
  saveAvatar('cat', s);
  saveAvatar('', s);
  saveAvatar(null, s);
  saveAvatar('CAT', s);
  assert.equal(loadAvatar(s), 'cat');
});

test('the name and the avatar are remembered separately', () => {
  const s = memory();
  saveName('Ale', s);
  saveAvatar('skull', s);
  assert.equal(loadName(s), 'Ale');
  assert.equal(loadAvatar(s), 'skull');
  saveName('Mamá', s);
  assert.equal(loadAvatar(s), 'skull');
});

test('a broken or unavailable storage never throws for the avatar', () => {
  const broken = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => { throw new Error('quota'); },
  };
  assert.equal(loadAvatar(broken), null);
  assert.doesNotThrow(() => saveAvatar('cat', broken));
  assert.equal(loadAvatar(undefined), null);
});

// One-tap join only needs a saved name: the icon is optional and falls back to
// the first gallery icon instead of blocking or asking again.

test('a saved name alone is a complete identity with the default first icon', () => {
  const s = memory();
  assert.equal(savedIdentity(s), null);
  saveName('Ale', s);
  assert.deepEqual(savedIdentity(s), { name: 'Ale', avatar: AVATAR_IDS[0] });
});

test('savedIdentity keeps a remembered avatar and ignores an invalid one', () => {
  const s = memory();
  saveName('Ale', s);
  saveAvatar('skull', s);
  assert.deepEqual(savedIdentity(s), { name: 'Ale', avatar: 'skull' });
  s.setItem('impostor:avatar', 'unicornio');
  assert.deepEqual(savedIdentity(s), { name: 'Ale', avatar: AVATAR_IDS[0] });
});

test('saving a new name and icon updates the identity used for one-tap joins', () => {
  const s = memory();
  saveName('Mari', s);
  saveAvatar('cat', s);
  saveName('Nuevo', s);
  saveAvatar('skull', s);
  assert.deepEqual(savedIdentity(s), { name: 'Nuevo', avatar: 'skull' });
});

test('a card-like number is never stored and never overwrites a saved name', () => {
  const cards = [
    '4111 1111 1111 1111',
    '4111-1111-1111-1111',
    '4111111111111111',
    '0000 0000 0000',
    'Tema 4111 1111 1111 fin',
  ];
  for (const card of cards) {
    const fresh = memory();
    saveName(card, fresh);
    assert.equal(loadName(fresh), '');
    assert.equal(fresh.getItem('impostor:name'), null);

    const s = memory();
    saveName('Ale', s);
    saveName(card, s);
    assert.equal(loadName(s), 'Ale');
    assert.equal(s.getItem('impostor:name'), 'Ale');
  }
});

test('a pre-existing card-like stored name is ignored by loadName and savedIdentity', () => {
  for (const card of [
    '4111 1111 1111 1111',
    '4111-1111-1111-1111',
    '4111111111111111',
    '0000 0000 0000 0000',
  ]) {
    const s = memory();
    s.setItem('impostor:name', card);
    assert.equal(loadName(s), '');
    assert.equal(savedIdentity(s), null);
  }
});

test('names with digits that are not card-like are preserved', () => {
  for (const name of ['Ale123', 'Jugador99', 'Migthy-0']) {
    const s = memory();
    saveName(name, s);
    assert.equal(loadName(s), name);
    assert.deepEqual(savedIdentity(s), { name, avatar: AVATAR_IDS[0] });
  }
});
