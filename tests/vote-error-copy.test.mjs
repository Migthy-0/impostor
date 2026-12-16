import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Mounts the real Impostor vote/result screens in Node with mocked UI,
 * Supabase and realtime modules. Focuses on the raw client error paths:
 * cast-vote and round-action failures must show friendly Spanish without
 * leaking provider/IA wording, while their success paths keep working.
 */

function flatten(kids) {
  return kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
}

function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node !== 'object') return String(node);
  return (node.children ?? []).map(textOf).join(' ');
}

function classList(node) {
  const tokens = () => new Set(String(node.className).split(/\s+/).filter(Boolean));
  return {
    add(...t) { node.className = [...new Set([...tokens(), ...t])].join(' '); },
    remove(...t) { const s = tokens(); for (const x of t) s.delete(x); node.className = [...s].join(' '); },
    contains(t) { return tokens().has(t); },
    toggle(t, force) {
      const s = tokens();
      const want = force === undefined ? !s.has(t) : force;
      if (want) s.add(t); else s.delete(t);
      node.className = [...s].join(' ');
      return want;
    },
  };
}

function makeNode(tag, attrs = {}) {
  const node = {
    tag,
    className: attrs.class ?? '',
    attrs: { ...attrs },
    children: [],
    _listeners: {},
    disabled: false,
    hidden: false,
    isConnected: true,
  };
  node.classList = classList(node);
  node.onclick = typeof attrs.onclick === 'function' ? attrs.onclick : null;
  node.onkeydown = typeof attrs.onkeydown === 'function' ? attrs.onkeydown : null;
  node.append = (...kids) => {
    for (const k of flatten(kids)) node.children.push(k);
  };
  node.replaceChildren = (...kids) => {
    node.children = flatten(kids);
  };
  node.setAttribute = (name, value) => {
    node.attrs[name] = String(value);
    if (name === 'class') node.className = String(value);
  };
  node.getAttribute = (name) => (name in node.attrs ? String(node.attrs[name]) : null);
  node.removeAttribute = (name) => { delete node.attrs[name]; };
  node.addEventListener = (type, cb) => { (node._listeners[type] ??= []).push(cb); };
  node.removeEventListener = () => {};
  node.dispatch = (type, event = {}) => {
    for (const cb of [...(node._listeners[type] ?? [])]) cb(event);
  };
  node.focus = () => {};
  node.querySelectorAll = (sel) =>
    sel === 'button'
      ? descendants(node).filter((n) => n.tag === 'button')
      : [];
  Object.defineProperty(node, 'textContent', {
    get() { return node.children.map((c) => (typeof c === 'object' ? c.textContent : String(c))).join(''); },
    set(v) { node.children = v === '' || v === null || v === undefined ? [] : [String(v)]; },
    configurable: true,
  });
  return node;
}

function descendants(node, out = []) {
  for (const c of node.children ?? []) {
    if (c && typeof c === 'object') {
      out.push(c);
      descendants(c, out);
    }
  }
  return out;
}

function el(tag, attrs = {}, ...children) {
  const node = makeNode(tag, attrs);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2), v);
      node[k] = v;
    }
  }
  node.append(...flatten(children));
  return node;
}

function findByClass(root, cls) {
  return descendants(root).find((n) => (n.className || '').split(/\s+/).includes(cls));
}

function findButtonByText(root, text) {
  return descendants(root).find((n) => n.tag === 'button' && n.textContent.includes(text));
}

const doc = {
  body: makeNode('body'),
  addEventListener() {},
  removeEventListener() {},
  querySelector() { return null; },
  createElement(tag) { return makeNode(tag); },
};
Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => null, setItem() {}, removeItem() {} },
  configurable: true,
});

const m = {
  screens: {},
  goCalls: [],
  channels: [],
  playersResult: { data: [], error: null },
  roomsResult: { data: null, error: null },
  handsResult: { data: null, error: null },
  invoke: null,
  state: {
    playerId: 'p1',
    playerName: 'Ana',
    roomCode: 'CODE',
    isHost: false,
    channel: null,
    roundStartedAt: '2026-01-01T00:00:00.000Z',
    roomPlayers: [],
    notice: null,
    rpcCalls: [],
  },
  makeIcon(tag = 'svg') { return makeNode(tag); },
  registerScreen(name, render) { m.screens[name] = render; },
  go(name, params = {}) { m.goCalls.push({ name, params }); },
};
globalThis.__voteMocks = m;

