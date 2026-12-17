import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Mounts the real src/shared/screens/name.js (with the real avatar-picker and
 * avatars modules) in Node with mocked UI/supabase/saved-name dependencies.
 * Asserts on the public screen tree: cartelera copy (code-free, no AI mention),
 * name ticket counter, avatar gallery, error state and routing.
 */

function flatten(kids) {
  return kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
}

function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node !== 'object') return String(node);
  return (node.children ?? []).map(textOf).join(' ');
}

function makeNode(tag, attrs = {}) {
  const node = {
    tag,
    parentNode: null,
    children: [],
    _attrs: new Map(),
    _listeners: new Map(),
    _className: '',
    value: '',
    disabled: false,
    hidden: false,
  };
  const classes = new Set();
  Object.defineProperty(node, 'className', {
    get() { return node._className; },
    set(v) {
      node._className = String(v ?? '');
      classes.clear();
      for (const t of node._className.split(/\s+/).filter(Boolean)) classes.add(t);
    },
  });
  node.classList = {
    add(...ts) { for (const t of ts) classes.add(t); node._className = [...classes].join(' '); },
    remove(...ts) { for (const t of ts) classes.delete(t); node._className = [...classes].join(' '); },
    toggle(t, force) {
      const on = force === undefined ? !classes.has(t) : Boolean(force);
      if (on) classes.add(t); else classes.delete(t);
      node._className = [...classes].join(' ');
      return on;
    },
    contains(t) { return classes.has(t); },
  };
  Object.defineProperty(node, 'textContent', {
    get() { return textOf(node); },
    set(v) {
      node.children = v === '' || v === null || v === undefined ? [] : [String(v)];
    },
  });
  node.setAttribute = (k, v) => {
    if (k === 'hidden') node.hidden = true;
    node._attrs.set(k, String(v));
    if (k === 'class') node.className = v;
    if (k === 'value') node.value = String(v);
  };
  node.getAttribute = (k) => (node._attrs.has(k) ? node._attrs.get(k) : null);
  node.hasAttribute = (k) => node._attrs.has(k);
  node.removeAttribute = (k) => node._attrs.delete(k);
  node.addEventListener = (type, fn) => {
    const arr = node._listeners.get(type) ?? [];
    arr.push(fn);
    node._listeners.set(type, arr);
  };
  node.removeEventListener = () => {};
  node.dispatchEvent = (event) => {
    const ev = { type: event.type ?? 'click', preventDefault() {}, ...event };
    for (const fn of node._listeners.get(ev.type) ?? []) fn(ev);
  };
  node.append = (...kids) => {
    for (const k of kids.flat(Infinity)) {
      if (k === null || k === undefined || k === false) continue;
      if (typeof k === 'object') {
        k.parentNode = node;
        node.children.push(k);
      } else node.children.push(String(k));
    }
  };
  node.replaceChildren = (...kids) => {
    node.children = [];
    node.append(...kids);
  };
  node.focus = () => { globalThis.document.activeElement = node; };
  if (attrs.class) node.className = attrs.class;
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') continue;
    node.setAttribute(k, v);
  }
  return node;
}

function makeEl(tag, attrs = {}, ...children) {
  const node = makeNode(tag, attrs);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (k === 'class') continue;
    if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2), v);
      node[k] = v;
    } else if (typeof v === 'boolean') {
      if (v) node.setAttribute(k, '');
    }
  }
  node.append(...flatten(children));
  return node;
}

function findAll(node, match, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (match(node)) out.push(node);
  for (const child of node.children ?? []) findAll(child, match, out);
  return out;
}

const hasClass = (node, name) => Boolean(node.classList?.contains(name));
const byTag = (tree, tag) => findAll(tree, (n) => n.tag === tag);

const doc = {
  activeElement: null,
  createElement(tag) { return makeNode(tag); },
  querySelector() { return null; },
  addEventListener() {},
  removeEventListener() {},
};
Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    _store: {},
    getItem(k) { return this._store[k] ?? null; },
    setItem(k, v) { this._store[k] = String(v); },
    removeItem(k) { delete this._store[k]; },
  },
  configurable: true,
});

