import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  AVATAR_IDS,
  AVATAR_LABELS,
  isAvatarId,
  normalizeAvatar,
  avatarBadge,
} from '../src/shared/avatars.js';
import { colorFor } from '../src/shared/avatar.js';

// Stubs for the DOM helpers the badge receives from the calling screen: the
// module stays DOM-free so these tests run in plain node.
const el = (tag, attrs = {}, ...children) => ({ tag, attrs, children });
const icons = { avatar: (id) => ({ svg: id }) };

const ICONS_SRC = readFileSync(new URL('../src/shared/icons.js', import.meta.url), 'utf8');

test('the gallery offers 12 to 16 icons with unique, db-safe ids', () => {
  assert.ok(AVATAR_IDS.length >= 12, `too few icons: ${AVATAR_IDS.length}`);
  assert.ok(AVATAR_IDS.length <= 16, `too many icons: ${AVATAR_IDS.length}`);
  assert.equal(new Set(AVATAR_IDS).size, AVATAR_IDS.length, 'duplicate id');
  for (const id of AVATAR_IDS) assert.match(id, /^[a-z0-9-]{2,16}$/, id);
});

test('every gallery icon exists in lucide-static and is imported by icons.js', () => {
  for (const id of AVATAR_IDS) {
    const svg = new URL(`../node_modules/lucide-static/icons/${id}.svg`, import.meta.url);
    assert.ok(existsSync(svg), `missing lucide svg: ${id}`);
    assert.match(ICONS_SRC, new RegExp(`lucide-static/icons/${id}\\.svg\\?raw`), `icons.js does not import ${id}`);
  }
});

test('every gallery icon has a screen-reader label', () => {
  for (const id of AVATAR_IDS) {
    assert.equal(typeof AVATAR_LABELS[id], 'string', `missing label: ${id}`);
    assert.ok(AVATAR_LABELS[id].trim().length > 0, `empty label: ${id}`);
  }
});

test('isAvatarId accepts exactly the gallery ids', () => {
  for (const id of AVATAR_IDS) assert.equal(isAvatarId(id), true, id);
  for (const bad of ['', ' nope', 'cat ', 'CAT', 'unicornio', 'cat.png', null, undefined, 0, 42, {}, ['cat']]) {
    assert.equal(isAvatarId(bad), false, `accepted ${String(bad)}`);
  }
  assert.equal(isAvatarId('toString'), false, 'leaked through an object prototype');
});

test('normalizeAvatar turns anything that is not a gallery id into null', () => {
  assert.equal(normalizeAvatar('cat'), 'cat');
  for (const bad of [null, undefined, '', 'domingo', 'CAT']) assert.equal(normalizeAvatar(bad), null);
});

test('a player with an avatar renders the chosen icon, not the old colored dot', () => {
  const badge = avatarBadge({ id: 'p1', avatar: 'cat' }, { el, icons });
  assert.equal(badge.tag, 'span');
  assert.equal(badge.attrs.class, 'player-avatar');
  assert.equal(badge.attrs['aria-hidden'], 'true');
  assert.deepEqual(badge.children, [{ svg: 'cat' }]);
});

test('a player without a valid avatar keeps the classic colored dot (old rooms still render)', () => {
  for (const avatar of [null, undefined, '', 'emoji', 42, 'CAT']) {
    const badge = avatarBadge({ id: 'p1', avatar }, { el, icons });
    assert.equal(badge.attrs.class, 'player-dot', `avatar=${String(avatar)}`);
    assert.equal(badge.attrs.style, `background:${colorFor('p1')}`);
    assert.equal(badge.attrs['aria-hidden'], 'true');
    assert.deepEqual(badge.children, []);
  }
});

test('a missing icon lookup falls back to the dot instead of breaking the row', () => {
  const badge = avatarBadge({ id: 'p1', avatar: 'cat' }, { el, icons: {} });
  assert.equal(badge.attrs.class, 'player-dot');
});

test('the badge reads the player row shape used by the game screens', () => {
  const fromRow = avatarBadge({ id: 'p2', name: 'Beto', avatar: 'rocket' }, { el, icons });
  assert.equal(fromRow.attrs.class, 'player-avatar');
  assert.deepEqual(fromRow.children, [{ svg: 'rocket' }]);
});
