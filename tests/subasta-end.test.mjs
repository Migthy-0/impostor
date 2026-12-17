import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Subasta end screen, room mode (Ale's report: after a real room game the end
 * screen's button dropped everyone on the home page instead of sending them
 * back to the room with the same players).
 *
 * Everything here goes through the public interface, exactly like
 * tests/subasta-sync.test.mjs: the real src/games/subasta/screens/subasta.js is mounted in
 * Node with its DOM/supabase/UI dependencies mocked, realtime rooms payloads
 * are fired by hand and the rooms UPDATE the host writes is captured verbatim.
 * The decision helpers the screen uses are also imported and asserted
 * directly, since they are the rules under test.
 */

// ---- minimal DOM / node stubs ---------------------------------------------

function flatten(kids) {
  return kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
}

function classList(node) {
  const tokens = () => new Set(String(node.className).split(/\s+/).filter(Boolean));
  return {
    add(...t) { node.className = [...new Set([...tokens(), ...t])].join(' '); },
    remove(...t) { const s = tokens(); for (const x of t) s.delete(x); node.className = [...s].join(' '); },
    contains(t) { return tokens().has(t); },
  };
}

function makeNode(tag, attrs = {}) {
  const node = {
    tag,
    className: attrs.class ?? '',
    attrs: { ...attrs },
    children: [],
    hidden: false,
    onclick: typeof attrs.onclick === 'function' ? attrs.onclick : null,
  };
  node.classList = classList(node);
  node.append = (...kids) => {
    for (const kid of flatten(kids)) {
      if (kid && typeof kid === 'object') kid.parent = node;
      node.children.push(kid);
    }
  };
  node.replaceChildren = (...kids) => {
    for (const old of node.children) if (old && typeof old === 'object') old.parent = null;
    node.children = flatten(kids);
    for (const kid of node.children) if (kid && typeof kid === 'object') kid.parent = node;
  };
  // Real remove(): detach from the parent, so the screen can swap a button
  // for a note and the button is really gone.
  node.remove = () => {
    if (!node.parent) return;
    node.parent.children = node.parent.children.filter((c) => c !== node);
    node.parent = null;
  };
  node.setAttribute = (name, value) => { node.attrs[name] = value; };
  node.addEventListener = () => {};
  node.removeEventListener = () => {};
  Object.defineProperty(node, 'textContent', {
    get() { return node.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); },
    set(v) { node.children = [String(v)]; },
    configurable: true,
  });
  return node;
}

function el(tag, attrs = {}, ...children) {
  const node = makeNode(tag, attrs);
  node.children = flatten(children);
  // Real DOM nodes know their parent: remove() must be able to detach a child
  // built inline (the guest's end screen swaps its button for a waiting note).
  for (const kid of node.children) if (kid && typeof kid === 'object') kid.parent = node;
  return node;
}

function topbar(backTo, label = 'Volver') {
  const nav = makeNode('nav', { class: 'topbar' });
  nav.children = [el('button', { class: 'btn ghost back', onclick: backTo }, label)];
  return nav;
}

function descendants(node, out = []) {
  for (const c of node.children) {
    if (c && typeof c === 'object') {
      out.push(c);
      descendants(c, out);
    }
  }
  return out;
}

function findByClass(root, cls) {
  return descendants(root).find((n) => (String(n.className || '')).split(/\s+/).includes(cls));
}

/** A clickable node's text, without the icon markup. */
const label = (node) => node?.textContent ?? null;

