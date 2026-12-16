import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Mounts the real src/shared/screens/lobby.js and src/games/impostor/screens/countdown.js in Node by
 * mocking their DOM/supabase dependencies with a module load hook. `go()` calls
 * are recorded so the tests assert on the public routing behavior (which screen
 * is navigated to and how many times), not on internals.
 */

// ---- minimal DOM / node stubs (enough for the screens under test) ----------

function flatten(kids) {
  return kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
}

function makeNode(tag, attrs = {}) {
  const cls = attrs.class ?? '';
  return {
    tag,
    className: cls,
    children: [],
    textContent: '',
    offsetWidth: 0,
    classList: {
      _set: new Set(String(cls).split(/\s+/).filter(Boolean)),
      add(...tokens) {
        for (const t of tokens) this._set.add(t);
      },
      remove(...tokens) {
        for (const t of tokens) this._set.delete(t);
      },
      contains(t) {
        return this._set.has(t);
      },
    },
    replaceChildren(...kids) {
      this.children = flatten(kids);
    },
    append(...kids) {
      this.children.push(...flatten(kids));
    },
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    remove() {},
  };
}

function el(tag, attrs = {}, ...children) {
  const node = makeNode(tag, attrs);
  node.children = flatten(children);
  return node;
}

function topbar() {
  return makeNode('nav', { class: 'topbar' });
}

/** Configurable fake supabase client; realtime events are fired manually. */
function makeSupabase() {
  const client = {
    channels: [],
    pollRooms: () => null, // what the 8s poll sees
    initialRoom: null, // what the initial fetch returns for `rooms.select('*')`
    initialPlayers: [],
    from(table) {
      const q = { table, select: null, eq: null, order: null };
      const resolveQuery = async () => {
        if (table === 'rooms') {
          if (q.select === 'state, config' || q.select === 'state, config, started_at') return { data: client.pollRooms(), error: null };
          return { data: client.initialRoom, error: null };
        }
        if (table === 'players') return { data: client.initialPlayers, error: null };
        return { data: null, error: null };
      };
      const builder = {
        select(cols) {
          q.select = cols;
          return builder;
        },
        eq(col, val) {
          q.eq = [col, val];
          return builder;
        },
        order(col) {
          q.order = col;
          return builder;
        },
        maybeSingle() {
          return resolveQuery();
        },
        single() {
          return resolveQuery();
        },
        // supabase query builders are thenable: `await supabase.from('players').select(...)`
        then(onFulfilled, onRejected) {
          return resolveQuery().then(onFulfilled, onRejected);
        },
        update() {
          return { eq: () => Promise.resolve({ data: null, error: null }) };
        },
        delete() {
          return { eq: () => Promise.resolve({ data: null, error: null }) };
        },
      };
      return builder;
    },
    channel(name) {
      const ch = {
        name,
        handlers: [],
        subscribed: false,
        unsubscribed: false,
        on(type, filter, cb) {
          ch.handlers.push({ type, filter, cb });
          return ch;
        },
        subscribe() {
          ch.subscribed = true;
          return ch;
        },
        unsubscribe() {
          ch.unsubscribed = true;
          return ch;
        },
      };
      client.channels.push(ch);
      return ch;
    },
    auth: { getUser: async () => ({ data: { user: null } }) },
  };
  return client;
}

// ---- module mock sources (read from globalThis.__lobbyMocks at call time) ---

const SUPABASE_SRC = `
const g = () => globalThis.__lobbyMocks;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name + ':' + Math.random().toString(36).slice(2, 8));
`;

const UI_SRC = `
const g = () => globalThis.__lobbyMocks;
export const app = null;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function topbar(backTo, label) { return g().topbar(backTo, label); }
export function musicButton() { return null; }
`;

const ICONS_SRC = `
const g = () => globalThis.__lobbyMocks;
export const icons = g().icons;
export const CATEGORY_ICONS = {};
`;

const AVATAR_SRC = `
const g = () => globalThis.__lobbyMocks;
export const colorFor = (id) => g().colorFor(id);
export const PLAYER_COLORS = [];
`;

