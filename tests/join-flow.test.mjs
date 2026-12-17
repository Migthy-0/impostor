import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Mounts the real src/shared/screens/join.js with mocked UI/supabase modules:
 * the ticket flow (roomCode) auto-joins that room with the saved identity (or
 * the default first icon when no avatar was picked), including name-taken
 * rename; full/locked/gone/network failures stay in Spanish with a way back.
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

function wireText(tree) {
  const parts = [textOf(tree)];
  for (const node of findAll(tree, () => true)) {
    for (const attr of ['aria-label', 'placeholder', 'title']) {
      const value = node.getAttribute?.(attr);
      if (value) parts.push(value);
    }
  }
  return parts.join(' ');
}

function assertNoBannedCopy(tree, context) {
  const copy = wireText(tree);
  assert.doesNotMatch(copy, /código/i, `${context}: copy must not mention código`);
  assert.doesNotMatch(copy, /\bIA\b/, `${context}: copy must not mention IA`);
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
  roomRow: { id: 'ABCD', state: 'lobby', config: { game: 'subasta' } },
  playersRows: [],
  roomError: null,
  playersError: null,
  rpcError: null,
  rpcThrows: false,
  state: {
    playerId: null,
    playerName: 'Mari',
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
globalThis.__joinMocks = m;

const SUPABASE_SRC = `
const g = () => globalThis.__joinMocks;
export const ensurePlayerIdentity = async () => { g().identityCalls += 1; return 'pid'; };
export const supabase = {
  from(table) {
    const result = () => table === 'players'
      ? { data: g().playersRows, error: g().playersError }
      : { data: g().roomRow, error: g().roomError };
    return {
      select() { return this; },
      eq() { return this; },
      then(onFulfilled, onRejected) { return Promise.resolve(result()).then(onFulfilled, onRejected); },
      maybeSingle: async () => result(),
    };
  },
  async rpc(name, args) {
    g().rpcCalls.push({ name, args });
    if (g().rpcThrows) throw new Error('network down');
    return { error: g().rpcError };
  },
};
`;
const UI_SRC = `
const g = () => globalThis.__joinMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params = {}) { g().go(name, params); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function musicButton() { return g().musicButton(); }
`;
const STATE_SRC = `
const g = () => globalThis.__joinMocks;
export const state = g().state;
export function saveSession() { g().saveCalls += 1; }
`;
const ICONS_SRC = `
const g = () => globalThis.__joinMocks;
export const icons = new Proxy({}, { get(_t) { return () => g().makeIcon(); } });
`;
const SAVED_SRC = `
const g = () => globalThis.__joinMocks;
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

await import('../src/shared/screens/join.js');

const settle = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
};

const statusOf = (tree) => findAll(tree, (n) => n.tag === 'p' && n.getAttribute('role') === 'status')[0];

beforeEach(() => {
  m.goCalls.length = 0;
  m.rpcCalls.length = 0;
  m.identityCalls = 0;
  m.saveCalls = 0;
  m.savedName = 'Mari';
  m.savedAvatar = 'cat';
  m.savedNames.length = 0;
  m.roomRow = { id: 'ABCD', state: 'lobby', config: { game: 'subasta' } };
  m.playersRows = [];
  m.roomError = null;
  m.playersError = null;
  m.rpcError = null;
  m.rpcThrows = false;
  m.state.playerId = null;
  m.state.playerName = 'Mari';
  m.state.playerAvatar = 'cat';
  m.state.roomCode = null;
  m.state.isHost = true;
  m.state.game = null;
});

test('join root carries the page game hook (basta, subasta, impostor)', () => {
  for (const game of ['basta', 'subasta', 'impostor']) {
    m.state.game = game;
    const tree = m.screens['join']({});
    assert.equal(tree.getAttribute('data-game'), game, `${game} join root has the data-game hook`);
    assert.ok(String(tree.className).split(/\s+/).includes('screen'), `${game} join root is the .screen element`);
  }
});

test('join without a room has no manual code entry and sends the player back to the cartelera', async () => {
  const tree = m.screens['join']({});
  await settle();

  assert.equal(findAll(tree, (n) => n.tag === 'input').length, 0, 'manual code input must be gone');
  assert.equal(findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Entrar')).length, 0, 'manual Entrar must be gone');
  assert.equal(m.identityCalls, 0, 'opening join without a room must not touch Supabase');
  assert.equal(m.rpcCalls.length, 0, 'opening join without a room must not call join_room');
  assert.match(textOf(tree), /Elige una sala en la cartelera\./);
  assertNoBannedCopy(tree, 'join fallback');

  const back = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Volver'))[0];
  assert.ok(back, 'join fallback lost its Volver button');
  back.onclick();
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);
});

test('a preselected roomCode joins that room directly (one-tap ticket flow)', async () => {
  m.roomRow = { id: 'WXYZ', state: 'lobby', config: { game: 'impostor' } };
  const tree = m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  const inputs = findAll(tree, (n) => n.tag === 'input');
  assert.equal(inputs.length, 0, 'ticket flow does not show the manual code field');
  assertNoBannedCopy(tree, 'ticket join');
  assert.equal(m.identityCalls, 1);
  assert.equal(m.rpcCalls.length, 1);
  assert.deepEqual(m.rpcCalls[0], {
    name: 'join_room',
    args: { p_code: 'WXYZ', p_name: 'Mari', p_avatar: 'cat' },
  });
  assert.equal(m.state.playerId, 'pid');
  assert.equal(m.state.roomCode, 'WXYZ');
  assert.equal(m.state.isHost, false);
  assert.equal(m.state.game, 'impostor');
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

test('saved name alone joins in one tap using the default first icon', async () => {
  m.state.playerName = null;
  m.state.playerAvatar = null;
  m.savedAvatar = null;
  m.roomRow = { id: 'WXYZ', state: 'lobby', config: { game: 'subasta' } };
  const tree = m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  assert.equal(m.rpcCalls.length, 1);
  assert.equal(m.rpcCalls[0].args.p_name, 'Mari');
  assert.equal(m.rpcCalls[0].args.p_avatar, 'cat', 'missing avatar falls back to the first icon');
  assert.equal(m.state.playerName, 'Mari');
  assert.equal(m.state.roomCode, 'WXYZ');
  assert.equal(m.state.game, 'subasta');
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

test('a raw RPC failure never leaks IA/AI wording and keeps the player on join with a way back', async () => {
  m.roomRow = { id: 'WXYZ', state: 'lobby', config: { game: 'impostor' } };
  m.rpcError = {
    message: 'La IA no está configurada en el servidor (falta GEMINI_API_KEY).',
    code: 'P0001',
  };
  const tree = m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  const hint = statusOf(tree);
  assert.ok(hint, 'join status line missing');
  assert.equal(textOf(hint).trim(), 'No se pudo entrar a la sala. Intenta de nuevo.');
  assert.doesNotMatch(wireText(tree), /\bIA\b|\bAI\b|inteligencia artificial|GEMINI_API_KEY/i);
  assert.equal(findAll(tree, (n) => n.tag === 'input').length, 0, 'a generic failure must not open the rename box');
  assert.equal(m.goCalls.length, 0);
  const back = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Volver'))[0];
  assert.ok(back, 'network failure keeps a way back');
  back.onclick();
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);
});

test('a network failure while reading the room shows a clear Spanish error and keeps the player on join', async () => {
  m.roomRow = { id: 'WXYZ', state: 'lobby', config: { game: 'impostor' } };
  m.roomError = { message: 'Failed to fetch' };
  const tree = m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  const hint = statusOf(tree);
  assert.equal(textOf(hint).trim(), 'No se pudo entrar a la sala. Intenta de nuevo.');
  assert.equal(m.rpcCalls.length, 0);
  assert.equal(m.goCalls.length, 0);
  assert.ok(findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Volver'))[0]);
});

test('a full room is refused in the join flow with a clear Spanish error', async () => {
  m.roomRow = { id: 'WXYZ', state: 'lobby', config: { game: 'impostor' } };
  m.playersRows = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, name: `J${i}` }));
  const tree = m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  assert.equal(textOf(statusOf(tree)).trim(), 'La sala está llena.');
  assert.equal(m.rpcCalls.length, 0, 'a full room never calls join_room');
  assert.equal(m.goCalls.length, 0);
});

test('a locked/started room is refused in the join flow with a clear Spanish error', async () => {
  m.roomRow = { id: 'WXYZ', state: 'playing', config: { game: 'impostor' } };
  const tree = m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  assert.equal(textOf(statusOf(tree)).trim(), 'La partida ya empezó.');
  assert.equal(m.rpcCalls.length, 0);
  assert.equal(m.goCalls.length, 0);
});

test('a room that no longer exists is refused with a clear Spanish error', async () => {
  m.roomRow = null;
  const tree = m.screens['join']({ roomCode: 'GONE' });
  await settle();

  assert.equal(textOf(statusOf(tree)).trim(), 'Esa sala ya no existe.');
  assert.equal(m.rpcCalls.length, 0);
  assert.equal(m.goCalls.length, 0);
});

test('a taken name with the saved identity goes to the name screen with the calm duplicate message', async () => {
  m.roomRow = { id: 'WXYZ', state: 'lobby', config: { game: 'impostor' } };
  m.rpcError = { message: 'Ese nombre ya está en la sala. Elige otro.' };
  const tree = m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  assert.equal(m.state.roomCode, null, 'must not enter the lobby with a refused name');
  assert.equal(
    findAll(tree, (n) => n.tag === 'input' && n.getAttribute('placeholder') === 'Otro nombre').length,
    0,
    'a taken name goes back to the name screen instead of an inline rename box',
  );
  assert.deepEqual(m.goCalls, [
    {
      name: 'name',
      params: {
        mode: 'join',
        roomCode: 'WXYZ',
        message: 'Ese nombre ya está en la sala. Elige otro.',
      },
    },
  ]);
});

test('join without any saved name sends the player to the name screen instead of joining', async () => {
  m.savedName = '';
  m.state.playerName = null;
  m.roomRow = { id: 'WXYZ', state: 'lobby', config: { game: 'impostor' } };
  m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  assert.equal(m.identityCalls, 0, 'must not touch Supabase without a name');
  assert.equal(m.rpcCalls.length, 0);
  assert.deepEqual(m.goCalls, [{ name: 'name', params: { mode: 'join', roomCode: 'WXYZ' } }]);
});