/** Configurable fake supabase client. */
function makeSupabase() {
  const client = {
    room: null, // what any rooms.select(...) returns
    roster: [], // players rows
    roomUpdates: [], // every rooms.update(...) patch
    updateError: null, // force the rooms UPDATE to fail
    roomDeletes: 0,
    playerDeletes: 0,
    channels: [],
    // Private AI scores (T11 contract): `subasta_scores(p_code)` returns the
    // rows, errors out, or does not exist yet (the normal case until it ships).
    rpcCalls: [],
    rpcRows: [],
    rpcError: null,
    rpc(name, args) {
      client.rpcCalls.push({ name, args });
      if (client.rpcError) return Promise.resolve({ data: null, error: client.rpcError });
      if (client.rpcReject) return Promise.reject(client.rpcReject);
      return Promise.resolve({ data: client.rpcRows, error: null });
    },
    from(table) {
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        order() { return builder; },
        update(patch) {
          if (table === 'rooms') client.roomUpdates.push(patch);
          builder.error = table === 'rooms' ? client.updateError : null;
          return builder;
        },
        delete() {
          if (table === 'rooms') client.roomDeletes += 1;
          if (table === 'players') client.playerDeletes += 1;
          return builder;
        },
        maybeSingle() { return resolved(); },
        single() { return resolved(); },
        then(onFulfilled, onRejected) { return resolved().then(onFulfilled, onRejected); },
      };
      const resolved = async () => {
        if (table === 'rooms') return { data: builder.error ? null : client.room, error: builder.error };
        if (table === 'players') return { data: client.roster, error: null };
        return { data: null, error: null };
      };
      return builder;
    },
    channel(name) {
      const ch = {
        name,
        handlers: [],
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

// ---- module mock sources (read from globalThis.__endMocks at call time) ----

const SUPABASE_SRC = `
const g = () => globalThis.__endMocks;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name);
`;

const UI_SRC = `
const g = () => globalThis.__endMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function topbar(backTo, label) { return g().topbar(backTo, label); }
export function musicButton() { return null; }
`;

const ICONS_SRC = `
const g = () => globalThis.__endMocks;
export const icons = g().icons;
export const CATEGORY_ICONS = {};
`;

const AVATAR_SRC = `
const g = () => globalThis.__endMocks;
export const colorFor = (id) => g().colorFor(id);
export const PLAYER_COLORS = [];
`;

const REGISTER_SHEET_SRC = `
const g = () => globalThis.__endMocks;
export const showRegisterSheet = (players) => g().showRegisterSheet(players);
`;

const GAME_ICONS_SRC = `
const g = () => globalThis.__endMocks;
export const gameIcons = new Proxy({}, {
  get() { return () => g().el('svg', { class: 'ic' }); },
});
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/avatar.js')) return AVATAR_SRC;
  if (url.endsWith('/src/games/subasta/components/register-sheet.js')) return REGISTER_SHEET_SRC;
  if (url.endsWith('/src/games/subasta/game-icons.js')) return GAME_ICONS_SRC;
  if (url.endsWith('/src/games/subasta/subasta-game.css')) return 'export {};';
  return null;
}

// ---- shared mock state -----------------------------------------------------

const icons = new Proxy({}, { get() { return () => makeNode('svg', { class: 'ic' }); } });

const m = {};
m.screens = {};
m.goCalls = [];
m.go = (name, params = {}) => m.goCalls.push({ name, params });
m.registerScreen = (name, render) => { m.screens[name] = render; };
m.el = el;
m.topbar = topbar;
m.icons = icons;
m.colorFor = () => '#ff5f7e';
m.loteriaTeams = null;
m.loteriaScores = null;
m.loteriaCards = (teams, scores) => {
  m.loteriaTeams = teams;
  m.loteriaScores = scores;
  return makeNode('div', { class: 'loteria' });
};
m.showRegisterSheet = async () => null;
m.supabase = makeSupabase();
globalThis.__endMocks = m;

Object.defineProperty(globalThis, 'document', {
  value: {
    body: { append() {} },
    querySelector() { return null; },
    createElement(tag) { return makeNode(tag); },
    createTextNode(text) { return String(text); },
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
Object.defineProperty(globalThis, 'window', {
  value: { location: { href: '' }, scrollTo() {} },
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
const { clearPageTimers } = await import('../src/shared/lifecycle.js');
const { endAction, endRoute, resetRoomConfig } = await import('../src/games/subasta/screens/subasta.js');

// ---- helpers ---------------------------------------------------------------

const flush = () => new Promise((resolve) => setImmediate(resolve));

async function flushAll(times = 4) {
  for (let i = 0; i < times; i += 1) await flush();
}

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
  window.location.href = '';
}

/** The room row a mounted end screen reads: finished game, two players. */
const finishedRoom = () => ({
  id: 'CODE',
  state: 'result',
  config: {
    game: 'subasta',
    auction_theme: 'Qa tema',
    auction_items: 2,
    recent_catalog: ['QaUno', 'QaDos'],
    catalog: [
      { name: 'QaUno', note: 'uno', tier: 'popular' },
      { name: 'QaDos', note: 'dos', tier: 'medio' },
    ],
    reveal_at: '1970-01-01T00:00:05.000Z',
    game_state: {
      item_index: 2,
      players: [
        { id: 'host', name: 'Hosta', money: 19, items: [{ name: 'QaUno', cost: 1 }], slots: 4 },
        { id: 'p2', name: 'Beto', money: 19, items: [{ name: 'QaDos', cost: 1 }], slots: 4 },
      ],
      order: [0, 1],
      starter_index: 0,
    },
  },
});

/** Mount the real end screen in room mode (`fromRoom` is how it arrives). */
async function mountEnd({ host = true, room = finishedRoom(), params = { fromRoom: true } } = {}) {
  state.roomCode = params.fromRoom === false ? null : 'CODE';
  state.isHost = host;
  state.playerId = host ? 'host' : 'p2';
  state.game = 'subasta';
  m.supabase.room = room;
  const screen = m.screens['subasta-end'](params);
  await flushAll();
  return screen;
}

/** The rooms realtime handler the screen subscribed with. */
function roomsHandler() {
  const channel = m.supabase.channels.at(-1);
  return channel?.handlers.find((h) => h.filter?.table === 'rooms')?.cb;
}

const primaryButton = (screen) => descendants(screen).find((n) => n.tag === 'button' && n.className.includes('primary'));

const statusLine = (screen) => findByClass(screen, 'status-line');
const findAllByClass = (root, cls) =>
  descendants(root).filter((n) => (String(n.className || '')).split(/\s+/).includes(cls));
const mesaNames = (screen) => findAllByClass(screen, 'mesa-name').map((n) => n.textContent);
const noteValues = (screen) => findAllByClass(screen, 'note').map((n) => n.textContent);

beforeEach(() => {
  m.goCalls.length = 0;
  m.loteriaTeams = null;
  m.loteriaScores = null;
  m.showRegisterSheet = async () => null;
  m.supabase = makeSupabase();
  resetState();
  window.matchMedia = (query) => ({ matches: true, media: query });
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 });
});

afterEach(() => {
  clearPageTimers();
  mock.timers.reset();
});

// ---- root hook ------------------------------------------------------------

test('end screen root is tagged data-game="subasta" so the shared no-cone rule covers it', async () => {
  const screen = await mountEnd({ host: true });
  assert.equal(screen.attrs['data-game'], 'subasta', 'end root must carry the Subasta hook');
  assert.ok(screen.classList.contains('screen'), 'end root is the .screen element');
});

// ---- decision rules the screen is built on --------------------------------

test('endAction: local games go home, the host reopens the room, a guest waits', () => {
  assert.equal(endAction({ roomMode: false, isHost: true }), 'home');
  assert.equal(endAction({ roomMode: false, isHost: false }), 'home');
  assert.equal(endAction({ roomMode: true, isHost: true }), 'reopen-lobby');
  assert.equal(endAction({ roomMode: true, isHost: false }), 'wait');
});

test('endRoute: a room back in the lobby is followed, anything else keeps waiting', () => {
  assert.equal(endRoute({ deleted: true, state: 'lobby' }), 'gone');
  assert.equal(endRoute({ deleted: false, state: 'result' }), 'stay');
  assert.equal(endRoute({ deleted: false, state: 'playing' }), 'stay');
  assert.equal(endRoute({ deleted: false, state: undefined }), 'stay');
  assert.equal(endRoute({ deleted: false, state: 'lobby' }), 'lobby');
  assert.equal(endRoute(), 'stay');
});

test('resetRoomConfig drops the finished game data, including reveal_at, and keeps the room a Subasta room', () => {
  const before = finishedRoom().config;
  const after = resetRoomConfig(before);
  for (const key of ['game_state', 'catalog', 'auction_items', 'auction_theme', 'reveal_at']) {
    assert.equal(key in after, false, `resetRoomConfig kept ${key}`);
  }
  assert.equal(after.game, 'subasta', 'the lobby must still offer the Subasta setup');
  assert.deepEqual(after.recent_catalog, ['QaUno', 'QaDos'], 'the repeat-guard list is history, not game data');
  assert.ok('game_state' in before, 'the input config must not be mutated');
});

// ---- host: the room goes back to the lobby, players stay -------------------

test('host "Volver a la sala" rewinds the room to the lobby and stays in it', async () => {
  const screen = await mountEnd({ host: true });
  const button = primaryButton(screen);
  assert.equal(label(button), 'Volver a la sala');
  // The summary still names both players before acting.
  assert.deepEqual(mesaNames(screen), ['Hosta', 'Beto']);

  button.onclick();
  await flushAll(6);

  const save = m.supabase.roomUpdates.find((p) => p.state === 'lobby');
  assert.ok(save, 'the host never brought the room back to the lobby');
  assert.equal(save.config.game, 'subasta');
  assert.equal('game_state' in save.config, false, 'the finished snapshot survived');
  assert.equal('catalog' in save.config, false, 'the old catalog survived');
  assert.equal('reveal_at' in save.config, false, 'the finished game reveal timestamp survived');
  assert.equal(m.supabase.roomDeletes, 0, 'the host must NOT destroy the room');
  assert.equal(m.supabase.playerDeletes, 0, 'the host must NOT delete players');
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

// ---- guest: wait on the end screen, follow the room when it reopens -------

test('guest "Volver a la sala" waits on the end screen without leaving the room', async () => {
  const screen = await mountEnd({ host: false });
  const button = primaryButton(screen);
  assert.equal(label(button), 'Volver a la sala');

  button.onclick();
  await flushAll();

  assert.equal(m.supabase.roomUpdates.length, 0, 'a guest must not write the room');
  assert.equal(m.supabase.roomDeletes, 0, 'a guest must not delete the room');
  assert.equal(m.supabase.playerDeletes, 0, 'a guest must not delete itself');
  assert.deepEqual(m.goCalls, [], 'a guest must not be sent home');
  const note = statusLine(screen);
  assert.ok(note, 'the waiting note is missing');
  assert.match(note.textContent.trim(), /^Esperando a que el anfitrión regrese a la sala…$/);
  assert.equal(primaryButton(screen), undefined, 'the button is replaced by the waiting state');
});

test('guest end screen goes to the lobby by itself when the room reopens', async () => {
  await mountEnd({ host: false });
  const handler = roomsHandler();
  assert.ok(handler, 'the end screen subscribed to the room');

  handler({ eventType: 'UPDATE', new: { id: 'CODE', state: 'lobby', config: { game: 'subasta' } } });
  await flushAll();

  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
  assert.equal(m.supabase.playerDeletes, 0, 'following the room must not drop the player row');
});

test('guest end screen leaves for home when the room is destroyed', async () => {
  await mountEnd({ host: false });
  roomsHandler()({ eventType: 'DELETE', old: { id: 'CODE' }, new: null });
  await flushAll();

  assert.equal(m.supabase.playerDeletes, 1, 'a joiner removes its own row on the way out');
  assert.equal(state.notice, 'Quien creó la sala salió de la sala.');
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);
});

test('guest end screen polls the room as a net under the realtime channel', async () => {
  await mountEnd({ host: false });
  // The websocket froze (backgrounded phone): the room came back to the lobby
  // meanwhile and only the 6 s read will see it.
  m.supabase.room = { id: 'CODE', state: 'lobby', config: { game: 'subasta' } };
  mock.timers.tick(6000);
  await flushAll(6);
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

// ---- failures and the secondary exit --------------------------------------

test('host keeps the end screen with a gold retry note when the room update fails', async () => {
  const screen = await mountEnd({ host: true });
  m.supabase.updateError = { message: 'rls says no' };
  primaryButton(screen).onclick();
  await flushAll(6);

  assert.deepEqual(m.goCalls, [], 'a failed reset must not pretend it worked');
  const note = statusLine(screen);
  assert.ok(note, 'no feedback after the failed reset');
  assert.match(note.textContent, /No se pudo volver a la sala/);
  assert.ok(primaryButton(screen), 'the host must be able to try again');
});

test('topbar "Salir de la sala" keeps today\'s behaviour: the host destroys the room and goes home', async () => {
  const screen = await mountEnd({ host: true });
  const back = findByClass(screen, 'back');
  assert.equal(label(back), 'Salir de la sala');
  back.onclick();
  await flushAll(6);

  assert.equal(m.supabase.roomDeletes, 1, 'Salir de la sala still deletes the host room');
  assert.deepEqual(
    m.supabase.roomUpdates.filter((p) => 'state' in p),
    [],
    'Salir de la sala must not rewind anything',
  );
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);
});

// ---- synchronized countdown reveal ----------------------------------------

test('the end screen shows the synced countdown first and reveals every table at once at zero', async () => {
  window.matchMedia = () => ({ matches: false });
  const screen = await mountEnd({ host: true });

  assert.equal(findByClass(screen, 'headline-kicker').textContent, 'Y el ganador es…');
  assert.equal(findByClass(screen, 'countdown')?.textContent, '3');
  assert.equal(findAllByClass(screen, 'mesa').length, 0, 'no table is shown during the countdown');
  assert.equal(findByClass(screen, 'key-card'), undefined, 'the legend waits for the reveal');
  assert.equal(primaryButton(screen), undefined, 'the actions wait for the reveal');
  assert.equal(findByClass(screen, 'headline-title'), undefined);
  assert.doesNotMatch(screen.textContent, /9\.1|QaUno/, 'scores stay hidden during the countdown');

  mock.timers.tick(1666);
  assert.equal(findByClass(screen, 'countdown')?.textContent, '2');
  assert.equal(findAllByClass(screen, 'mesa').length, 0);
  assert.equal(primaryButton(screen), undefined);

  mock.timers.tick(1667);
  assert.equal(findByClass(screen, 'countdown')?.textContent, '1');
  assert.equal(findAllByClass(screen, 'mesa').length, 0);

  mock.timers.tick(1667);
  assert.deepEqual(mesaNames(screen), ['Hosta', 'Beto'], 'all tables appear at once');
  assert.ok(findByClass(screen, 'key-card'), 'the legend appears with the tables');
  assert.equal(findByClass(screen, 'countdown'), undefined, 'the countdown is gone at zero');
  assert.equal(label(primaryButton(screen)), 'Volver a la sala');
  assert.equal(findByClass(screen, 'headline-title'), undefined);
});

test('the end screen respects prefers-reduced-motion: straight to all tables, no countdown timers', async () => {
  window.matchMedia = () => ({ matches: true });
  const screen = await mountEnd({ host: true });
  assert.equal(findByClass(screen, 'countdown'), undefined, 'reduced motion never shows the countdown');
  assert.deepEqual(mesaNames(screen), ['Hosta', 'Beto']);
  assert.ok(findByClass(screen, 'key-card'));
  assert.equal(label(primaryButton(screen)), 'Volver a la sala');
  assert.equal(findByClass(screen, 'headline-title'), undefined);
  assert.doesNotMatch(screen.textContent, /Que empiece el debate/i);
});

test('a guest reads reveal_at from rooms.config, never writes it, and reaches zero at the same instant', async () => {
  window.matchMedia = () => ({ matches: false });
  const room = finishedRoom();
  // The host wrote reveal_at two seconds before this phone arrived: 3 s remain.
  room.config.reveal_at = '1970-01-01T00:00:03.000Z';
  const screen = await mountEnd({ host: false, room });

  assert.equal(findByClass(screen, 'countdown')?.textContent, '2');
  assert.equal(findAllByClass(screen, 'mesa').length, 0);
  mock.timers.tick(3000);
  assert.deepEqual(mesaNames(screen), ['Hosta', 'Beto']);
  assert.equal(label(primaryButton(screen)), 'Volver a la sala');
  assert.equal(findByClass(screen, 'headline-title'), undefined);
  assert.equal(m.supabase.roomUpdates.length, 0, 'a guest must not write reveal_at or the room');
});

test('late arrival (reveal_at already past) shows all tables immediately, no countdown', async () => {
  window.matchMedia = () => ({ matches: false });
  const room = finishedRoom();
  room.config.reveal_at = '1969-12-31T23:59:50.000Z';
  const screen = await mountEnd({ host: false, room });

  assert.equal(findByClass(screen, 'countdown'), undefined);
  assert.deepEqual(mesaNames(screen), ['Hosta', 'Beto']);
  assert.ok(findByClass(screen, 'key-card'));
  assert.equal(label(primaryButton(screen)), 'Volver a la sala');
  assert.equal(findByClass(screen, 'headline-title'), undefined);
});

test('missing or invalid reveal_at waits a short grace, then shows the tables instead of blocking forever', async () => {
  window.matchMedia = () => ({ matches: false });
  for (const revealAt of [undefined, 'basura']) {
    m.supabase = makeSupabase();
    const room = finishedRoom();
    if (revealAt === undefined) delete room.config.reveal_at;
    else room.config.reveal_at = revealAt;
    const screen = await mountEnd({ host: false, room });
    assert.equal(findByClass(screen, 'headline-kicker').textContent, 'Y el ganador es…');
    assert.equal(findAllByClass(screen, 'mesa').length, 0, 'grace has not elapsed yet');
    assert.equal(primaryButton(screen), undefined);

    mock.timers.tick(1999);
    assert.equal(findAllByClass(screen, 'mesa').length, 0, 'still inside the short grace');
    mock.timers.tick(1);
    assert.deepEqual(mesaNames(screen), ['Hosta', 'Beto']);
    assert.equal(findByClass(screen, 'countdown'), undefined);
    assert.equal(label(primaryButton(screen)), 'Volver a la sala');
  }
});

// ---- local / offline mode is untouched ------------------------------------

test('local game over keeps "Volver al inicio" and goes home without touching the room', async () => {
  const screen = await mountEnd({ host: true, room: null, params: { fromRoom: false } });
  const button = primaryButton(screen);
  assert.equal(label(button), 'Volver al inicio');
  button.onclick();
  await flushAll();

  assert.equal(window.location.href, '/');
  assert.equal(m.supabase.roomUpdates.length, 0);
  assert.equal(m.supabase.roomDeletes, 0);
  assert.deepEqual(m.goCalls, []);
});

// ---- private AI scores: the T11 contract ----------------------------------
// `subasta_scores(p_code)` returns one row per character ({name, aura,
// trayectoria, utilidad, quimica, legado}). The scores stay private during the
// game and only the end screen asks for them, once, when it mounts. Everything
// that can go wrong (demo game, RPC not deployed yet, no row for a character)
// is a «—», never an error.

const SCORE_ROWS = [
  { name: 'QaUno', aura: 9.1, trayectoria: 9.4, utilidad: 8.6, quimica: 7.9, legado: 9.5 },
  { name: 'QaDos', aura: 8.2, trayectoria: 8.6, utilidad: 8.4, quimica: 7.0, legado: 8.8 },
];

test('the end screen asks for the private scores once and hands the rows to the mesas', async () => {
  m.supabase.rpcRows = SCORE_ROWS;
  const screen = await mountEnd({ host: true });

  assert.deepEqual(
    m.supabase.rpcCalls,
    [{ name: 'subasta_scores', args: { p_code: 'CODE' } }],
    'the room code travels as p_code',
  );
  assert.deepEqual(
    noteValues(screen).slice(0, 5),
    ['9.1', '9.4', '8.6', '7.9', '9.5'],
    'the fetched rows reach the Hosta table',
  );
  assert.deepEqual(
    noteValues(screen).slice(5, 10),
    ['8.2', '8.6', '8.4', '7.0', '8.8'],
    'the fetched rows reach the Beto table',
  );

  // Fetched once at mount: the 6 s poll only follows the room state.
  mock.timers.tick(6000);
  await flushAll(6);
  mock.timers.tick(6000);
  await flushAll(6);
  assert.equal(m.supabase.rpcCalls.length, 1, 'the scores are fetched exactly once');
});

test('an RPC error shows dashes, never an error asserting on screen', async () => {
  m.supabase.rpcError = { message: 'function public.subasta_scores does not exist' };
  const screen = await mountEnd({ host: true });

  assert.ok(noteValues(screen).length > 0, 'the tables are painted');
  assert.ok(noteValues(screen).every((v) => v === '—'), 'a missing score is simply a dash');
  assert.ok(primaryButton(screen), 'the end screen still works');
  assert.equal(statusLine(screen), undefined, 'no notice, no error look');
  assert.doesNotMatch(screen.textContent, /error|no se pudo|falló|sin datos/i);
  assert.deepEqual(m.goCalls, [], 'a failed fetch never navigates');
});

test('a rejected RPC request cannot take the end screen down', async () => {
  m.supabase.rpcReject = new TypeError('Failed to fetch');
  const screen = await mountEnd({ host: false });

  assert.ok(primaryButton(screen), 'the end screen still mounts');
  assert.equal(statusLine(screen), undefined);
  assert.deepEqual(m.goCalls, []);
});

test('a local game never asks for scores: its mesas are all dashes', async () => {
  const screen = await mountEnd({ host: true, room: null, params: { fromRoom: false } });

  assert.deepEqual(m.supabase.rpcCalls, [], 'a local game has no room to score');
  assert.equal(findAllByClass(screen, 'mesa').length, 0, 'no room means no tables here');
  assert.equal(findByClass(screen, 'headline-title'), undefined);
});

test('demo game over paints the same mesas and goes home without the RPC', async () => {
  // The offline game has one player and no room; bidding all four items fills
  // every slot, which is how that game finishes. Registro D saves with one tap
  // on the winner row at the live price.
  const screen = m.screens['subasta-game']({
    players: [{ id: 'me', name: 'Yo', avatar: 'cat' }],
    items: [{ name: 'QaUno' }, { name: 'QaDos' }, { name: 'QaTres' }, { name: 'QaCuatro' }],
  });
  await flushAll();
  // One tap is the whole offline game: with a single player there is nobody to
  // bid against, so the remaining items are handed over and it ends.
  const target = findByClass(screen, 'target-row');
  assert.ok(target, 'the tappable player row is missing');
  target.onclick();
  await flushAll(6);

  assert.deepEqual(m.supabase.rpcCalls, [], 'the demo game asks nobody for scores');
  assert.deepEqual(mesaNames(screen), ['Yo'], 'the same mesas component');
  assert.equal(findAllByClass(screen, 'cname').length, 4, 'all four won characters are listed');
  assert.ok(noteValues(screen).every((v) => v === '—'), 'a demo game has no scores');
  assert.equal(findByClass(screen, 'headline-title'), undefined);
  assert.doesNotMatch(screen.textContent, /Que empiece el debate/i);

  const topbarBack = findByClass(screen, 'back');
  assert.ok(topbarBack, 'demo game-over topbar missing');
  assert.equal(label(topbarBack), 'Juegos', 'offline game over returns to the hub');
  const home = primaryButton(screen);
  assert.equal(label(home), 'Volver al inicio');
  home.onclick();
  await flushAll();
  assert.equal(window.location.href, '/');
});