const m = {
  screens: {},
  goCalls: [],
  navigateCalls: [],
  identityCalls: 0,
  saveSessionCalls: 0,
  savedNames: [],
  savedAvatars: [],
  storedName: '',
  storedAvatar: null,
  state: {
    playerId: null,
    playerName: null,
    playerAvatar: null,
    roomCode: null,
    isHost: false,
    game: 'impostor',
  },
  supabase: {
    rooms: { data: null, error: null, insertError: null, inserts: [] },
    players: { data: [], error: null, insertError: null, inserts: [] },
    rpcCalls: [],
    rpcError: null,
    rpcThrows: false,
    from(table) {
      const bucket = () => m.supabase[table];
      return {
        select() { return this; },
        eq() { return this; },
        order() { return this; },
        maybeSingle: async () => ({ data: bucket().data, error: bucket().error }),
        single: async () => ({ data: bucket().data, error: bucket().error }),
        insert: async (row) => {
          bucket().inserts.push(row);
          if (bucket().insertError) return { error: bucket().insertError };
          return { data: row, error: null };
        },
        then(onFulfilled, onRejected) {
          return Promise.resolve({ data: bucket().data, error: bucket().error }).then(onFulfilled, onRejected);
        },
      };
    },
    async rpc(name, args) {
      m.supabase.rpcCalls.push({ name, args });
      if (m.supabase.rpcThrows) throw new Error('network down');
      return { error: m.supabase.rpcError };
    },
  },
  registerScreen(name, render) { m.screens[name] = render; },
  go(name, params = {}) { m.goCalls.push({ name, params }); },
  navigateTo(href) { m.navigateCalls.push(href); },
  el: makeEl,
  musicButton: () => makeNode('button', { class: 'music-btn', 'aria-label': 'Música' }),
  makeIcon: (name) => makeNode('svg', { class: 'ic', 'data-icon': name }),
};
globalThis.__nameMocks = m;

const SUPABASE_SRC = `
const g = () => globalThis.__nameMocks;
export const describe = () => 'ok';
export const supabase = {
  from: (t) => g().supabase.from(t),
  rpc: (name, args) => g().supabase.rpc(name, args),
};
export const ensurePlayerIdentity = async () => { g().identityCalls += 1; return 'pid'; };
`;
const UI_SRC = `
const g = () => globalThis.__nameMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function navigateTo(href) { g().navigateTo(href); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function musicButton() { return g().musicButton(); }
export function topbar() { return g().el('nav', { class: 'topbar' }); }
`;
const STATE_SRC = `
const g = () => globalThis.__nameMocks;
export const state = g().state;
export function saveSession() { g().saveSessionCalls += 1; }
`;
const ICONS_SRC = `
const g = () => globalThis.__nameMocks;
export const icons = new Proxy({}, { get(_t, prop) { return () => g().makeIcon(prop); } });
export const CATEGORY_ICONS = {};
`;
const SAVED_SRC = `
const g = () => globalThis.__nameMocks;
export const loadName = () => g().storedName;
export const saveName = (name) => { g().savedNames.push(name); g().storedName = name; };
export const loadAvatar = () => g().storedAvatar;
export const saveAvatar = (id) => { g().savedAvatars.push(id); g().storedAvatar = id; };
export const savedIdentity = () => (g().storedName
  ? { name: g().storedName, avatar: g().storedAvatar ?? 'cat' }
  : null);
`;
const VERSION_SRC = `export const isOutdated = async () => false; export const OUTDATED_MSG = 'old';`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/state.js')) return STATE_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/saved-name.js')) return SAVED_SRC;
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

await import('../src/shared/screens/name.js');

const settle = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
};

