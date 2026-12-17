import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { CARD_WARNING } from '../src/shared/text-privacy.js';

/**
 * Join screen and shared join/create boundary: a stored card-like value is
 * never reused, sent or echoed; a saved name that is just a nickname still
 * joins in one tap.
 */

function flatten(kids) {
  return kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
}

function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node !== 'object') return String(node);
  return (node.children ?? []).map(textOf).join(' ');
}

function makeNode(tag) {
  return {
    tag,
    children: [],
    className: '',
    value: '',
    disabled: false,
    _attrs: new Map(),
    _listeners: new Map(),
    focus() {},
    setAttribute(k, v) { this._attrs.set(k, String(v)); },
    getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; },
    addEventListener(type, fn) {
      const arr = this._listeners.get(type) ?? [];
      arr.push(fn);
      this._listeners.set(type, arr);
    },
    dispatchEvent(type) {
      for (const fn of this._listeners.get(type) ?? []) fn({ type, preventDefault() {} });
    },
    append(...kids) {
      for (const k of flatten(kids)) this.children.push(k);
    },
    replaceChildren(...kids) {
      this.children = [];
      this.append(...kids);
    },
  };
}

function makeEl(tag, attrs = {}, ...children) {
  const node = makeNode(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on') && typeof v === 'function') {
      node[k] = v;
      node.addEventListener(k.slice(2), v);
    } else if (typeof v === 'boolean') {
      if (v) node.setAttribute(k, '');
    } else if (v !== null && v !== undefined) {
      node.setAttribute(k, v);
    }
  }
  node.append(...flatten(children));
  return node;
}

function findAll(node, match, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (match(node)) out.push(node);
  for (const c of node.children ?? []) findAll(c, match, out);
  return out;
}

const m = {
  screens: {},
  goCalls: [],
  identityCalls: 0,
  rpcCalls: [],
  saveCalls: 0,
  savedName: 'Mari',
  savedAvatar: 'cat',
  savedNames: [],
  roomRow: { id: 'ABCD', state: 'lobby', config: { game: 'impostor' } },
  playersRows: [],
  inserts: [],
  state: {
    playerId: null,
    playerName: null,
    playerAvatar: 'cat',
    roomCode: null,
    isHost: true,
    game: null,
  },
  registerScreen(name, render) { m.screens[name] = render; },
  go(name, params = {}) { m.goCalls.push({ name, params }); },
  el: makeEl,
  musicButton: () => makeNode('button'),
  makeIcon: () => makeNode('svg'),
};
globalThis.__joinPrivacyMocks = m;

const SUPABASE_SRC = `
const g = () => globalThis.__joinPrivacyMocks;
export const ensurePlayerIdentity = async () => { g().identityCalls += 1; return 'pid'; };
export const supabase = {
  from(table) {
    const result = () => table === 'players'
      ? { data: g().playersRows, error: null }
      : { data: g().roomRow, error: null };
    return {
      select() { return this; },
      eq() { return this; },
      insert: async (row) => { g().inserts.push({ table, row }); return { data: row, error: null }; },
      then(onFulfilled, onRejected) { return Promise.resolve(result()).then(onFulfilled, onRejected); },
      maybeSingle: async () => result(),
    };
  },
  async rpc(name, args) {
    g().rpcCalls.push({ name, args });
    return { error: null };
  },
};
`;
const UI_SRC = `
const g = () => globalThis.__joinPrivacyMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params = {}) { g().go(name, params); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function musicButton() { return g().musicButton(); }
`;
const STATE_SRC = `
const g = () => globalThis.__joinPrivacyMocks;
export const state = g().state;
export function saveSession() { g().saveCalls += 1; }
`;
const ICONS_SRC = `
const g = () => globalThis.__joinPrivacyMocks;
export const icons = new Proxy({}, { get(_t) { return () => g().makeIcon(); } });
`;
const SAVED_SRC = `
const g = () => globalThis.__joinPrivacyMocks;
export const loadName = () => g().savedName;
export const saveName = (name) => { g().savedNames.push(name); g().savedName = name; };
export const loadAvatar = () => g().savedAvatar;
export const saveAvatar = (id) => { g().savedAvatar = id; };
export const savedIdentity = () => (g().savedName
  ? { name: g().savedName, avatar: g().savedAvatar ?? 'cat' }
  : null);
`;
const AVATARS_SRC = `export const AVATAR_IDS = ['cat', 'dog'];
export const normalizeAvatar = (v) => (v ?? null);`;
const VERSION_SRC = `export const isOutdated = async () => false; export const OUTDATED_MSG = 'old';`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/state.js')) return STATE_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/saved-name.js')) return SAVED_SRC;
  if (url.endsWith('/src/shared/avatars.js')) return AVATARS_SRC;
  if (url.endsWith('/src/shared/version.js')) return VERSION_SRC;
  return null;
}
registerHooks({
  load(url, context, nextLoad) {
    const source = pickMock(url);
    if (source != null) return { format: 'module', shortCircuit: true, source };
    return nextLoad(url, context);
  },
});

