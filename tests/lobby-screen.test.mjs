import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

/**
 * Mounts the real src/shared/screens/lobby.js in Node with a minimal fake DOM
 * and a fake supabase (realtime payloads fired by hand). Asserts the cartelera
 * lobby: game banner, player ticket rows, capacity pill, dock states, closed
 * notice and code-free copy.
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
    hidden: false,
    disabled: false,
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
  if (tag === 'template') {
    node._innerHTML = '';
    node.content = { firstElementChild: null };
    Object.defineProperty(node, 'innerHTML', {
      get() { return node._innerHTML; },
      set(v) {
        node._innerHTML = String(v);
        node.content.firstElementChild = makeNode('svg');
      },
    });
  }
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
  };
  node.getAttribute = (k) => (node._attrs.has(k) ? node._attrs.get(k) : null);
  node.hasAttribute = (k) => node._attrs.has(k);
  node.removeAttribute = (k) => {
    if (k === 'hidden') node.hidden = false;
    node._attrs.delete(k);
  };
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
const buttonWithText = (tree, label) =>
  findAll(tree, (n) => n.tag === 'button' && textOf(n).includes(label));

const doc = {
  activeElement: null,
  _listeners: new Map(),
  createElement(tag) { return makeNode(tag); },
  querySelector() { return null; },
  addEventListener(type, fn) {
    const arr = this._listeners.get(type) ?? [];
    arr.push(fn);
    this._listeners.set(type, arr);
  },
  removeEventListener(type, fn) {
    const arr = this._listeners.get(type) ?? [];
    this._listeners.set(type, arr.filter((f) => f !== fn));
  },
  dispatchEvent(event) {
    const ev = { type: event.type, key: event.key, preventDefault() {} };
    for (const fn of [...(this._listeners.get(ev.type) ?? [])]) fn(ev);
  },
  body: { append() {} },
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

function makeSupabase() {
  const client = {
    channels: [],
    pollRooms: () => null,
    initialRoom: null,
    initialPlayers: [],
    invokeCalls: [],
    roomUpdates: [],
    updateError: null,
    updateGate: null,
    invokeResult: { data: { ok: true, round: { started_at: '2026-01-01T10:00:05.000Z' } }, error: null },
    functions: {
      async invoke(name, opts) {
        client.invokeCalls.push({ name, opts });
        return typeof client.invokeResult === 'function'
          ? client.invokeResult(name, opts)
          : client.invokeResult;
      },
    },
    from(table) {
      const q = { table, select: null };
      const resolveQuery = async () => {
        if (table === 'rooms') {
          if (q.select === 'state, config' || q.select === 'state, config, started_at') {
            return { data: client.pollRooms(), error: null };
          }
          return { data: client.initialRoom, error: null };
        }
        if (table === 'players') return { data: client.initialPlayers, error: null };
        return { data: null, error: null };
      };
      const builder = {
        select(cols) { q.select = cols; return builder; },
        eq() { return builder; },
        order() { return builder; },
        maybeSingle() { return resolveQuery(); },
        single() { return resolveQuery(); },
        then(onFulfilled, onRejected) {
          return resolveQuery().then(onFulfilled, onRejected);
        },
        update(payload) {
          client.roomUpdates.push({ table, payload });
          const done = client.updateGate
            ? client.updateGate.then(() => ({ data: null, error: client.updateError }))
            : Promise.resolve({ data: null, error: client.updateError });
          return { eq: () => done };
        },
        delete() { return { eq: () => Promise.resolve({ data: null, error: null }) }; },
      };
      return builder;
    },
    channel(name) {
      const ch = {
        name,
        handlers: [],
        unsubscribed: false,
        on(type, filter, cb) { ch.handlers.push({ type, filter, cb }); return ch; },
        subscribe() { return ch; },
        unsubscribe() { ch.unsubscribed = true; return ch; },
      };
      client.channels.push(ch);
      return ch;
    },
    auth: { getUser: async () => ({ data: { user: null } }) },
  };
  return client;
}

const m = {
  screens: {},
  goCalls: [],
  leaveCalls: 0,
  hostWatch: null,
  intervals: [],
  cleared: [],
  pageLeave: [],
  state: {
    playerId: 'p2',
    playerName: 'Alex',
    playerAvatar: null,
    roomCode: 'CODE',
    isHost: false,
    game: 'impostor',
    room: null,
    roomPlayers: [],
    channel: null,
  },
  supabase: makeSupabase(),
  registerScreen(name, render) { m.screens[name] = render; },
  go(name, params = {}) { m.goCalls.push({ name, params }); },
  el: makeEl,
  musicButton: () => makeNode('button', { class: 'music-btn', 'aria-label': 'Música' }),
  makeIcon: (name) => makeNode('svg', { class: 'ic', 'data-icon': name }),
  colorFor: () => '#ff5f7e',
  generatingOverlay: (text) => makeNode('div', { class: 'gen-overlay' }, text),
};
globalThis.__lobbyScreenMocks = m;

const SUPABASE_SRC = `
const g = () => globalThis.__lobbyScreenMocks;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name + ':' + Math.random().toString(36).slice(2, 8));
export const ensurePlayerIdentity = async () => 'pid';
`;
const UI_SRC = `
const g = () => globalThis.__lobbyScreenMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function musicButton() { return g().musicButton(); }
export function topbar() { return g().el('nav', { class: 'topbar' }); }
`;
const STATE_SRC = `
const g = () => globalThis.__lobbyScreenMocks;
export const state = g().state;
export function saveSession() {}
export async function leaveRoom() { g().leaveCalls += 1; }
export function isRoomDeleted(payload) {
  return payload?.eventType === 'DELETE' || (!!payload?.old && !payload?.new);
}
export function startRoomHeartbeat() {}
export function startHostWatch(code, onGone) { g().hostWatch = onGone; }
`;
const ICONS_SRC = `
const g = () => globalThis.__lobbyScreenMocks;
export const icons = new Proxy({}, { get(_t, prop) { return () => g().makeIcon(prop); } });
export const CATEGORY_ICONS = {};
`;
const AVATAR_SRC = `
const g = () => globalThis.__lobbyScreenMocks;
export const colorFor = (id) => g().colorFor(id);
export const PLAYER_COLORS = [];
`;
const OVERLAY_SRC = `
const g = () => globalThis.__lobbyScreenMocks;
export const generatingOverlay = (text) => g().generatingOverlay(text);
`;
const LIFECYCLE_SRC = `
const g = () => globalThis.__lobbyScreenMocks;
export function pageInterval(fn, ms) { g().intervals.push({ fn, ms }); return g().intervals.length; }
export function clearPageInterval(id) { g().cleared.push(id); }
export function pageTimeout(fn, ms) { return 0; }
export function clearPageTimeout() {}
export function onPageLeave(fn) { g().pageLeave.push(fn); return () => {}; }
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/state.js')) return STATE_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/avatar.js')) return AVATAR_SRC;
  if (url.endsWith('/src/shared/components/generating-overlay.js')) return OVERLAY_SRC;
  if (url.endsWith('/src/shared/lifecycle.js')) return LIFECYCLE_SRC;
  return null;
}
registerHooks({
  load(url, context, nextLoad) {
    const source = pickMock(url);
    if (source != null) return { format: 'module', shortCircuit: true, source };
    return nextLoad(url, context);
  },
});

await import('../src/shared/screens/lobby.js');

async function settle() {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
}

const ROOM = (overrides = {}) => ({
  id: 'CODE',
  state: 'lobby',
  config: { game: 'impostor' },
  started_at: '2026-01-01T10:00:00.000Z',
  host_id: 'p1',
  ...overrides,
});

function roomsHandler() {
  const channel = m.supabase.channels[0];
  return channel.handlers.find((h) => h.filter?.table === 'rooms').cb;
}

function mountLobby() {
  return m.screens['lobby']();
}

beforeEach(() => {
  m.goCalls.length = 0;
  m.leaveCalls = 0;
  m.hostWatch = null;
  m.intervals.length = 0;
  m.cleared.length = 0;
  m.pageLeave.length = 0;
  m.supabase = makeSupabase();
  m.state.playerId = 'p2';
  m.state.roomCode = 'CODE';
  m.state.isHost = false;
  m.state.game = 'impostor';
  m.state.room = null;
  m.state.roomPlayers = [];
  m.state.channel = null;
  doc.activeElement = null;
  doc._listeners.clear();
  globalThis.localStorage._store = {};
});

test('host lobby has the game banner, player tickets, capacity pill and both Iniciar partida and Configurar actions', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Alex', avatar: null },
  ];
  const tree = mountLobby();
  await settle();

  const text = textOf(tree);
  assert.equal(tree.getAttribute('data-game'), 'impostor', 'Impostor lobby exposes the theme hook');
  assert.match(text, /Sala de/);
  assert.match(text, /Impostor/);
  assert.doesNotMatch(text, /\bhost\b/i, 'host lobby must not repeat the host role');
  assert.equal(findAll(tree, (n) => hasClass(n, 'lobby-kicker')).length, 0, 'no creator kicker banner');
  assert.match(text, /Jugadores/);
  assert.match(text, /Mari/);
  assert.match(text, /Alex/);
  assert.doesNotMatch(text, /código|comparte/i, 'lobby must not show room-code UI');
  assert.doesNotMatch(text, /\bIA\b|inteligencia artificial/i);
  assert.doesNotMatch(text, /CODE/, 'internal room id must not be visible');

  const banner = findAll(tree, (n) => hasClass(n, 'game-banner'))[0];
  assert.ok(banner, 'game banner missing');
  assert.match(textOf(banner), /Sala de\s+Impostor/);

  const count = findAll(tree, (n) => hasClass(n, 'count-sticker'))[0];
  assert.ok(count);
  assert.equal(textOf(count).replace(/\s+/g, ' ').trim(), '2 / 10 en sala', 'capacity shows once in the count pill');

  const hostRow = findAll(tree, (n) =>
    n.tag === 'li' && hasClass(n, 'player-ticket') && hasClass(n, 'player-ticket--host'),
  )[0];
  assert.ok(hostRow, 'host ticket row missing');
  assert.match(textOf(hostRow), /Mari/);
  assert.doesNotMatch(textOf(hostRow), /\bhost\b/i, 'Impostor host card does not repeat a Host pill');
  assert.ok(findAll(hostRow, (n) => hasClass(n, 'player-avatar'))[0], 'host picked icon missing');
  assert.ok(findAll(hostRow, (n) => n.getAttribute('data-icon') === 'crown')[0], 'host crown missing');
  assert.ok(findAll(hostRow, (n) => hasClass(n, 'suspect-pip'))[0], 'suspect-card pip missing');

  const dotRow = findAll(tree, (n) => n.tag === 'li' && hasClass(n, 'player-ticket') && textOf(n).includes('Alex'))[0];
  assert.ok(findAll(dotRow, (n) => hasClass(n, 'player-dot'))[0], 'fallback dot missing');
  assert.ok(findAll(dotRow, (n) => hasClass(n, 'dot-core'))[0], 'dot core missing');

  const playerRows = findAll(tree, (n) => n.tag === 'li' && hasClass(n, 'player-ticket'));
  assert.equal(playerRows.length, 2, 'only real players render; no placeholder slots');
  assert.equal(findAll(tree, (n) => hasClass(n, 'player-ticket--empty')).length, 0);
  assert.equal(findAll(tree, (n) => hasClass(n, 'player-empty')).length, 0);
  assert.doesNotMatch(text, /Lugar libre/i, 'empty slot placeholder copy is gone');

  const start = buttonWithText(tree, 'Iniciar partida');
  assert.equal(start.length, 1, 'Impostor host dock has the primary Iniciar partida action');
  const config = buttonWithText(tree, 'Configurar');
  assert.equal(config.length, 1, 'Impostor host dock has the secondary Configurar action');
  assert.equal(
    textOf(config[0]).replace(/\s+/g, ' ').trim(),
    'Configurar · Personajes de Dragon Ball',
    'the default theme lands in the secondary action so the host sees what will play',
  );
  assert.equal(buttonWithText(tree, 'Configurar partida').length, 0, 'old single Configurar partida CTA is gone for Impostor');
  assert.equal(buttonWithText(tree, 'Empezar').length, 0, 'artboard label must not replace the real action');
  assert.equal(start[0].getAttribute('aria-disabled'), 'true', 'Iniciar is disabled without enough players');
  assert.equal(start[0].hasAttribute('disabled'), false, 'Iniciar uses aria-disabled so it can explain the blocker');

  const assertDefaultWrite = (updates) => {
    assert.equal(updates.length, 1, 'the empty room config gets one default write');
    assert.deepEqual(updates[0].payload.config, {
      game: 'impostor',
      category: 'custom',
      impostors: 1,
      custom_category: 'Personajes de Dragon Ball',
      custom_level: 'easy',
    });
  };
  assertDefaultWrite(m.supabase.roomUpdates);

  const hint = findAll(tree, (n) => hasClass(n, 'start-hint'))[0];
  assert.ok(hint);
  assert.match(textOf(hint), /Falta 1 jugador para empezar/);
  assert.equal(hasClass(hint, 'start-hint--ready'), false);

  start[0].dispatchEvent({ type: 'click' });
  await settle();
  assert.equal(m.supabase.invokeCalls.length, 0, 'disabled Iniciar must not start a round');
  assert.equal(m.goCalls.length, 0, 'disabled Iniciar must not navigate');

  config[0].dispatchEvent({ type: 'click' });
  assert.deepEqual(m.goCalls, [{ name: 'config', params: {} }]);
});

const READY_CONFIG = {
  game: 'impostor',
  category: 'custom',
  custom_category: 'Animales',
  custom_level: 'easy',
  impostors: 1,
};

const FOUR_PLAYERS = [
  { id: 'p1', name: 'Mari', avatar: 'star' },
  { id: 'p2', name: 'Chuy', avatar: 'pizza' },
  { id: 'p3', name: 'Pau', avatar: 'ghost' },
  { id: 'p4', name: 'Alex', avatar: null },
];

test('Impostor host with enough players and an empty config gets the default written once and starts in one tap', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.supabase.initialRoom = ROOM({ config: { game: 'impostor' } });
  m.supabase.initialPlayers = FOUR_PLAYERS.slice(0, 3);
  const tree = mountLobby();
  await settle();

  assert.equal(m.supabase.roomUpdates.length, 1, 'default config written once when absent');
  assert.equal(
    m.supabase.roomUpdates[0].payload.config.custom_category,
    'Personajes de Dragon Ball',
    'default theme is the first quick chip when the host has no last theme',
  );
  assert.equal(m.supabase.roomUpdates[0].payload.config.custom_level, 'easy');
  assert.equal(m.supabase.roomUpdates[0].payload.config.impostors, 1);

  const start = buttonWithText(tree, 'Iniciar partida')[0];
  assert.equal(start.getAttribute('aria-disabled'), null, 'Iniciar is enabled immediately with default config and 3+ players');
  const hint = findAll(tree, (n) => hasClass(n, 'start-hint'))[0];
  assert.equal(textOf(hint).replace(/\s+/g, ' ').trim(), '3 en sala · mínimo 3');
  assert.equal(hasClass(hint, 'start-hint--ready'), true);
  const config = buttonWithText(tree, 'Configurar')[0];
  assert.equal(
    textOf(config).replace(/\s+/g, ' ').trim(),
    'Configurar · Personajes de Dragon Ball',
    'dock shows the current theme line',
  );

  // Repeated room/player repaints must not write the default again.
  roomsHandler()({
    eventType: 'UPDATE',
    new: { ...m.supabase.initialRoom, config: m.supabase.roomUpdates[0].payload.config },
  });
  await settle();
  start.dispatchEvent({ type: 'click' });
  await settle();
  assert.equal(m.supabase.roomUpdates.length, 1, 'default theme written once, not on every render');
  assert.deepEqual(m.supabase.invokeCalls, [
    { name: 'start-round', opts: { body: { room_code: 'CODE' } } },
  ], 'one tap on Iniciar starts the round');
  assert.deepEqual(m.goCalls, [
    { name: 'countdown', params: { startedAt: '2026-01-01T10:00:05.000Z' } },
  ]);
});

test('Impostor host default uses the last used theme remembered on this device', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  globalThis.localStorage.setItem('impostor:last-theme', 'Animales');
  m.supabase.initialRoom = ROOM({ config: { game: 'impostor' } });
  m.supabase.initialPlayers = FOUR_PLAYERS.slice(0, 3);
  const tree = mountLobby();
  await settle();

  assert.equal(m.supabase.roomUpdates.length, 1);
  assert.equal(m.supabase.roomUpdates[0].payload.config.custom_category, 'Animales');
  const config = buttonWithText(tree, 'Configurar')[0];
  assert.equal(textOf(config).replace(/\s+/g, ' ').trim(), 'Configurar · Animales');
});

test('a room config with a valid theme is never overwritten by the lobby default', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.supabase.initialRoom = ROOM({ config: READY_CONFIG });
  m.supabase.initialPlayers = FOUR_PLAYERS.slice(0, 3);
  const tree = mountLobby();
  await settle();
  assert.equal(m.supabase.roomUpdates.length, 0, 'an already configured room keeps its theme');
  const config = buttonWithText(tree, 'Configurar')[0];
  assert.equal(textOf(config).replace(/\s+/g, ' ').trim(), 'Configurar · Animales');
  assert.equal(buttonWithText(tree, 'Iniciar partida')[0].getAttribute('aria-disabled'), null);
});

test('Impostor host with players but an empty/invalid theme stays blocked with hint and never starts', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.supabase.initialRoom = ROOM({ config: { game: 'impostor' } });
  m.supabase.initialPlayers = FOUR_PLAYERS;
  m.supabase.updateError = { message: 'boom' };
  const tree = mountLobby();
  await settle();

  assert.equal(m.supabase.roomUpdates.length, 1, 'it tried to write the default once');
  const start = buttonWithText(tree, 'Iniciar partida')[0];
  const config = buttonWithText(tree, 'Configurar')[0];
  assert.equal(start.getAttribute('aria-disabled'), 'true', 'the safety gate stays closed when the theme is not valid');
  assert.equal(start.hasAttribute('disabled'), false, 'aria-disabled keeps the button tappable');
  const hint = findAll(tree, (n) => hasClass(n, 'start-hint'))[0];
  assert.equal(textOf(hint).replace(/\s+/g, ' ').trim(), 'Primero elige el tema');
  assert.equal(hasClass(hint, 'start-hint--ready'), false);

  start.dispatchEvent({ type: 'click' });
  await settle();
  assert.equal(m.supabase.invokeCalls.length, 0, 'tapping disabled Iniciar must never start-round');
  assert.equal(m.goCalls.length, 0, 'tapping disabled Iniciar must not start a round');
  assert.equal(textOf(hint).replace(/\s+/g, ' ').trim(), 'Primero elige el tema');
  assert.equal(hasClass(config, 'is-highlight'), true, 'Configurar is highlighted');
  assert.equal(doc.activeElement, config, 'Configurar receives focus');
});

test('Impostor host starting a round remembers the played theme on this device', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.supabase.initialRoom = ROOM({ config: { game: 'impostor' } });
  m.supabase.initialPlayers = FOUR_PLAYERS.slice(0, 3);
  const tree = mountLobby();
  await settle();
  buttonWithText(tree, 'Iniciar partida')[0].dispatchEvent({ type: 'click' });
  await settle();
  assert.equal(globalThis.localStorage.getItem('impostor:last-theme'), 'Personajes de Dragon Ball');
});

test('guest and subasta host lobbies never write the Impostor default config', async () => {
  m.state.isHost = false;
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = FOUR_PLAYERS.slice(0, 3);
  mountLobby();
  await settle();
  assert.equal(m.supabase.roomUpdates.length, 0, 'guest lobby never writes room config');

  m.supabase = makeSupabase();
  m.state.isHost = true;
  m.state.game = 'subasta';
  m.supabase.initialRoom = ROOM({ config: { game: 'subasta' } });
  m.supabase.initialPlayers = FOUR_PLAYERS.slice(0, 3);
  mountLobby();
  await settle();
  assert.equal(m.supabase.roomUpdates.length, 0, 'subasta lobby keeps its own config flow');
});

test('Impostor host with saved theme but too few players keeps Iniciar disabled with the existing missing-player hint', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.supabase.initialRoom = ROOM({ config: READY_CONFIG });
  m.supabase.initialPlayers = FOUR_PLAYERS.slice(0, 2);
  const tree = mountLobby();
  await settle();

  const start = buttonWithText(tree, 'Iniciar partida')[0];
  assert.equal(start.getAttribute('aria-disabled'), 'true');
  const hint = findAll(tree, (n) => hasClass(n, 'start-hint'))[0];
  assert.match(textOf(hint), /Falta 1 jugador para empezar/);
  start.dispatchEvent({ type: 'click' });
  await settle();
  assert.equal(m.supabase.invokeCalls.length, 0);
  assert.equal(m.goCalls.length, 0);
});

test('Impostor host with saved theme and too many impostors keeps Iniciar disabled', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.supabase.initialRoom = ROOM({ config: { ...READY_CONFIG, impostors: 2 } });
  m.supabase.initialPlayers = FOUR_PLAYERS.slice(0, 3);
  const tree = mountLobby();
  await settle();

  const start = buttonWithText(tree, 'Iniciar partida')[0];
  assert.equal(start.getAttribute('aria-disabled'), 'true');
  const hint = findAll(tree, (n) => hasClass(n, 'start-hint'))[0];
  assert.match(textOf(hint), /Demasiados impostores/);
  start.dispatchEvent({ type: 'click' });
  await settle();
  assert.equal(m.supabase.invokeCalls.length, 0);
  const config = buttonWithText(tree, 'Configurar')[0];
  assert.equal(hasClass(config, 'is-highlight'), true);
});

test('Impostor host with theme and minimum players enables Iniciar and starts via the existing start-round flow', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.supabase.initialRoom = ROOM({ config: READY_CONFIG });
  m.supabase.initialPlayers = FOUR_PLAYERS.slice(0, 3);
  const tree = mountLobby();
  await settle();

  const start = buttonWithText(tree, 'Iniciar partida')[0];
  assert.equal(start.getAttribute('aria-disabled'), null, 'Iniciar is enabled with players and saved theme');
  assert.equal(start.hasAttribute('disabled'), false);
  const hint = findAll(tree, (n) => hasClass(n, 'start-hint'))[0];
  assert.equal(textOf(hint).replace(/\s+/g, ' ').trim(), '3 en sala · mínimo 3');
  assert.equal(hasClass(hint, 'start-hint--ready'), true);

  start.dispatchEvent({ type: 'click' });
  await settle();
  assert.deepEqual(m.supabase.invokeCalls, [
    { name: 'start-round', opts: { body: { room_code: 'CODE' } } },
  ]);
  assert.deepEqual(m.goCalls, [
    { name: 'countdown', params: { startedAt: '2026-01-01T10:00:05.000Z' } },
  ]);
  assert.equal(m.supabase.channels[0].unsubscribed, true, 'lobby channel closes when countdown takes over');
});

test('Impostor lobby start-round failure stays on the lobby with friendly Spanish copy and restores Iniciar', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.supabase.initialRoom = ROOM({ config: READY_CONFIG });
  m.supabase.initialPlayers = FOUR_PLAYERS.slice(0, 3);
  m.supabase.invokeResult = {
    data: null,
    error: { message: 'La IA no respondió (error 500). Intenta de nuevo o elige una categoría de la lista.' },
  };
  const tree = mountLobby();
  await settle();

  const start = buttonWithText(tree, 'Iniciar partida')[0];
  start.dispatchEvent({ type: 'click' });
  await settle();

  const hint = findAll(tree, (n) => hasClass(n, 'start-hint'))[0];
  const copy = textOf(hint).replace(/\s+/g, ' ').trim();
  assert.match(copy, /No se pudo generar la palabra|No se pudo repartir/);
  assert.doesNotMatch(copy, /\bIA\b|\bAI\b|inteligencia artificial/i);
  assert.equal(textOf(start).replace(/\s+/g, ' ').trim(), 'Iniciar partida');
  assert.equal(start.getAttribute('aria-disabled'), null, 'a failed start lets the host try again');
  assert.equal(m.goCalls.length, 0, 'a failed start never leaves the lobby');
});

test('host lobby ready state shows the ready hint and no free slots; subasta banner and route', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.state.game = 'subasta';
  m.supabase.initialRoom = ROOM({ config: { game: 'subasta' } });
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Chuy', avatar: 'pizza' },
    { id: 'p3', name: 'Pau', avatar: 'ghost' },
    { id: 'p4', name: 'Alex', avatar: null },
  ];
  const tree = mountLobby();
  await settle();

  const text = textOf(tree);
  assert.equal(tree.getAttribute('data-game'), 'subasta');
  assert.match(text, /Sala de\s+Subasta/);
  assert.match(text, /Creador de la sala/, 'Subasta lobby shows the creator role in clear Spanish');
  const subastaHostRow = findAll(tree, (n) => hasClass(n, 'player-ticket--host'))[0];
  assert.match(textOf(subastaHostRow), /Creador/, 'Subasta creator pill uses the clear role label');
  assert.doesNotMatch(text, /\bhost\b/i, 'creator lobby never mentions host');
  assert.equal(findAll(tree, (n) => hasClass(n, 'lobby-kicker')).length, 1);
  assert.equal(findAll(tree, (n) => hasClass(n, 'suspect-pip')).length, 0, 'Mansión Clue pips stay Impostor-only');
  assert.equal(findAll(tree, (n) => hasClass(n, 'player-ticket--empty')).length, 0);

  const hint = findAll(tree, (n) => hasClass(n, 'start-hint'))[0];
  assert.match(textOf(hint), /4 en sala · mínimo 3/);
  assert.equal(hasClass(hint, 'start-hint--ready'), true);

  assert.equal(buttonWithText(tree, 'Iniciar partida').length, 0, 'Subasta lobby keeps its single Configurar partida action');
  const config = buttonWithText(tree, 'Configurar partida')[0];
  config.dispatchEvent({ type: 'click' });
  assert.deepEqual(m.goCalls, [{ name: 'subasta-config', params: {} }]);
});

test('subasta lobby shares the fix: no placeholder slots and the same capacity pill, host copy untouched', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.state.game = 'subasta';
  m.supabase.initialRoom = ROOM({ config: { game: 'subasta' } });
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Chuy', avatar: 'pizza' },
  ];
  const tree = mountLobby();
  await settle();

  const text = textOf(tree);
  assert.match(text, /Creador de la sala/, 'Subasta lobby shows the creator role');
  assert.doesNotMatch(text, /\bhost\b/i, 'creator lobby never mentions host');
  const status = findAll(tree, (n) => n.getAttribute('role') === 'status' && hasClass(n, 'sr-only'))[0];
  assert.match(textOf(status), /2 en sala\. Tú creaste la sala y faltan 1 para empezar\./);
  const count = findAll(tree, (n) => hasClass(n, 'count-sticker'))[0];
  assert.equal(textOf(count).replace(/\s+/g, ' ').trim(), '2 / 10 en sala');
  assert.equal(findAll(tree, (n) => hasClass(n, 'player-ticket--empty')).length, 0);
  assert.doesNotMatch(text, /Lugar libre/i);
});

test('impostor guest lobby waits for the game to start with no host wording and no host action', async () => {
  m.state.isHost = false;
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Alex', avatar: null },
    { id: 'p3', name: 'Pau', avatar: 'ghost' },
    { id: 'p4', name: 'Chuy', avatar: 'pizza' },
  ];
  const tree = mountLobby();
  await settle();

  const text = textOf(tree);
  assert.doesNotMatch(text, /En espera/, 'guest wait is a single line, not a kicker + chip');
  assert.doesNotMatch(text, /\bhost\b/i, 'guest lobby never mentions host');
  assert.match(text, /Esperando a que empiece la partida…/);
  assert.equal(findAll(tree, (n) => hasClass(n, 'lobby-kicker')).length, 0);
  assert.equal(buttonWithText(tree, 'Configurar').length, 0);
  assert.equal(buttonWithText(tree, 'Iniciar partida').length, 0);
  assert.equal(buttonWithText(tree, 'Empezar').length, 0);
  const chip = findAll(tree, (n) => hasClass(n, 'waiting-chip'))[0];
  assert.ok(chip, 'waiting chip missing');
});

test('subasta guest lobby keeps its original waiting copy', async () => {
  m.state.isHost = false;
  m.state.game = 'subasta';
  m.supabase.initialRoom = ROOM({ config: { game: 'subasta' } });
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Alex', avatar: null },
  ];
  const tree = mountLobby();
  await settle();
  const text = textOf(tree);
  assert.match(text, /Esperando…/);
  assert.match(text, /En espera/);
  assert.doesNotMatch(text, /\bhost\b/i, 'guest waiting copy never mentions host');
  const status = findAll(tree, (n) => n.getAttribute('role') === 'status' && hasClass(n, 'sr-only'))[0];
  assert.match(textOf(status), /Ya estás dentro\. Esperando…/);
});

test('room closed keeps the player in the lobby with the Sala cerrada notice until Volver al inicio', async () => {
  m.state.isHost = false;
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Alex', avatar: null },
    { id: 'p3', name: 'Pau', avatar: 'ghost' },
    { id: 'p4', name: 'Chuy', avatar: 'pizza' },
  ];
  localStorage.setItem('impostor:session', '{}');
  const tree = mountLobby();
  await settle();

  roomsHandler()({ eventType: 'DELETE', old: { id: 'CODE' }, new: null });
  assert.equal(m.goCalls.length, 0, 'room closed must show the notice before leaving');

  const dialog = findAll(tree, (n) => n.getAttribute('role') === 'dialog')[0];
  assert.ok(dialog, 'closed notice sheet missing');
  assert.equal(dialog.getAttribute('aria-modal'), 'true');
  const dialogText = textOf(dialog);
  assert.match(dialogText, /Sala cerrada/);
  assert.doesNotMatch(dialogText, /\bhost\b/i, 'Impostor closed-room notice never mentions host');
  assert.match(dialogText, /La sala se cerró\./);
  assert.doesNotMatch(textOf(tree), /\bhost\b/i);
  const homeBtn = buttonWithText(dialog, 'Volver al inicio')[0];
  assert.ok(homeBtn);
  assert.equal(localStorage.getItem('impostor:session'), null);

  homeBtn.dispatchEvent({ type: 'click' });
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);
});

test('subasta closed room notice says who created the room left, never «host»', async () => {
  m.state.isHost = false;
  m.state.game = 'subasta';
  m.supabase.initialRoom = ROOM({ config: { game: 'subasta' } });
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Alex', avatar: null },
  ];
  const tree = mountLobby();
  await settle();

  roomsHandler()({ eventType: 'DELETE', old: { id: 'CODE' }, new: null });
  const dialog = findAll(tree, (n) => n.getAttribute('role') === 'dialog')[0];
  assert.ok(dialog, 'closed notice sheet missing');
  assert.match(textOf(dialog), /Quien creó la sala salió de la sala\./);
  assert.doesNotMatch(textOf(tree), /\bhost\b/i, 'closed notice never mentions host');
  const status = findAll(tree, (n) => n.getAttribute('role') === 'status' && hasClass(n, 'sr-only'))[0];
  assert.match(textOf(status), /Sala cerrada\. Quien creó la sala salió de la sala\./);
});

test('host watch shows the Sala cerrada sheet instead of dropping the player home', async () => {
  m.state.isHost = false;
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = [{ id: 'p1', name: 'Mari', avatar: 'star' }];
  const tree = mountLobby();
  await settle();

  assert.equal(typeof m.hostWatch, 'function', 'guest lobby must watch the host');
  m.hostWatch();
  assert.equal(m.goCalls.length, 0, 'host watch must not navigate home before the notice is dismissed');
  const dialog = findAll(tree, (n) => n.getAttribute('role') === 'dialog')[0];
  assert.ok(dialog && /Sala cerrada/.test(textOf(dialog)));

  buttonWithText(dialog, 'Volver al inicio')[0].dispatchEvent({ type: 'click' });
  await settle();
  assert.equal(m.leaveCalls, 1, 'dismissing leaves the room on the server');
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);
});

test('Basta host lobby shows the Basta banner, merges the default mode once and opens basta-config', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.state.game = 'basta';
  m.supabase.initialRoom = ROOM({ config: { game: 'basta', keep_me: 'yes' } });
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Alex', avatar: null },
  ];
  const tree = mountLobby();
  await settle();

  const text = textOf(tree);
  assert.equal(tree.getAttribute('data-game'), 'basta');
  assert.match(text, /Sala de\s+Basta/);
  assert.match(text, /Creador de la sala/);
  assert.doesNotMatch(text, /\bhost\b/i, 'Basta creator lobby never mentions host');
  assert.equal(m.supabase.roomUpdates.length, 1, 'the empty Basta config gets one default write');
  assert.deepEqual(m.supabase.roomUpdates[0].payload.config, {
    game: 'basta',
    keep_me: 'yes',
    basta_mode: 'trad',
  }, 'default mode merges into config without dropping existing keys');

  assert.equal(buttonWithText(tree, 'Iniciar partida').length, 0, 'Basta uses the Subasta-style single config action');
  const config = buttonWithText(tree, 'Configurar partida')[0];
  assert.ok(config, 'Basta host dock primary action missing');
  config.dispatchEvent({ type: 'click' });
  assert.deepEqual(m.goCalls, [{ name: 'basta-config', params: {} }]);

  roomsHandler()({
    eventType: 'UPDATE',
    new: { ...m.supabase.initialRoom, config: m.supabase.roomUpdates[0].payload.config },
  });
  await settle();
  assert.equal(m.supabase.roomUpdates.length, 1, 'default mode written once, not on every repaint');
});

test('Basta host lobby keeps a valid basta_mode and never rewrites the config', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.state.game = 'basta';
  m.supabase.initialRoom = ROOM({ config: { game: 'basta', basta_mode: 'revoltijo' } });
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Alex', avatar: null },
  ];
  mountLobby();
  await settle();
  assert.equal(m.supabase.roomUpdates.length, 0, 'a chosen Basta mode is never overwritten by the lobby default');
});

test('Basta guest lobby keeps its waiting copy and has no host actions', async () => {
  m.state.isHost = false;
  m.state.game = 'basta';
  m.supabase.initialRoom = ROOM({ config: { game: 'basta' } });
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Alex', avatar: null },
  ];
  const tree = mountLobby();
  await settle();

  const text = textOf(tree);
  assert.match(text, /Sala de\s+Basta/);
  assert.match(text, /En espera/);
  assert.match(text, /Esperando…/);
  assert.doesNotMatch(text, /\bhost\b/i, 'Basta guest lobby never mentions host');
  assert.equal(buttonWithText(tree, 'Configurar partida').length, 0);
  assert.equal(buttonWithText(tree, 'Iniciar partida').length, 0);
  assert.equal(m.supabase.roomUpdates.length, 0, 'guest lobby never writes room config');
});

test('lobby polls a waiting Basta room every 2 s while Impostor and Subasta keep the 8 s net', async () => {
  m.state.game = 'basta';
  m.supabase.initialRoom = ROOM({ config: { game: 'basta', basta_mode: 'trad' } });
  m.supabase.initialPlayers = [{ id: 'p1', name: 'Mari', avatar: 'star' }];
  mountLobby();
  await settle();
  assert.equal(m.intervals.length, 1, 'lobby starts one read-only poll timer');
  assert.equal(m.intervals[0].ms, 2000, 'Basta lobby poll tightens to ~2 s');
  const pollId = m.intervals.length;
  for (const fn of m.pageLeave) fn();
  assert.ok(m.cleared.includes(pollId), 'Basta poll timer keeps the same cleanup');

  for (const game of ['impostor', 'subasta']) {
    m.intervals.length = 0;
    m.cleared.length = 0;
    m.pageLeave.length = 0;
    m.goCalls.length = 0;
    m.supabase = makeSupabase();
    m.state.game = game;
    m.supabase.initialRoom = ROOM({ config: { game } });
    m.supabase.initialPlayers = [{ id: 'p1', name: 'Mari', avatar: 'star' }];
    mountLobby();
    await settle();
    assert.equal(m.intervals.length, 1);
    assert.equal(m.intervals[0].ms, 8000, `${game} keeps the 8 s lobby net`);
  }
});

test('Basta lobby with a rolled letter routes to basta-game while the room stays in lobby', async () => {
  m.state.isHost = false;
  m.state.game = 'basta';
  m.supabase.initialRoom = ROOM({ state: 'lobby', config: { game: 'basta', basta_mode: 'trad' } });
  m.supabase.initialPlayers = [{ id: 'p1', name: 'Mari', avatar: 'star' }];
  mountLobby();
  await settle();
  assert.equal(m.goCalls.length, 0, 'a Basta lobby without a letter stays in the lobby');

  roomsHandler()({
    eventType: 'UPDATE',
    new: ROOM({
      state: 'lobby',
      config: { game: 'basta', basta_mode: 'trad', basta_letter: 'Ñ' },
    }),
  });
  assert.equal(m.goCalls.length, 1);
  assert.deepEqual(m.goCalls[0], { name: 'basta-game', params: {} });

  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  m.supabase.initialRoom = ROOM({
    state: 'lobby',
    config: { game: 'basta', basta_mode: 'revoltijo', basta_letter: 'A' },
  });
  m.supabase.initialPlayers = [{ id: 'p1', name: 'Mari', avatar: 'star' }];
  mountLobby();
  await settle();
  assert.equal(m.goCalls.length, 1);
  assert.deepEqual(m.goCalls[0], { name: 'basta-game', params: {} });
});

test('Basta room playing routes to basta-play once from realtime and initial fetch', async () => {
  m.state.isHost = false;
  m.state.game = 'basta';
  m.supabase.initialRoom = ROOM({ state: 'lobby', config: { game: 'basta' } });
  m.supabase.initialPlayers = [{ id: 'p1', name: 'Mari', avatar: 'star' }];
  mountLobby();
  await settle();
  assert.equal(m.goCalls.length, 0, 'a lobby room stays on the lobby screen');

  roomsHandler()({
    eventType: 'UPDATE',
    new: ROOM({ state: 'playing', config: { game: 'basta' } }),
  });
  assert.equal(m.goCalls.length, 1);
  assert.deepEqual(m.goCalls[0], { name: 'basta-play', params: {} });

  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  m.supabase.initialRoom = ROOM({ state: 'playing', config: { game: 'basta' } });
  m.supabase.initialPlayers = [{ id: 'p1', name: 'Mari', avatar: 'star' }];
  mountLobby();
  await settle();
  assert.equal(m.goCalls.length, 1);
  assert.deepEqual(m.goCalls[0], { name: 'basta-play', params: {} });
});

test('Basta result room routes to basta-result, while Impostor and Subasta keep their end routes', async () => {
  m.state.isHost = false;
  m.state.game = 'basta';
  m.supabase.initialRoom = ROOM({ state: 'result', config: { game: 'basta' } });
  m.supabase.initialPlayers = [{ id: 'p1', name: 'Mari', avatar: 'star' }];
  mountLobby();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-result', params: {} }]);

  m.goCalls.length = 0;
  m.state.game = 'subasta';
  m.supabase = makeSupabase();
  m.supabase.initialRoom = ROOM({ state: 'result', config: { game: 'subasta' } });
  m.supabase.initialPlayers = [{ id: 'p1', name: 'Mari', avatar: 'star' }];
  mountLobby();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'subasta-end', params: {} }], 'Subasta end route is untouched');

  m.goCalls.length = 0;
  m.state.game = 'impostor';
  m.supabase = makeSupabase();
  m.supabase.initialRoom = ROOM({ state: 'result', config: { game: 'impostor' } });
  m.supabase.initialPlayers = [{ id: 'p1', name: 'Mari', avatar: 'star' }];
  mountLobby();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'result', params: {} }], 'Impostor result route is untouched');
});

test('lobby topbar names the room exit «Salir de la sala» and still leaves the room for game home', async () => {
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = [{ id: 'p1', name: 'Mari', avatar: 'star' }];
  const tree = mountLobby();
  await settle();
  const bar = findAll(tree, (n) => hasClass(n, 'topbar'))[0];
  assert.ok(bar, 'lobby topbar missing');
  const back = findAll(bar, (n) => n.tag === 'button' && hasClass(n, 'back'))[0];
  assert.ok(back, 'lobby back button missing');
  assert.equal(textOf(back).trim(), 'Salir de la sala');
  const aria = back.getAttribute('aria-label');
  assert.ok(aria === null || aria === 'Salir de la sala', 'accessible name must match visible text');
  const icon = findAll(back, (n) => n.tag === 'svg')[0];
  assert.equal(icon?.getAttribute('data-icon'), 'leave', 'leaving a room keeps the log-out icon');
  back.dispatchEvent({ type: 'click' });
  await settle();
  assert.equal(m.leaveCalls, 1, 'the button still leaves the room');
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);
});

// ---- Objetos del juego (design/basta-subasta-identidad/03) ------------------
// The lobby identity card gains a per-game sticker and a one-line rule tag for
// Basta and Subasta; Impostor keeps its medallion icon + ornament untouched.

test('Basta lobby shows the notebook + letter-die sticker and the exact rule copy', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.state.game = 'basta';
  m.supabase.initialRoom = ROOM({ config: { game: 'basta', basta_mode: 'trad' } });
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Alex', avatar: null },
  ];
  const tree = mountLobby();
  await settle();

  assert.equal(tree.getAttribute('data-game'), 'basta', 'Basta lobby exposes the scoped game hook');
  const banner = findAll(tree, (n) => hasClass(n, 'game-banner'))[0];
  assert.ok(banner, 'game banner missing');

  const art = findAll(banner, (n) => hasClass(n, 'game-banner__art'));
  assert.equal(art.length, 1, 'Basta banner has exactly one sticker art block');
  assert.equal(art[0].getAttribute('aria-hidden'), 'true', 'sticker art is decorative');
  const svg = findAll(art[0], (n) => n.tag === 'svg');
  assert.equal(svg.length, 1, 'sticker art contains one self-contained SVG');
  assert.equal(svg[0].getAttribute('data-art'), 'basta', 'SVG marks the Basta art');
  assert.equal(svg[0].getAttribute('aria-hidden'), 'true', 'SVG is decorative');

  assert.equal(findAll(banner, (n) => hasClass(n, 'game-banner__icon')).length, 0, 'Basta drops the Impostor icon tile');
  assert.equal(findAll(banner, (n) => hasClass(n, 'medallion')).length, 0, 'no Impostor medallion on Basta');

  const tag = findAll(banner, (n) => hasClass(n, 'game-banner__tag'));
  assert.equal(tag.length, 1, 'Basta banner shows one support tag');
  assert.equal(textOf(tag[0]).replace(/\s+/g, ' ').trim(), 'La letra se sortea al empezar la ronda.');

  const parts = banner.children.map((n) =>
    String(n.className ?? '').split(/\s+/).find((c) => c.startsWith('game-banner__')),
  );
  assert.deepEqual(parts, ['game-banner__band', 'game-banner__art', 'game-banner__copy'], 'band, art, then copy');
});

test('Subasta lobby shows the paddle + sealed-lot sticker and the exact $20 / 4-slot copy', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.state.game = 'subasta';
  m.supabase.initialRoom = ROOM({ config: { game: 'subasta' } });
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Alex', avatar: null },
  ];
  const tree = mountLobby();
  await settle();

  assert.equal(tree.getAttribute('data-game'), 'subasta');
  const banner = findAll(tree, (n) => hasClass(n, 'game-banner'))[0];
  assert.ok(banner, 'game banner missing');

  const art = findAll(banner, (n) => hasClass(n, 'game-banner__art'));
  assert.equal(art.length, 1, 'Subasta banner has exactly one sticker art block');
  assert.equal(art[0].getAttribute('aria-hidden'), 'true', 'sticker art is decorative');
  const svg = findAll(art[0], (n) => n.tag === 'svg');
  assert.equal(svg.length, 1, 'sticker art contains one self-contained SVG');
  assert.equal(svg[0].getAttribute('data-art'), 'subasta', 'SVG marks the Subasta art');
  assert.equal(svg[0].getAttribute('aria-hidden'), 'true', 'SVG is decorative');

  assert.equal(findAll(banner, (n) => hasClass(n, 'game-banner__icon')).length, 0, 'Subasta drops the Impostor icon tile');
  assert.equal(findAll(banner, (n) => hasClass(n, 'medallion')).length, 0, 'no Impostor medallion on Subasta');

  const tag = findAll(banner, (n) => hasClass(n, 'game-banner__tag'));
  assert.equal(tag.length, 1, 'Subasta banner shows one support tag');
  assert.equal(textOf(tag[0]).replace(/\s+/g, ' ').trim(), 'Todos tienen $20 y 4 espacios.');
});

test('Impostor lobby keeps its medallion icon and ornament; no sticker art or tag leaks in', async () => {
  m.state.isHost = true;
  m.state.playerId = 'p1';
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Mari', avatar: 'star' },
    { id: 'p2', name: 'Alex', avatar: null },
  ];
  const tree = mountLobby();
  await settle();

  const banner = findAll(tree, (n) => hasClass(n, 'game-banner'))[0];
  assert.ok(findAll(banner, (n) => hasClass(n, 'game-banner__icon'))[0], 'Impostor keeps its icon tile');
  assert.ok(findAll(banner, (n) => hasClass(n, 'medallion'))[0], 'Impostor keeps its medallion');
  assert.ok(findAll(banner, (n) => hasClass(n, 'orn'))[0], 'Impostor keeps its ornament divider');
  assert.equal(findAll(banner, (n) => hasClass(n, 'game-banner__art')).length, 0, 'no sticker art on Impostor');
  assert.equal(findAll(banner, (n) => hasClass(n, 'game-banner__tag')).length, 0, 'no support tag on Impostor');
});

// ---- static CSS guards (scoped identity + no-beam, Impostor untouched) -----

function ruleAfterSelector(css, marker) {
  const start = css.indexOf(marker);
  if (start === -1) return null;
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  if (open === -1 || close === -1) return null;
  const selectorStart = css.lastIndexOf('}', open);
  return {
    selector: css.slice(selectorStart + 1, open)
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
    body: css.slice(open + 1, close),
  };
}

test('Basta and Subasta drop the shared cone and home beam on every screen; Impostor keeps its light', () => {
  const rooms = readFileSync(new URL('../src/shared/styles/rooms.css', import.meta.url), 'utf8');
  const shell = readFileSync(new URL('../src/shared/styles/game-shell.css', import.meta.url), 'utf8');

  // Basta cyan/gold sticker identity stays in rooms.css.
  const basta = ruleAfterSelector(rooms, '[data-game="basta"]');
  assert.ok(basta, 'rooms.css has a [data-game="basta"] lobby override');
  assert.match(basta.body, /--gc:\s*var\(--accent-2\)/, 'Basta lobby identity is cyan');
  assert.match(basta.body, /--gc-btn:\s*var\(--accent-2\)/, 'Basta CTA uses cyan');

  // The shared generic cone is disabled for every Basta/Subasta screen — not
  // just the lobby — and Impostor is excluded from the selectors.
  const cone = ruleAfterSelector(shell, '[data-game="basta"]::before');
  assert.ok(cone, 'game-shell.css has a Basta ::before no-cone override');
  assert.match(cone.body, /display:\s*none/, 'Basta cone is off');
  assert.match(cone.selector, /\.screen\[data-game="basta"\]::before/, 'cone override targets the generic .screen, not the lobby only');
  assert.match(cone.selector, /\.screen\[data-game="subasta"\]::before/, 'Subasta shares the scoped no-cone rule');
  assert.doesNotMatch(cone.selector, /\.lobby-screen/, 'no-cone rule is not scoped to the lobby only');
  assert.doesNotMatch(cone.selector, /\[data-game="impostor"\]/, 'no-cone never touches Impostor');

  // The home beam is off for Basta/Subasta home as well.
  const homeBeam = ruleAfterSelector(shell, '[data-game="basta"] .home-beam');
  assert.ok(homeBeam, 'game-shell.css has a Basta home-beam override');
  assert.match(homeBeam.body, /display:\s*none/, 'Basta home beam is off');
  assert.match(homeBeam.selector, /\.screen\[data-game="subasta"\] \.home-beam/, 'Subasta home beam is off too');
  assert.doesNotMatch(homeBeam.selector, /\[data-game="impostor"\]/, 'home-beam override never touches Impostor');

  // Impostor light rules stay untouched.
  const clue = readFileSync(new URL('../src/games/impostor/mansion-clue.css', import.meta.url), 'utf8');
  const beam = ruleAfterSelector(clue, '[data-game="impostor"].screen::before');
  assert.ok(beam, 'Impostor ::before wallpaper rule still present');
  assert.match(beam.body, /display:\s*block/, 'Impostor beam stays visible');
  assert.match(beam.body, /repeating-linear-gradient/, 'Impostor wallpaper gradient stays');
});

test('Basta/Subasta home wallpaper is scoped, pointer-events none, stacked below the stage and asset-free', () => {
  const rooms = readFileSync(new URL('../src/shared/styles/rooms.css', import.meta.url), 'utf8');

  const basta = ruleAfterSelector(rooms, '.rooms-screen[data-game="basta"]');
  assert.ok(basta, 'rooms.css has a scoped Basta rooms-screen tint');
  assert.match(basta.body, /77 201 255/, 'Basta ambient tint is cyan');

  const subasta = ruleAfterSelector(rooms, '.rooms-screen[data-game="subasta"]');
  assert.ok(subasta, 'rooms.css has a scoped Subasta rooms-screen tint');
  assert.match(subasta.body, /247 201 72/, 'Subasta ambient tint is gold');

  const wall = ruleAfterSelector(rooms, '.rooms-screen .rooms-wallpaper');
  assert.ok(wall, 'rooms.css positions the wallpaper layer');
  assert.match(wall.body, /position:\s*absolute/, 'wallpaper is absolutely positioned');
  assert.match(wall.body, /pointer-events:\s*none/, 'wallpaper ignores pointer events');
  assert.match(wall.body, /overflow:\s*hidden/, 'wallpaper clips itself (no horizontal overflow)');

  const wallZ = Number(/z-index:\s*(\d+)/.exec(wall.body)?.[1]);
  const stage = ruleAfterSelector(rooms, '.rooms-stage');
  const stageZ = Number(/z-index:\s*(\d+)/.exec(stage.body)?.[1]);
  assert.ok(Number.isFinite(wallZ) && Number.isFinite(stageZ), 'both layers declare a z-index');
  assert.ok(wallZ < stageZ, 'wallpaper sits below the content stage');

  assert.doesNotMatch(rooms, /url\s*\(/, 'wallpaper CSS stays asset-free (no url/data-uri)');
});

test('Basta/Subasta rooms tints match the shared violet spotlight specificity so they win the cascade', () => {
  const rooms = readFileSync(new URL('../src/shared/styles/rooms.css', import.meta.url), 'utf8');
  const shell = readFileSync(new URL('../src/shared/styles/game-shell.css', import.meta.url), 'utf8');

  // Class-level specificity units (classes, attributes, pseudo-classes including
  // :not/:is arguments). Enough to compare the simple compound selectors here.
  const classUnits = (selector) => {
    const attrs = (selector.match(/\[[^\]]*\]/g) ?? []).length;
    let stripped = selector.replace(/\[[^\]]*\]/g, ' ');
    let functional = 0;
    stripped = stripped.replace(/:(not|is)\(([^)]*)\)/g, (_m, _kind, inner) => {
      functional += classUnits(inner);
      return ' ';
    });
    const ids = (stripped.match(/#[\w-]+/g) ?? []).length;
    const classes = (stripped.match(/\.(?:[\w-]+)/g) ?? []).length;
    const pseudos = (stripped.match(/:(?!:)[\w-]+/g) ?? []).length;
    return ids + classes + attrs + pseudos + functional;
  };

  const violet = ruleAfterSelector(shell, '.screen:not(.home):not(.subasta-game)');
  assert.ok(violet, 'shared violet spotlight rule present');
  const violetUnits = classUnits(violet.selector);

  for (const [game, rgb] of [
    ['basta', '77 201 255'],
    ['subasta', '247 201 72'],
  ]) {
    const tint = ruleAfterSelector(rooms, `.screen.rooms-screen[data-game="${game}"]`);
    assert.ok(tint, `rooms.css has a scoped ${game} rooms tint`);
    assert.match(tint.selector, /\.screen\.rooms-screen/, `${game} tint must carry .screen.rooms-screen`);
    assert.match(
      tint.selector,
      new RegExp(`\\[data-game="${game}"\\]`),
      `${game} tint keeps its game hook`,
    );
    assert.match(tint.body, new RegExp(rgb), `${game} tint keeps its color`);
    const tintUnits = classUnits(tint.selector);
    assert.ok(
      tintUnits >= violetUnits,
      `${game} tint specificity (${tintUnits}) must not lose to the violet spotlight (${violetUnits})`,
    );
  }
});