beforeEach(() => {
  m.goCalls.length = 0;
  m.navigateCalls.length = 0;
  m.identityCalls = 0;
  m.saveSessionCalls = 0;
  m.savedNames.length = 0;
  m.savedAvatars.length = 0;
  m.storedName = '';
  m.storedAvatar = null;
  m.state.playerId = null;
  m.state.playerName = null;
  m.state.playerAvatar = null;
  m.state.roomCode = null;
  m.state.isHost = false;
  m.state.game = 'impostor';
  m.supabase.rooms = { data: null, error: null, insertError: null, inserts: [] };
  m.supabase.players = { data: [], error: null, insertError: null, inserts: [] };
  m.supabase.rpcCalls.length = 0;
  m.supabase.rpcError = null;
  m.supabase.rpcThrows = false;
  doc.activeElement = null;
});

test('host name screen is the cartelera poster: PONTE UN NOMBRE, code-free copy, counter, avatar gallery', () => {
  const tree = m.screens['name']({ mode: 'host' });
  const text = textOf(tree);
  assert.match(text, /Ponte un/);
  assert.match(text, /nombre/);
  assert.match(text, /Vas a crear una sala/);
  assert.match(text, /Crea tu sala\./);
  assert.doesNotMatch(text, /código/i, 'create mode must not mention the room code');
  assert.doesNotMatch(text, /\bIA\b|inteligencia artificial/i);

  const title = findAll(tree, (n) => hasClass(n, 'topbar-title'))[0];
  assert.ok(title, 'topbar title missing');
  assert.equal(title.textContent.trim(), 'Migthy Games');
  const back = findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'back'))[0];
  assert.ok(back);
  assert.match(textOf(back), /Volver/);

  const input = findAll(tree, (n) => n.tag === 'input' && n.getAttribute('placeholder') === 'Tu nombre')[0];
  assert.ok(input, 'name input missing');
  assert.equal(input.getAttribute('maxlength'), '16');
  input.value = 'Mari';
  input.dispatchEvent({ type: 'input' });
  const count = findAll(tree, (n) => hasClass(n, 'name-count'))[0];
  assert.equal(count.textContent, '4/16', 'counter must track the 16-char limit');

  const options = findAll(tree, (n) => n.tag === 'button' && n.getAttribute('role') === 'radio');
  assert.equal(options.length, 16, 'gallery must render 16 avatar options');
  const crown = options.find((b) => b.getAttribute('data-avatar') === 'crown');
  assert.ok(crown);
  crown.dispatchEvent({ type: 'click' });
  assert.equal(crown.getAttribute('aria-checked'), 'true');
  assert.deepEqual(m.savedAvatars, ['crown']);
  assert.equal(m.state.playerAvatar, 'crown');
  assert.ok(findAll(tree, (n) => hasClass(n, 'name-av-sticker'))[0], 'avatar sticker missing');
});

test('empty name shows the artboard error state and does not navigate or create anything', async () => {
  const tree = m.screens['name']({ mode: 'host' });
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = '   ';
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  const status = findAll(tree, (n) => hasClass(n, 'status-line'))[0];
  assert.match(textOf(status), /Escribe tu nombre para continuar/);
  const ticket = findAll(tree, (n) => hasClass(n, 'name-ticket'))[0];
  assert.equal(ticket.getAttribute('data-state'), 'error');
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  assert.equal(m.identityCalls, 0);
  assert.equal(m.goCalls.length, 0);
  assert.equal(m.supabase.rooms.inserts.length, 0);
});