const OVERLAY_SRC = `
const g = () => globalThis.__lobbyMocks;
export const generatingOverlay = (text) => g().generatingOverlay(text);
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/avatar.js')) return AVATAR_SRC;
  if (url.endsWith('/src/shared/components/generating-overlay.js')) return OVERLAY_SRC;
  if (url.endsWith('/src/games/impostor/partida.css')) return 'export {};';
  return null;
}

// ---- shared mock state -----------------------------------------------------

const icons = new Proxy(
  {},
  { get(_t, prop) { return () => makeNode('svg', { class: 'ic' }); } },
);

const m = {};
m.screens = {};
m.goCalls = [];
m.go = (name, params = {}) => m.goCalls.push({ name, params });
m.registerScreen = (name, render) => { m.screens[name] = render; };
m.el = el;
m.topbar = topbar;
m.icons = icons;
m.colorFor = () => '#ff5f7e';
m.generatingOverlay = (text) => makeNode('div', { class: 'gen-overlay' });
m.supabase = makeSupabase();
globalThis.__lobbyMocks = m;

Object.defineProperty(globalThis, 'document', {
  value: {
    body: { append() {} },
    querySelector() { return null; },
    createElement(tag) { return makeNode(tag); },
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'localStorage', {
  value: {
    _store: {},
    getItem(k) { return this._store[k] ?? null; },
    setItem(k, v) { this._store[k] = String(v); },
    removeItem(k) { delete this._store[k]; },
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });

registerHooks({
  load(url, context, nextLoad) {
    const source = pickMock(url);
    if (source != null) return { format: 'module', shortCircuit: true, source };
    return nextLoad(url, context);
  },
});

const { state } = await import('../src/shared/state.js');
await import('../src/shared/screens/lobby.js');
await import('../src/games/impostor/screens/countdown.js');

// ---- test helpers ----------------------------------------------------------

const flush = () => new Promise((resolve) => setImmediate(resolve));

function resetState() {
  state.playerId = null;
  state.playerName = null;
  state.roomCode = null;
  state.isHost = false;
  state.game = null;
  state.room = null;
  state.roomPlayers = [];
  state.channel = null;
  state.roundStartedAt = null;
  state.notice = null;
}

function mountLobby(code = 'CODE') {
  state.roomCode = code;
  state.isHost = false;
  return m.screens['lobby']();
}

/** Every node of the mounted tree that matches (the fake DOM has no querySelector). */
function findAll(node, match, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (match(node)) out.push(node);
  for (const child of node.children ?? []) findAll(child, match, out);
  return out;
}

function roomsHandler() {
  const channel = m.supabase.channels[0];
  return channel.handlers.find((h) => h.filter?.table === 'rooms').cb;
}

const ROOM = (overrides = {}) => ({
  id: 'CODE',
  state: 'lobby',
  config: { game: 'impostor' },
  started_at: '2026-01-01T10:00:00.000Z',
  host_id: 'host',
  ...overrides,
});

beforeEach(() => {
  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  resetState();
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 });
});

afterEach(() => {
  mock.timers.reset();
});

// ---- lobby realtime + poll double-route (the reported bug) ------------------

test('realtime "playing" routes once; a later poll tick does not re-route', async () => {
  m.supabase.initialRoom = ROOM({ state: 'lobby' });
  m.supabase.initialPlayers = [];
  mountLobby();
  await flush(); // initial fetch resolves (lobby state, no route)
  assert.equal(m.goCalls.length, 0);

  roomsHandler()({
    eventType: 'UPDATE',
    new: ROOM({ state: 'playing', started_at: '2026-01-01T10:00:00.000Z' }),
  });
  assert.equal(m.goCalls.length, 1);
  assert.deepEqual(m.goCalls[0], { name: 'countdown', params: { startedAt: '2026-01-01T10:00:00.000Z' } });

  // The poll fallback must be shut down: its next tick must not launch a second countdown.
  m.supabase.pollRooms = () => ({ state: 'playing', config: { game: 'impostor' } });
  mock.timers.tick(8000);
  await flush();
  assert.equal(m.goCalls.length, 1, 'poll tick re-routed after realtime already routed');
});

test('realtime "result" routes once; a later poll tick does not re-route', async () => {
  m.supabase.initialRoom = ROOM({ state: 'lobby' });
  m.supabase.initialPlayers = [];
  mountLobby();
  await flush();
  assert.equal(m.goCalls.length, 0);

  roomsHandler()({ eventType: 'UPDATE', new: ROOM({ state: 'result' }) });
  assert.equal(m.goCalls.length, 1);
  assert.deepEqual(m.goCalls[0], { name: 'result', params: {} });

  m.supabase.pollRooms = () => ({ state: 'result', config: { game: 'impostor' } });
  mock.timers.tick(8000);
  await flush();
  assert.equal(m.goCalls.length, 1, 'poll tick re-routed after realtime already routed');
});

// ---- poll fallback routing (the reported sync bug) -------------------------

test('poll fallback routes to countdown passing the server started_at (not undefined)', async () => {
  m.supabase.initialRoom = ROOM({ state: 'lobby' });
  m.supabase.initialPlayers = [];
  mountLobby();
  await flush(); // initial fetch resolves (lobby state, no route)
  assert.equal(m.goCalls.length, 0);

  // The realtime UPDATE was missed; the 8s poll is the only path that sees
  // the room move to playing. It must pass the absolute started_at so the
  // countdown stays synced with the other devices.
  m.supabase.pollRooms = () => ({ state: 'playing', config: { game: 'impostor' }, started_at: '2026-01-01T10:00:00.000Z' });
  mock.timers.tick(8000);
  await flush();
  assert.equal(m.goCalls.length, 1);
  assert.deepEqual(m.goCalls[0], { name: 'countdown', params: { startedAt: '2026-01-01T10:00:00.000Z' } });
});

// ---- initial-fetch + realtime double-route ---------------------------------

test('initial fetch and realtime both seeing "playing" route only once (realtime first)', async () => {
  m.supabase.initialRoom = ROOM({ state: 'playing' });
  m.supabase.initialPlayers = [];
  mountLobby();

  // Realtime fires before the initial fetch promise resolves.
  roomsHandler()({ eventType: 'UPDATE', new: ROOM({ state: 'playing' }) });
  assert.equal(m.goCalls.length, 1);

  await flush(); // initial fetch resolves now — must not mount countdown again
  assert.equal(m.goCalls.length, 1, 'initial fetch double-routed after realtime');
});

test('initial fetch and realtime both seeing "playing" route only once (fetch first)', async () => {
  m.supabase.initialRoom = ROOM({ state: 'playing' });
  m.supabase.initialPlayers = [];
  mountLobby();
  await flush(); // initial fetch resolves first and routes
  assert.equal(m.goCalls.length, 1);

  // A realtime event already in flight must not re-launch the countdown.
  roomsHandler()({ eventType: 'UPDATE', new: ROOM({ state: 'playing' }) });
  assert.equal(m.goCalls.length, 1, 'late realtime event double-routed after initial fetch');
});

// ---- subasta routes must keep working through the same shutdown -------------

test('subasta realtime "playing" routes to subasta-game once', async () => {
  m.supabase.initialRoom = ROOM({ state: 'lobby', config: { game: 'subasta' } });
  m.supabase.initialPlayers = [];
  mountLobby();
  await flush();

  roomsHandler()({ eventType: 'UPDATE', new: ROOM({ state: 'playing', config: { game: 'subasta' } }) });
  assert.equal(m.goCalls.length, 1);
  assert.deepEqual(m.goCalls[0], { name: 'subasta-game', params: {} });

  m.supabase.pollRooms = () => ({ state: 'playing', config: { game: 'subasta' } });
  mock.timers.tick(8000);
  await flush();
  assert.equal(m.goCalls.length, 1, 'subasta poll tick re-routed');
});

test('subasta realtime "result" routes to subasta-end once', async () => {
  m.supabase.initialRoom = ROOM({ state: 'lobby', config: { game: 'subasta' } });
  m.supabase.initialPlayers = [];
  mountLobby();
  await flush();

  roomsHandler()({ eventType: 'UPDATE', new: ROOM({ state: 'result', config: { game: 'subasta' } }) });
  assert.equal(m.goCalls.length, 1);
  assert.deepEqual(m.goCalls[0], { name: 'subasta-end', params: {} });

  m.supabase.pollRooms = () => ({ state: 'result', config: { game: 'subasta' } });
  mock.timers.tick(8000);
  await flush();
  assert.equal(m.goCalls.length, 1, 'subasta poll tick re-routed');
});

test('subasta initial fetch routes to subasta-game/subasta-end exactly once', async () => {
  m.supabase.initialRoom = ROOM({ state: 'playing', config: { game: 'subasta' } });
  m.supabase.initialPlayers = [];
  mountLobby();
  await flush();
  assert.equal(m.goCalls.length, 1);
  assert.deepEqual(m.goCalls[0], { name: 'subasta-game', params: {} });

  // A late realtime event must not double-route the subasta game.
  roomsHandler()({ eventType: 'UPDATE', new: ROOM({ state: 'playing', config: { game: 'subasta' } }) });
  assert.equal(m.goCalls.length, 1, 'late realtime double-routed subasta-game');

  // Fresh mount landing directly on a result room routes to subasta-end.
  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  resetState();
  m.supabase.initialRoom = ROOM({ state: 'result', config: { game: 'subasta' } });
  m.supabase.initialPlayers = [];
  mountLobby();
  await flush();
  assert.equal(m.goCalls.length, 1);
  assert.deepEqual(m.goCalls[0], { name: 'subasta-end', params: {} });
});

// ---- countdown clamp -------------------------------------------------------

test('countdown renders 3 (never 4) for a fresh server round, and still fires card at the absolute end', async () => {
  const renderCountdown = m.screens['countdown'];
  const shell = renderCountdown({ startedAt: '1970-01-01T00:00:00.000Z' }); // Date.now() mocked to 0
  const num = findAll(shell, (n) => String(n.className || '').split(/\s+/).includes('countdown'))[0];
  assert.ok(num, 'countdown number missing');
  assert.equal(num.textContent, '3', 'fresh round must start at 3, not 4');

  // The absolute end (startedAt + 4000ms) must not change: card fires once the
  // 4s window elapses (+350ms transition), not earlier.
  mock.timers.tick(3999);
  assert.equal(m.goCalls.filter((c) => c.name === 'card').length, 0, 'card fired before the 4s window ended');
  mock.timers.tick(150); // cross startedAt + 4000ms — remaining hits 0 here
  mock.timers.tick(350); // the 350ms transition timeout
  await flush();
  assert.equal(m.goCalls.filter((c) => c.name === 'card').length, 1, 'card did not fire after the 4s window');
});

// ---- player avatars in the lobby list ---------------------------------------

test('the lobby row shows the picked icon, and the classic dot when none was picked', async () => {
  m.supabase.initialRoom = ROOM({ state: 'lobby' });
  m.supabase.initialPlayers = [
    { id: 'p1', name: 'Ana', avatar: 'cat' },
    { id: 'p2', name: 'Beto' }, // joined before the gallery existed
  ];
  const tree = mountLobby();
  await flush();

  // Ticket rows carry the player (the dashed free-slot rows are aria-hidden
  // placeholders, not players).
  const rows = findAll(
    tree,
    (n) => n.tag === 'li' && n.className.includes('player-ticket') && !n.className.includes('player-ticket--empty'),
  );
  assert.equal(rows.length, 2, 'expected one player ticket per player');

  const icon = findAll(rows[0], (c) => c.className === 'player-avatar')[0];
  assert.ok(icon, 'Ana row lost her picked icon');
  assert.equal(icon.children[0]?.tag, 'svg', 'the icon row has no svg');

  const dot = findAll(rows[1], (c) => c.className === 'player-dot')[0];
  assert.ok(dot, 'Beto row lost the colored dot fallback');
});