const { joinRoom, createRoom } = await import('../src/shared/screens/join.js');

const settle = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
};

const wireText = (tree) => {
  const parts = [textOf(tree)];
  for (const node of findAll(tree, () => true)) {
    for (const attr of ['aria-label', 'placeholder', 'title']) {
      const value = node.getAttribute?.(attr);
      if (value) parts.push(value);
    }
  }
  return parts.join(' ');
};

beforeEach(() => {
  m.goCalls.length = 0;
  m.rpcCalls.length = 0;
  m.identityCalls = 0;
  m.saveCalls = 0;
  m.savedNames.length = 0;
  m.inserts.length = 0;
  m.savedName = 'Mari';
  m.savedAvatar = 'cat';
  m.roomRow = { id: 'ABCD', state: 'lobby', config: { game: 'impostor' } };
  m.playersRows = [];
  m.state.playerId = null;
  m.state.playerName = null;
  m.state.playerAvatar = 'cat';
  m.state.roomCode = null;
  m.state.isHost = true;
  m.state.game = null;
});

test('join without name screen refuses a stored card-like name before sending or saving', async () => {
  for (const card of ['4111 1111 1111 1111', '4111-1111-1111-1111', '4111111111111111']) {
    m.goCalls.length = 0;
    m.rpcCalls.length = 0;
    m.identityCalls = 0;
    m.saveCalls = 0;
    m.savedNames.length = 0;
    m.savedName = card;
    m.savedAvatar = 'cat';
    m.state.playerName = null;
    m.state.roomCode = null;
    m.state.playerId = null;

    const tree = m.screens['join']({ roomCode: 'WXYZ' });
    await settle();

    assert.deepEqual(m.goCalls, [
      { name: 'name', params: { mode: 'join', roomCode: 'WXYZ', message: CARD_WARNING } },
    ]);
    assert.equal(m.identityCalls, 0);
    assert.equal(m.rpcCalls.length, 0, 'card-like saved name never reaches join_room');
    assert.equal(m.saveCalls, 0);
    assert.deepEqual(m.savedNames, []);
    assert.doesNotMatch(wireText(tree), /4111|1111/);
    assert.equal(m.state.roomCode, null);
  }
});

test('join without name screen refuses a card-like player name before falling back to a saved one', async () => {
  m.savedName = 'Mari';
  m.state.playerName = '0000 0000 0000 0000';
  const tree = m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  assert.deepEqual(m.goCalls, [
    { name: 'name', params: { mode: 'join', roomCode: 'WXYZ', message: CARD_WARNING } },
  ]);
  assert.equal(m.identityCalls, 0);
  assert.equal(m.rpcCalls.length, 0);
  assert.deepEqual(m.savedNames, []);
  assert.doesNotMatch(wireText(tree), /0000/);
});

test('stored names with permissive digits still join in one tap', async () => {
  for (const name of ['Ale123', 'Jugador99', 'Migthy-0']) {
    m.goCalls.length = 0;
    m.rpcCalls.length = 0;
    m.identityCalls = 0;
    m.saveCalls = 0;
    m.savedNames.length = 0;
    m.savedName = name;
    m.savedAvatar = 'cat';
    m.state.playerName = null;
    m.state.roomCode = null;
    m.state.playerId = null;

    m.screens['join']({ roomCode: 'WXYZ' });
    await settle();

    assert.equal(m.rpcCalls.length, 1);
    assert.deepEqual(m.rpcCalls[0], {
      name: 'join_room',
      args: { p_code: 'WXYZ', p_name: name, p_avatar: 'cat' },
    });
    assert.deepEqual(m.savedNames, [name]);
    assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
  }
});

test('without any saved name the join screen still opens the name screen', async () => {
  m.savedName = '';
  m.state.playerName = null;
  m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  assert.equal(m.identityCalls, 0);
  assert.equal(m.rpcCalls.length, 0);
  assert.deepEqual(m.goCalls, [{ name: 'name', params: { mode: 'join', roomCode: 'WXYZ' } }]);
});

test('joinRoom and createRoom refuse card-like names before touching the network', async () => {
  for (const card of ['4111 1111 1111 1111', '4111-1111-1111-1111']) {
    m.identityCalls = 0;
    m.rpcCalls.length = 0;
    m.inserts.length = 0;
    const joined = await joinRoom({ roomCode: 'WXYZ', playerName: card, avatar: 'cat' });
    assert.deepEqual(joined, { ok: false, kind: 'name', message: CARD_WARNING });
    assert.equal(m.identityCalls, 0);
    assert.equal(m.rpcCalls.length, 0);

    const created = await createRoom({ playerName: card, avatar: 'cat', game: 'impostor' });
    assert.deepEqual(created, { ok: false, kind: 'name', message: CARD_WARNING });
    assert.equal(m.identityCalls, 0);
    assert.deepEqual(m.inserts, []);
  }
});