test('valid host name saves the player and creates the room without user-facing code copy', async () => {
  const tree = m.screens['name']({ mode: 'host' });
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Mari';
  input.dispatchEvent({ type: 'input' });
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  assert.equal(m.identityCalls, 1);
  assert.deepEqual(m.savedNames, ['Mari']);
  assert.equal(m.state.playerName, 'Mari');
  assert.equal(m.state.isHost, true);
  assert.equal(m.supabase.rooms.inserts.length, 1);
  assert.equal(m.supabase.players.inserts[0].name, 'Mari');
  assert.equal(m.supabase.players.inserts[0].avatar, null);
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

test('join name screen shows the host and free slots, refuses a taken name, then CONTINUAR joins that room directly', async () => {
  m.supabase.rooms.data = { host_id: 'p-host', state: 'lobby', config: { game: 'impostor' } };
  m.supabase.players.data = [
    { id: 'p-host', name: 'Mari' },
    { id: 'p2', name: 'Ana' },
    { id: 'p3', name: 'Luis' },
    { id: 'p4', name: 'Chuy' },
  ];
  const tree = m.screens['name']({ mode: 'join', roomCode: 'D3MO' });
  await settle();

  const text = textOf(tree);
  assert.match(text, /Entras a la sala de Mari/);
  assert.match(text, /Vas a entrar a la sala de Mari\. Quedan 6 lugares libres\./);
  assert.doesNotMatch(text, /D3MO/, 'room code must not be shown to the player');

  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = '  mari ';
  input.dispatchEvent({ type: 'input' });
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  assert.equal(m.goCalls.length, 0, 'a taken name must not enter the lobby');
  assert.equal(m.supabase.rpcCalls.length, 0, 'a taken name is refused before the RPC');
  const status = findAll(tree, (n) => hasClass(n, 'status-line'))[0];
  assert.match(textOf(status), /Ese nombre ya está en la sala\. Elige otro\./);
  assert.equal(findAll(tree, (n) => hasClass(n, 'name-ticket'))[0].getAttribute('data-state'), 'error');

  input.value = 'Alex';
  input.dispatchEvent({ type: 'input' });
  submit.dispatchEvent({ type: 'click' });
  await settle();

  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }], 'CONTINUAR joins and lands in the lobby, no join screen');
  assert.deepEqual(m.savedNames, ['Alex']);
  assert.equal(m.state.roomCode, 'D3MO');
  assert.equal(m.state.isHost, false);
  assert.equal(m.supabase.rpcCalls.length, 1);
  assert.deepEqual(m.supabase.rpcCalls[0], {
    name: 'join_room',
    args: { p_code: 'D3MO', p_name: 'Alex', p_avatar: 'cat' },
  });
});

test('join name screen refuses a full room with a clear Spanish error and lets the player retry or go back', async () => {
  m.supabase.rooms.data = { host_id: 'p-host', state: 'lobby', config: { game: 'impostor' } };
  m.supabase.players.data = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, name: `J${i}` }));
  const tree = m.screens['name']({ mode: 'join', roomCode: 'FULL' });
  await settle();
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Alex';
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  const status = findAll(tree, (n) => hasClass(n, 'status-line'))[0];
  assert.match(textOf(status), /La sala está llena\./);
  assert.equal(m.supabase.rpcCalls.length, 0);
  assert.equal(m.goCalls.length, 0);
  assert.equal(submit.disabled, false);
  assert.ok(findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'back'))[0], 'way back stays available');
});

test('join name screen refuses a started/locked room with a clear Spanish error', async () => {
  m.supabase.rooms.data = { host_id: 'p-host', state: 'playing', config: { game: 'impostor' } };
  m.supabase.players.data = [{ id: 'p-host', name: 'Mari' }];
  const tree = m.screens['name']({ mode: 'join', roomCode: 'PLAY' });
  await settle();
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Alex';
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  const status = findAll(tree, (n) => hasClass(n, 'status-line'))[0];
  assert.match(textOf(status), /La partida ya empezó\./);
  assert.equal(m.supabase.rpcCalls.length, 0);
  assert.equal(m.goCalls.length, 0);
  assert.equal(submit.disabled, false);
});

test('join name screen reports a gone room with a clear Spanish error', async () => {
  m.supabase.rooms.data = null;
  const tree = m.screens['name']({ mode: 'join', roomCode: 'GONE' });
  await settle();
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Alex';
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  const status = findAll(tree, (n) => hasClass(n, 'status-line'))[0];
  assert.match(textOf(status), /Esa sala ya no existe\./);
  assert.equal(m.supabase.rpcCalls.length, 0);
  assert.equal(m.goCalls.length, 0);
  assert.equal(submit.disabled, false);
});