const SUPABASE_SRC = `
const g = () => globalThis.__voteMocks;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabaseImpl[prop]; },
});
export const freshChannel = (name) => g().supabaseImpl.channel(name);
`;
const UI_SRC = `
const g = () => globalThis.__voteMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function topbar() { return g().el('nav', { class: 'topbar' }); }
`;
const STATE_SRC = `
const g = () => globalThis.__voteMocks;
export const state = g().state;
export const leaveRoom = async () => {};
export const isRoomDeleted = () => false;
export const startRoomHeartbeat = () => {};
export const startHostWatch = () => {};
export const ensureRoundStartedAt = async () => {};
`;
const ICONS_SRC = `
const g = () => globalThis.__voteMocks;
export const icons = new Proxy({}, { get() { return (cls = 'ic') => g().makeIcon('svg'); } });
`;
const AVATARS_SRC = `export const avatarBadge = () => null;`;
const VERSION_SRC = `export const isOutdated = async () => false; export const OUTDATED_MSG = 'old';`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/state.js')) return STATE_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/avatars.js')) return AVATARS_SRC;
  if (url.endsWith('/src/shared/version.js')) return VERSION_SRC;
  if (url.endsWith('/src/games/impostor/partida.css')) return 'export {};';
  return null;
}

registerHooks({
  load(url, context, nextLoad) {
    const source = pickMock(url);
    if (source != null) return { format: 'module', shortCircuit: true, source };
    return nextLoad(url, context);
  },
});

m.el = el;
await import('../src/games/impostor/screens/vote.js');

function makeSupabase() {
  const impl = {
    from(table) {
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        order() { return builder; },
        maybeSingle: async () => resolveTable(table),
        single: async () => resolveTable(table),
        then(onFulfilled, onRejected) { return Promise.resolve(resolveTable(table)).then(onFulfilled, onRejected); },
      };
      return builder;
    },
    channel(name) {
      const ch = {
        name,
        handlers: [],
        on(type, filter, cb) { ch.handlers.push({ type, filter, cb }); return ch; },
        subscribe() { return ch; },
        unsubscribe() { return ch; },
      };
      m.channels.push(ch);
      return ch;
    },
    functions: {
      invoke(name, opts) {
        assert.ok(typeof m.invoke === 'function', 'test did not configure functions.invoke');
        return m.invoke(name, opts);
      },
    },
    rpc: async (name, args) => ({ data: null, error: null }),
  };
  function resolveTable(table) {
    if (table === 'players') return m.playersResult;
    if (table === 'rooms') return m.roomsResult;
    if (table === 'hands') return m.handsResult;
    return { data: null, error: null };
  }
  return impl;
}

const settle = async () => {
  for (let i = 0; i < 16; i += 1) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
};

beforeEach(() => {
  m.goCalls.length = 0;
  m.channels.length = 0;
  m.invoke = null;
  m.playersResult = { data: [], error: null };
  m.roomsResult = { data: null, error: null };
  m.handsResult = { data: null, error: null };
  m.state.playerId = 'p1';
  m.state.playerName = 'Ana';
  m.state.roomCode = 'CODE';
  m.state.isHost = false;
  m.state.channel = null;
  m.state.roundStartedAt = '2026-01-01T00:00:00.000Z';
  m.state.roomPlayers = [];
  m.state.notice = null;
  m.state.rpcCalls = [];
  doc.body.replaceChildren();
  m.supabaseImpl = makeSupabase();
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 1_000_000 });
});

afterEach(() => {
  mock.timers.reset();
});

test('cast-vote failure shows friendly copy without IA/AI and re-enables voting', async () => {
  m.playersResult = {
    data: [
      { id: 'p1', name: 'Ana', avatar: null },
      { id: 'p2', name: 'Luis', avatar: null },
    ],
    error: null,
  };
  m.roomsResult = { data: { config: { vote_deadline: 1_000_000 + 60_000 } }, error: null };
  m.invoke = async (name) => {
    assert.equal(name, 'cast-vote');
    return {
      data: null,
      error: new Error('La IA no está configurada en el servidor (falta GEMINI_API_KEY).'),
    };
  };

  const screen = m.screens['vote']();
  await settle();
  const voteBtn = findButtonByText(screen, 'Luis');
  assert.ok(voteBtn, 'target vote button missing');
  voteBtn.onclick();
  await settle();

  const err = findByClass(screen, 'vote-error');
  assert.ok(err, 'inline vote error missing');
  assert.equal(err.textContent.trim(), 'No se pudo votar. Intenta de nuevo.');
  assert.doesNotMatch(err.textContent, /\bIA\b|\bAI\b|inteligencia artificial|GEMINI_API_KEY/i);
  const buttons = descendants(screen).filter((n) => n.tag === 'button' && n.classList.contains('vote-btn'));
  assert.ok(buttons.length >= 2, 'vote buttons missing');
  assert.ok(buttons.every((b) => b.disabled === false), 'vote buttons must be enabled again after a failure');
});

