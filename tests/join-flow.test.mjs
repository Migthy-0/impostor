import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Mounts the real src/shared/screens/join.js with mocked UI/supabase modules:
 * the ticket flow (roomCode) auto-joins that room, including name-taken rename,
 * and the old manual code entry is unreachable (no input, no código wording).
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
  roomRow: { id: 'ABCD', state: 'lobby', config: { game: 'subasta' } },
  rpcError: null,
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
  from() {
    return {
      select() { return this; },
      eq() { return this; },
      maybeSingle: async () => ({ data: g().roomRow, error: null }),
    };
  },
  rpc: async (name, args) => {
    g().rpcCalls.push({ name, args });
    return { error: g().rpcError };
  },
};
`;
const UI_SRC = `
const g = () => globalThis.__joinMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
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
const SAVED_SRC = `export const loadAvatar = () => null;`;
const AVATARS_SRC = `export const normalizeAvatar = (v) => (v ?? null);`;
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
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

beforeEach(() => {
  m.goCalls.length = 0;
  m.rpcCalls.length = 0;
  m.identityCalls = 0;
  m.saveCalls = 0;
  m.rpcError = null;
  m.roomRow = { id: 'ABCD', state: 'lobby', config: { game: 'subasta' } };
  m.state.playerId = null;
  m.state.playerName = 'Mari';
  m.state.playerAvatar = 'cat';
  m.state.roomCode = null;
  m.state.isHost = true;
  m.state.game = null;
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

test('a preselected roomCode joins that room directly (ticket flow)', async () => {
  m.roomRow = { id: 'WXYZ', state: 'lobby', config: { game: 'impostor' } };
  const tree = m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  const inputs = findAll(tree, (n) => n.tag === 'input');
  assert.equal(inputs.length, 0, 'ticket flow does not show the manual code field');
  assertNoBannedCopy(tree, 'ticket join');
  assert.equal(m.rpcCalls.length, 1);
  assert.equal(m.rpcCalls[0].args.p_code, 'WXYZ');
  assert.equal(m.state.roomCode, 'WXYZ');
  assert.equal(m.state.game, 'impostor');
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

test('a raw RPC failure never leaks IA/AI wording and keeps the player on join', async () => {
  m.roomRow = { id: 'WXYZ', state: 'lobby', config: { game: 'impostor' } };
  m.rpcError = {
    message: 'La IA no está configurada en el servidor (falta GEMINI_API_KEY).',
    code: 'P0001',
  };
  const tree = m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  const hint = findAll(tree, (n) => n.tag === 'p' && n.getAttribute('role') === 'status')[0];
  assert.ok(hint, 'join status line missing');
  assert.equal(textOf(hint).trim(), 'No se pudo entrar a la sala. Intenta de nuevo.');
  assert.doesNotMatch(wireText(tree), /\bIA\b|\bAI\b|inteligencia artificial|GEMINI_API_KEY/i);
  assert.equal(findAll(tree, (n) => n.tag === 'input').length, 0, 'a generic failure must not open the rename box');
  assert.equal(m.goCalls.length, 0);
});

test('a taken name in the ticket flow shows the rename box and retries the same room', async () => {
  m.roomRow = { id: 'WXYZ', state: 'lobby', config: { game: 'impostor' } };
  m.rpcError = { message: 'Ese nombre ya está en la sala. Elige otro.' };
  const tree = m.screens['join']({ roomCode: 'WXYZ' });
  await settle();

  assert.equal(m.goCalls.length, 0, 'must not enter the lobby with a refused name');
  const other = findAll(tree, (n) => n.tag === 'input' && n.getAttribute('placeholder') === 'Otro nombre')[0];
  assert.ok(other, 'rename input missing after a taken name');
  assertNoBannedCopy(tree, 'rename flow');
  other.value = 'Mari2';
  const retry = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Entrar con otro nombre'))[0];
  assert.ok(retry, 'rename retry button missing');

  m.rpcError = null;
  retry.onclick();
  await settle();

  assert.equal(m.rpcCalls.length, 2);
  assert.equal(m.rpcCalls[1].args.p_code, 'WXYZ');
  assert.equal(m.rpcCalls[1].args.p_name, 'Mari2');
  assert.equal(m.state.roomCode, 'WXYZ');
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});