test('join name screen shows a clear Spanish error on a network failure and keeps the player on the name screen', async () => {
  m.supabase.rooms.data = { host_id: 'p-host', state: 'lobby', config: { game: 'impostor' } };
  m.supabase.players.data = [{ id: 'p-host', name: 'Mari' }];
  m.supabase.rpcThrows = true;
  const tree = m.screens['name']({ mode: 'join', roomCode: 'NET1' });
  await settle();
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Alex';
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  const status = findAll(tree, (n) => hasClass(n, 'status-line'))[0];
  assert.match(textOf(status), /No se pudo entrar a la sala\. Intenta de nuevo\./);
  assert.equal(m.goCalls.length, 0);
  assert.equal(submit.disabled, false);
  assert.match(textOf(submit), /Continuar/);
  const back = findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'back'))[0];
  assert.ok(back, 'a way back must stay available');
});

test('name screen opened after a duplicate-name failure is prefilled with the saved name and shows the calm message', async () => {
  m.storedName = 'Mari';
  m.storedAvatar = 'skull';
  m.supabase.rooms.data = { host_id: 'p-host', state: 'lobby', config: { game: 'impostor' } };
  m.supabase.players.data = [{ id: 'p-host', name: 'Mari' }];
  const tree = m.screens['name']({
    mode: 'join',
    roomCode: 'ABCD',
    message: 'Ese nombre ya está en la sala. Elige otro.',
  });
  await settle();

  const input = findAll(tree, (n) => n.tag === 'input')[0];
  assert.equal(input.value, 'Mari', 'name input must be prefilled with the saved name');
  const status = findAll(tree, (n) => hasClass(n, 'status-line'))[0];
  assert.match(textOf(status), /Ese nombre ya está en la sala\. Elige otro\./);
  assert.equal(
    findAll(tree, (n) => hasClass(n, 'name-ticket'))[0].getAttribute('data-state'),
    'error',
  );
  assert.doesNotMatch(textOf(tree), /código/i);

  input.value = 'Alex';
  input.dispatchEvent({ type: 'input' });
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  assert.equal(m.supabase.rpcCalls.length, 1);
  assert.deepEqual(m.supabase.rpcCalls[0], {
    name: 'join_room',
    args: { p_code: 'ABCD', p_name: 'Alex', p_avatar: 'skull' },
  });
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

test('name screen opened after a direct create failure shows the calm create error and lets the host retry', async () => {
  m.storedName = 'Mari';
  const tree = m.screens['name']({
    mode: 'host',
    message: 'No se pudo crear la sala. Intenta de nuevo.',
  });
  await settle();

  const input = findAll(tree, (n) => n.tag === 'input')[0];
  assert.equal(input.value, 'Mari');
  const status = findAll(tree, (n) => hasClass(n, 'status-line'))[0];
  assert.match(textOf(status), /No se pudo crear la sala\. Intenta de nuevo\./);
  assert.doesNotMatch(textOf(tree), /código/i);

  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  assert.equal(m.supabase.rooms.inserts.length, 1);
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

test('a repeated room-creation failure is shown without mentioning a room code', async () => {
  m.supabase.rooms.insertError = { code: 'XX000', message: 'boom' };
  const tree = m.screens['name']({ mode: 'host' });
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Mari';
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  const status = findAll(tree, (n) => hasClass(n, 'status-line'))[0];
  assert.match(textOf(status), /No se pudo/);
  assert.doesNotMatch(textOf(tree), /código/i, 'failure copy must stay code-free');
  assert.equal(m.goCalls.length, 0);
  assert.equal(submit.disabled, false);
  assert.match(textOf(submit), /Continuar/);
});

test('a raw server failure never leaks IA/AI wording to the player', async () => {
  m.supabase.rooms.insertError = {
    code: 'XX000',
    message: 'La IA no está configurada en el servidor (falta GEMINI_API_KEY).',
  };
  const tree = m.screens['name']({ mode: 'host' });
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Mari';
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  const status = findAll(tree, (n) => hasClass(n, 'status-line'))[0];
  assert.equal(textOf(status).trim(), 'No se pudo crear la sala. Intenta de nuevo.');
  assert.doesNotMatch(textOf(tree), /\bIA\b|\bAI\b|inteligencia artificial|GEMINI_API_KEY/i);
  assert.doesNotMatch(textOf(tree), /código/i);
  assert.equal(m.goCalls.length, 0);
  assert.equal(submit.disabled, false);
  assert.match(textOf(submit), /Continuar/);
});

test('edit mode opens prefilled with the saved name and icon; CONTINUAR saves and returns home without joining or creating', async () => {
  m.storedName = 'Mari';
  m.storedAvatar = 'skull';
  const tree = m.screens['name']({ mode: 'edit' });

  const input = findAll(tree, (n) => n.tag === 'input')[0];
  assert.equal(input.value, 'Mari', 'name input must be prefilled with the saved name');
  const options = findAll(tree, (n) => n.tag === 'button' && n.getAttribute('role') === 'radio');
  const skull = options.find((b) => b.getAttribute('data-avatar') === 'skull');
  assert.ok(skull, 'saved icon missing from the gallery');
  assert.equal(skull.getAttribute('aria-checked'), 'true', 'saved icon must be preselected');
  assert.doesNotMatch(textOf(tree), /código/i);
  assert.doesNotMatch(textOf(tree), /\bIA\b|inteligencia artificial/i);

  input.value = 'Mari2';
  input.dispatchEvent({ type: 'input' });
  const cat = options.find((b) => b.getAttribute('data-avatar') === 'cat');
  cat.dispatchEvent({ type: 'click' });
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  assert.deepEqual(m.savedNames, ['Mari2']);
  assert.equal(m.storedName, 'Mari2');
  assert.equal(m.storedAvatar, 'cat');
  assert.equal(m.state.playerName, 'Mari2');
  assert.equal(m.state.playerAvatar, 'cat');
  assert.equal(m.identityCalls, 0, 'editing must not touch Supabase identity');
  assert.equal(m.supabase.rooms.inserts.length, 0, 'editing must not create a room');
  assert.equal(m.supabase.players.inserts.length, 0, 'editing must not insert a player');
  assert.equal(m.supabase.rpcCalls.length, 0, 'editing must not join a room');
  assert.equal(m.saveSessionCalls, 0, 'editing must not write a room session');
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);
});

test('edit mode opened from /salas saves and returns to /salas', async () => {
  m.storedName = 'Mari';
  m.storedAvatar = 'cat';
  const tree = m.screens['name']({ mode: 'edit', returnTo: 'salas' });
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  assert.equal(input.value, 'Mari');
  input.value = 'Mari3';
  input.dispatchEvent({ type: 'input' });
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  assert.equal(m.storedName, 'Mari3');
  assert.deepEqual(m.navigateCalls, ['/salas/']);
  assert.deepEqual(m.goCalls, []);
  assert.equal(m.identityCalls, 0);
  assert.equal(m.supabase.rooms.inserts.length, 0);
  assert.equal(m.supabase.rpcCalls.length, 0);
});

test('edit mode back returns home without overwriting the saved identity', async () => {
  m.storedName = 'Mari';
  m.storedAvatar = 'cat';
  const tree = m.screens['name']({ mode: 'edit' });
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Otro';
  input.dispatchEvent({ type: 'input' });
  const back = findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'back'))[0];
  back.dispatchEvent({ type: 'click' });
  await settle();

  assert.deepEqual(m.savedNames, []);
  assert.equal(m.storedName, 'Mari');
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);
  assert.equal(m.identityCalls, 0);
});