test('cast-vote success still records the vote and shows progress', async () => {
  m.playersResult = {
    data: [
      { id: 'p1', name: 'Ana', avatar: null },
      { id: 'p2', name: 'Luis', avatar: null },
    ],
    error: null,
  };
  m.roomsResult = { data: { config: { vote_deadline: 1_000_000 + 60_000 } }, error: null };
  m.invoke = async (name, opts) => {
    assert.equal(name, 'cast-vote');
    assert.deepEqual(opts.body, { room_code: 'CODE', target: 'p2' });
    return { data: { ok: true, votes_cast: 1, expected: 2, done: false }, error: null };
  };

  const screen = m.screens['vote']();
  await settle();
  const voteBtn = findButtonByText(screen, 'Luis');
  assert.ok(voteBtn, 'target vote button missing');
  voteBtn.onclick();
  await settle();

  assert.match(textOf(screen), /Tu voto quedó registrado \(1 de 2\)/);
  assert.equal(findByClass(screen, 'vote-error'), undefined);
  assert.ok(voteBtn.disabled, 'the chosen button stays disabled while waiting');
  assert.equal(m.goCalls.length, 0);
});

test('round-action failure shows friendly copy without IA/AI and restores the host controls', async () => {
  m.state.isHost = true;
  m.roomsResult = {
    data: {
      config: {
        result: {
          phase: 'eliminated',
          eliminated: { id: 'p2', name: 'Luis' },
          votes: [{ id: 'p2', name: 'Luis', avatar: null, votes: 1 }],
        },
      },
    },
    error: null,
  };
  m.handsResult = { data: { is_impostor: false }, error: null };
  m.invoke = async (name, opts) => {
    assert.equal(name, 'round-action');
    assert.deepEqual(opts.body, { room_code: 'CODE', action: 'next-vote' });
    return { data: null, error: new Error('La IA llegó a su límite por ahora. Intenta de nuevo.') };
  };

  const screen = m.screens['result']();
  await settle();
  const next = findButtonByText(screen, 'Otra votación');
  assert.ok(next, 'host next-vote button missing');
  next.onclick();
  await settle();

  const err = findByClass(screen, 'vote-error');
  assert.ok(err, 'inline round-action error missing');
  assert.equal(err.textContent.trim(), 'No se pudo continuar. Intenta de nuevo.');
  assert.doesNotMatch(err.textContent, /\bIA\b|\bAI\b|inteligencia artificial/i);
  const restored = findButtonByText(screen, 'Otra votación');
  assert.ok(restored, 'host controls must be restored after the failure');
  assert.equal(restored.disabled, false);
});

test('round-action success still invokes the server and keeps waiting for realtime', async () => {
  m.state.isHost = true;
  m.roomsResult = {
    data: {
      config: {
        result: {
          phase: 'eliminated',
          eliminated: { id: 'p2', name: 'Luis' },
          votes: [{ id: 'p2', name: 'Luis', avatar: null, votes: 1 }],
        },
      },
    },
    error: null,
  };
  m.handsResult = { data: { is_impostor: false }, error: null };
  let called = 0;
  m.invoke = async (name, opts) => {
    assert.equal(name, 'round-action');
    assert.deepEqual(opts.body, { room_code: 'CODE', action: 'next-vote' });
    called += 1;
    return { data: { ok: true }, error: null };
  };

  const screen = m.screens['result']();
  await settle();
  const next = findButtonByText(screen, 'Otra votación');
  assert.ok(next, 'host next-vote button missing');
  next.onclick();
  await settle();

  assert.equal(called, 1);
  assert.equal(findByClass(screen, 'vote-error'), undefined);
  assert.equal(m.goCalls.length, 0, 'realtime drives navigation, not the button handler');
});