test('host name screen creates a Basta room with config { game: basta } and is_public true', async () => {
  m.state.game = 'basta';
  const tree = m.screens['name']({ mode: 'host' });
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Mari';
  input.dispatchEvent({ type: 'input' });
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  assert.equal(m.supabase.rooms.inserts.length, 1);
  assert.deepEqual(m.supabase.rooms.inserts[0].config, { game: 'basta' });
  assert.equal(m.supabase.rooms.inserts[0].is_public, true);
  assert.equal(m.supabase.rooms.inserts[0].state, 'lobby');
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

test('joining a room from the Basta page keeps state.game as basta even without config.game', async () => {
  m.state.game = 'basta';
  m.supabase.rooms.data = { host_id: 'p-host', state: 'lobby', config: {} };
  m.supabase.players.data = [{ id: 'p-host', name: 'Mari' }];
  const tree = m.screens['name']({ mode: 'join', roomCode: 'BAST' });
  await settle();
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Alex';
  input.dispatchEvent({ type: 'input' });
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
  assert.equal(m.state.game, 'basta', 'name screen must not coerce Basta to Impostor');
});

test('joining a Basta room keeps state.game as basta', async () => {
  m.supabase.rooms.data = { host_id: 'p-host', state: 'lobby', config: { game: 'basta' } };
  m.supabase.players.data = [{ id: 'p-host', name: 'Mari' }];
  const tree = m.screens['name']({ mode: 'join', roomCode: 'BAST' });
  await settle();
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Alex';
  input.dispatchEvent({ type: 'input' });
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
  assert.equal(m.state.game, 'basta');
});

test('name input asks the keyboard for text/nickname hints and keeps the 16-char limit', () => {
  for (const params of [{ mode: 'host' }, { mode: 'edit' }]) {
    const tree = m.screens['name'](params);
    const input = findAll(tree, (n) => n.tag === 'input')[0];
    assert.equal(input.getAttribute('type'), 'text');
    assert.equal(input.getAttribute('inputmode'), 'text');
    assert.equal(input.getAttribute('autocomplete'), 'nickname');
    assert.equal(input.getAttribute('name'), 'player-nickname');
    assert.equal(input.getAttribute('maxlength'), '16');
    assert.equal(input.getAttribute('placeholder'), 'Tu nombre');
  }
});

test('card-like numbers are blocked on submit without storing, sending or echoing them', async () => {
  for (const card of ['4111 1111 1111 1111', '4111-1111-1111-1111']) {
    const tree = m.screens['name']({ mode: 'host' });
    const input = findAll(tree, (n) => n.tag === 'input')[0];
    input.value = card;
    input.dispatchEvent({ type: 'input' });
    const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
    submit.dispatchEvent({ type: 'click' });
    await settle();

    const status = findAll(tree, (n) => hasClass(n, 'status-line'))[0];
    assert.match(textOf(status), /Por seguridad, no escribas números de tarjeta aquí\./);
    assert.doesNotMatch(textOf(status), /4111|1111/);
    assert.equal(findAll(tree, (n) => hasClass(n, 'name-ticket'))[0].getAttribute('data-state'), 'error');
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assert.deepEqual(m.savedNames, []);
    assert.equal(m.storedName, '');
    assert.equal(m.identityCalls, 0);
    assert.equal(m.supabase.rooms.inserts.length, 0);
    assert.equal(m.supabase.players.inserts.length, 0);
    assert.equal(m.supabase.rpcCalls.length, 0);
    assert.equal(m.saveSessionCalls, 0);
    assert.deepEqual(m.goCalls, []);
  }
});

test('card-like edit and join names are blocked before saving or joining', async () => {
  m.storedName = 'Mari';
  m.storedAvatar = 'cat';
  const card = '0000 0000 0000';

  const editTree = m.screens['name']({ mode: 'edit' });
  const editInput = findAll(editTree, (n) => n.tag === 'input')[0];
  editInput.value = card;
  editInput.dispatchEvent({ type: 'input' });
  findAll(editTree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0]
    .dispatchEvent({ type: 'click' });
  await settle();
  assert.match(textOf(findAll(editTree, (n) => hasClass(n, 'status-line'))[0]), /Por seguridad/);
  assert.equal(m.storedName, 'Mari');
  assert.deepEqual(m.savedNames, []);
  assert.deepEqual(m.goCalls, []);
  assert.deepEqual(m.navigateCalls, []);

  m.supabase.rooms.data = { host_id: 'p-host', state: 'lobby', config: { game: 'impostor' } };
  m.supabase.players.data = [{ id: 'p-host', name: 'Mari' }];
  const joinTree = m.screens['name']({ mode: 'join', roomCode: 'ABCD' });
  await settle();
  const joinInput = findAll(joinTree, (n) => n.tag === 'input')[0];
  joinInput.value = card;
  joinInput.dispatchEvent({ type: 'input' });
  findAll(joinTree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0]
    .dispatchEvent({ type: 'click' });
  await settle();
  assert.match(textOf(findAll(joinTree, (n) => hasClass(n, 'status-line'))[0]), /Por seguridad/);
  assert.equal(m.supabase.rpcCalls.length, 0);
  assert.equal(m.identityCalls, 0);
  assert.equal(m.storedName, 'Mari');
  assert.deepEqual(m.goCalls, []);
});

test('card-like paste and beforeinput are prevented on the name input with the warning', () => {
  const tree = m.screens['name']({ mode: 'host' });
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Mari';
  const card = '4111 1111 1111 1111';

  let pastePrevented = false;
  input.dispatchEvent({
    type: 'paste',
    clipboardData: { getData: () => card },
    preventDefault() { pastePrevented = true; },
  });
  assert.equal(pastePrevented, true);
  const status = findAll(tree, (n) => hasClass(n, 'status-line'))[0];
  assert.match(textOf(status), /Por seguridad, no escribas números de tarjeta aquí\./);
  assert.doesNotMatch(textOf(status), /4111|1111/);
  assert.equal(input.value, 'Mari', 'blocked paste does not change the field');

  input.value = 'Mari';
  input.dispatchEvent({ type: 'input' });
  let beforePrevented = false;
  input.dispatchEvent({
    type: 'beforeinput',
    data: card,
    preventDefault() { beforePrevented = true; },
  });
  assert.equal(beforePrevented, true);
  assert.match(textOf(findAll(tree, (n) => hasClass(n, 'status-line'))[0]), /Por seguridad/);

  let allowedPrevented = false;
  input.dispatchEvent({
    type: 'beforeinput',
    data: 'Ale123',
    preventDefault() { allowedPrevented = true; },
  });
  assert.equal(allowedPrevented, false, 'ordinary names are not intercepted');
});

test('names with non-card digits like Ale123, Jugador99 and Migthy-0 still submit', async () => {
  for (const validName of ['Ale123', 'Jugador99', 'Migthy-0']) {
    m.savedNames.length = 0;
    m.storedName = '';
    m.goCalls.length = 0;
    m.identityCalls = 0;
    m.supabase.rooms = { data: null, error: null, insertError: null, inserts: [] };
    m.supabase.players = { data: [], error: null, insertError: null, inserts: [] };
    m.supabase.rpcCalls.length = 0;
    const tree = m.screens['name']({ mode: 'host' });
    const input = findAll(tree, (n) => n.tag === 'input')[0];
    input.value = validName;
    input.dispatchEvent({ type: 'input' });
    findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0]
      .dispatchEvent({ type: 'click' });
    await settle();
    assert.deepEqual(m.savedNames, [validName]);
    assert.equal(m.supabase.players.inserts[0].name, validName);
    assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
  }
});

test('after editing, one-tap join uses the new name and icon', async () => {
  m.storedName = 'Mari';
  m.storedAvatar = 'cat';
  const tree = m.screens['name']({ mode: 'edit' });
  const input = findAll(tree, (n) => n.tag === 'input')[0];
  input.value = 'Nuevo';
  input.dispatchEvent({ type: 'input' });
  const options = findAll(tree, (n) => n.tag === 'button' && n.getAttribute('role') === 'radio');
  options.find((b) => b.getAttribute('data-avatar') === 'crown').dispatchEvent({ type: 'click' });
  const submit = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Continuar'))[0];
  submit.dispatchEvent({ type: 'click' });
  await settle();

  m.goCalls.length = 0;
  m.savedNames.length = 0;
  m.supabase.rooms = { data: { id: 'ABCD', state: 'lobby', config: { game: 'impostor' } }, error: null, insertError: null, inserts: [] };
  m.supabase.players = { data: [], error: null, insertError: null, inserts: [] };
  m.supabase.rpcCalls.length = 0;

  m.screens['join']({ roomCode: 'ABCD' });
  await settle();

  assert.equal(m.supabase.rpcCalls.length, 1);
  assert.deepEqual(m.supabase.rpcCalls[0], {
    name: 'join_room',
    args: { p_code: 'ABCD', p_name: 'Nuevo', p_avatar: 'crown' },
  });
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});
