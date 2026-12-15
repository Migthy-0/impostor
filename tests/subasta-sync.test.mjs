import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Mounts the real src/games/subasta/screens/subasta.js in Node by mocking its
 * DOM/supabase/UI dependencies with a module load hook, exactly like
 * tests/lobby-sync.test.mjs and tests/card-info.test.mjs. The sync bug is
 * reproduced through the public interface only: mounting the screen with a
 * stale lobby `state.room` snapshot, firing realtime rooms UPDATE payloads
 * by hand and clicking the register button. The rooms UPDATE payload the
 * host writes is captured by the fake supabase client and asserted verbatim.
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
    onclick: typeof attrs.onclick === 'function' ? attrs.onclick : null,
  };
  node.classList = classList(node);
  node.append = (...kids) => { node.children.push(...flatten(kids)); };
  node.replaceChildren = (...kids) => { node.children = flatten(kids); };
  node.remove = () => {};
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
  return node;
}

function topbar() {
  return makeNode('nav', { class: 'topbar' });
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
  return descendants(root).find((n) => (n.className || '').split(/\s+/).includes(cls));
}

/** Configurable fake supabase client; realtime events are fired manually. */
function makeSupabase() {
  const client = {
    initialRoom: null, // what rooms.select('*') returns (mount + fresh re-read)
    pollRoom: null, // what the joiner poll's rooms.select('state, config') sees
    initialPlayers: [], // roster seed
    registrations: [], // subasta_registrations rows the arbiter reads
    roomUpdates: [], // every rooms.update(...) payload (incl. heartbeat last_seen)
    regUpserts: [],
    regDeletes: 0,
    channels: [],
    from(table) {
      const q = { select: null };
      const resolveQuery = async () => {
        if (table === 'rooms') {
          if (q.select === 'state, config') return { data: client.pollRoom, error: null };
          if (q.select === 'last_seen') return { data: { last_seen: '2026-01-01T00:00:00.000Z' }, error: null };
          return { data: client.initialRoom, error: null };
        }
        if (table === 'players') return { data: client.initialPlayers, error: null };
        if (table === 'subasta_registrations') return { data: client.registrations, error: null };
        return { data: null, error: null };
      };
      const builder = {
        select(cols) { q.select = cols; return builder; },
        eq() { return builder; },
        order() { return builder; },
        maybeSingle() { return resolveQuery(); },
        single() { return resolveQuery(); },
        update(patch) {
          if (table === 'rooms') client.roomUpdates.push(patch);
          const upd = {
            eq() { return upd; },
            then(onFulfilled, onRejected) {
              return Promise.resolve({ data: null, error: null }).then(onFulfilled, onRejected);
            },
          };
          return upd;
        },
        upsert(row) {
          if (table === 'subasta_registrations') client.regUpserts.push(row);
          return Promise.resolve({ data: null, error: null });
        },
        delete() {
          if (table === 'subasta_registrations') client.regDeletes += 1;
          return builder;
        },
        // supabase query builders are thenable: `await supabase.from('rooms').select(...)`
        then(onFulfilled, onRejected) { return resolveQuery().then(onFulfilled, onRejected); },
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
      client.channels.push(ch);
      return ch;
    },
    auth: { getUser: async () => ({ data: { user: null } }) },
  };
  return client;
}

// ---- module mock sources (read from globalThis.__subastaMocks at call time) --

const SUPABASE_SRC = `
const g = () => globalThis.__subastaMocks;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name);
`;

const UI_SRC = `
const g = () => globalThis.__subastaMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function topbar(backTo, label) { return g().topbar(backTo, label); }
export function musicButton() { return null; }
`;

const ICONS_SRC = `
const g = () => globalThis.__subastaMocks;
export const icons = g().icons;
export const CATEGORY_ICONS = {};
`;

const AVATAR_SRC = `
const g = () => globalThis.__subastaMocks;
export const colorFor = (id) => g().colorFor(id);
export const PLAYER_COLORS = [];
`;

const REGISTER_SHEET_SRC = `
const g = () => globalThis.__subastaMocks;
export const showRegisterSheet = (players) => g().showRegisterSheet(players);
`;

const LOTERIA_SRC = `
const g = () => globalThis.__subastaMocks;
export const loteriaCards = (teams) => g().loteriaCards(teams);
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/avatar.js')) return AVATAR_SRC;
  if (url.endsWith('/src/games/subasta/components/register-sheet.js')) return REGISTER_SHEET_SRC;
  if (url.endsWith('/src/games/subasta/components/loteria-cards.js')) return LOTERIA_SRC;
  return null;
}

// ---- shared mock state -----------------------------------------------------

const icons = new Proxy(
  {},
  { get() { return () => makeNode('svg', { class: 'ic' }); } },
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
m.loteriaCards = () => makeNode('div', { class: 'loteria' });
m.sheetResult = null;
m.showRegisterSheet = async () => m.sheetResult ?? null;
m.supabase = makeSupabase();
globalThis.__subastaMocks = m;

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
await import('../src/games/subasta/screens/subasta.js');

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

/** The catalog the edge function wrote into the room row. */
const CATALOG = [
  { name: 'Goku', note: 'El protagonista.', tier: 'popular' },
  { name: 'Vegeta', note: 'El príncipe.', tier: 'medio' },
];

/** Shared snapshot: Ana is full, Beto still open — one auction from the end. */
const SNAP = {
  item_index: 0,
  players: [
    {
      id: 'p1',
      name: 'Ana',
      money: 16,
      items: [
        { name: 'X1', cost: 1 },
        { name: 'X2', cost: 1 },
        { name: 'X3', cost: 1 },
        { name: 'X4', cost: 1 },
      ],
      slots: 4,
    },
    { id: 'p2', name: 'Beto', money: 20, items: [], slots: 4 },
  ],
  order: [0, 1],
  starter_index: 0,
};

/** A fresh deep copy per mount: applySnapshot shares the players' items
 *  arrays by reference, so one test's result must never leak into the next
 *  mount's snapshot (in production every snapshot arrives as fresh JSON). */
const snap = () => structuredClone(SNAP);

/**
 * Mount the real screen in room mode. `stateRoom` is the stale lobby
 * `state.room` snapshot; `room` is what the mount-time rooms fetch returns.
 */
function mountSubasta({ host = true, room, stateRoom = null, players = [] }) {
  state.roomCode = 'CODE';
  state.isHost = host;
  state.playerId = host ? 'host' : 'p2';
  state.game = 'subasta';
  state.room = stateRoom;
  m.supabase.initialRoom = room;
  m.supabase.initialPlayers = players;
  return m.screens['subasta-game']({});
}

function roomsHandler() {
  const channel = m.supabase.channels[0];
  return channel.handlers.find((h) => h.filter?.table === 'rooms').cb;
}

const itemName = (screen) => findByClass(screen, 'item-name')?.textContent;

/** First captured rooms.update payload that carries a config (not the
 *  heartbeat's last_seen-only patch). */
const configSave = () => m.supabase.roomUpdates.find((p) => p.config);

/**
 * Drive the public flow that ends the game: the host registers the last open
 * player as the winner, every registration row agrees, the arbiter applies
 * the result, auto-assigns the remaining item and saves the finished state.
 */
async function hostRegistersLastItem(screen) {
  m.sheetResult = { playerId: 'p2', price: 5 };
  m.supabase.registrations = [
    { player_id: 'host', winner_id: 'p2', price: 5, confirmed: true },
    { player_id: 'p2', winner_id: 'p2', price: 5, confirmed: true },
  ];
  const btn = findByClass(screen, 'register-btn');
  assert.ok(btn, 'register button missing');
  btn.onclick();
  await flush();
  await flush();
  await flush();
  return configSave();
}

beforeEach(() => {
  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  m.sheetResult = null;
  resetState();
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 });
});

afterEach(() => {
  mock.timers.reset();
});

// ---- host saveRemote must never drop keys written by others ----------------

test('host saveRemote keeps catalog, auction_theme and recent_catalog from the room row over a stale lobby snapshot', async () => {
  mountSubasta({
    host: true,
    // The lobby snapshot predates the edge function's catalog write: it only
    // knows the game marker. Basing the merge on it wipes the catalog for
    // everyone (the reported bug: the host saw the item, joiners did not).
    stateRoom: { config: { game: 'subasta' } },
    room: {
      id: 'CODE',
      state: 'playing',
      config: {
        game: 'subasta',
        auction_theme: 'Dragon Ball',
        recent_catalog: ['Goku', 'Vegeta'],
        auction_items: 14,
        catalog: CATALOG,
      },
    },
    players: [
      { id: 'host', name: 'Hosta' },
      { id: 'p2', name: 'Beto' },
    ],
  });
  await flush();
  await flush();

  const save = configSave();
  assert.ok(save, 'host never saved the seeded snapshot');
  assert.deepEqual(save.config.catalog, CATALOG, 'saveRemote dropped the catalog');
  assert.equal(save.config.auction_theme, 'Dragon Ball', 'saveRemote dropped auction_theme');
  assert.deepEqual(save.config.recent_catalog, ['Goku', 'Vegeta'], 'saveRemote dropped recent_catalog');
  assert.equal(save.config.auction_items, 14, 'saveRemote dropped auction_items');
  assert.equal(save.config.game, 'subasta', 'saveRemote dropped the game marker');
  // The seeded snapshot itself keeps its exact shape.
  assert.equal(save.config.game_state.item_index, 0);
  assert.equal(save.config.game_state.players.length, 2);
  assert.ok(!('state' in save), 'an unfinished save must not touch rooms.state');
});

test('host saveRemote restores the catalog from remote.items when the latest row config lacks it', async () => {
  const screen = mountSubasta({
    host: true,
    stateRoom: { config: { game: 'subasta' } },
    room: { id: 'CODE', state: 'playing', config: { game: 'subasta', catalog: CATALOG, game_state: snap() } },
  });
  await flush();
  await flush();

  // A realtime UPDATE arrives whose config lost the catalog: the host must
  // keep the items it already knows (remote.items) and re-attach them on its
  // next save instead of publishing a catalog-less room.
  roomsHandler()({
    eventType: 'UPDATE',
    new: { id: 'CODE', state: 'playing', config: { game: 'subasta', game_state: snap() } },
  });
  await flush();

  const save = await hostRegistersLastItem(screen);
  assert.ok(save, 'host never saved the result');
  assert.deepEqual(save.config.catalog, CATALOG, 'catalog not restored from remote.items');
});

// ---- joiner realtime: a catalog-less UPDATE must not blank the items -------

test('joiner keeps its known catalog when a realtime rooms UPDATE arrives without one', async () => {
  const screen = mountSubasta({
    host: false,
    stateRoom: { config: { game: 'subasta' } },
    room: { id: 'CODE', state: 'playing', config: { game: 'subasta', catalog: CATALOG, game_state: snap() } },
  });
  await flush();
  await flush();
  assert.equal(itemName(screen), 'Goku', 'joiner did not render the first catalog item');

  // The host saved a new snapshot whose config lost the catalog. The joiner
  // must keep the items it already knows instead of blanking to "no more
  // items" until a page refresh (the reported symptom).
  roomsHandler()({
    eventType: 'UPDATE',
    new: {
      id: 'CODE',
      state: 'playing',
      config: { game: 'subasta', game_state: { ...snap(), item_index: 1 } },
    },
  });
  await flush();
  assert.equal(itemName(screen), 'Vegeta', 'joiner blanked the catalog on a catalog-less update');
});

// ---- finished save keeps its exact contract --------------------------------

test('finished saveRemote sets rooms.state=result with the current snapshot', async () => {
  const screen = mountSubasta({
    host: true,
    stateRoom: { config: { game: 'subasta' } },
    room: { id: 'CODE', state: 'playing', config: { game: 'subasta', catalog: CATALOG, game_state: snap() } },
  });
  await flush();
  await flush();

  const save = await hostRegistersLastItem(screen);
  assert.ok(save, 'host never saved the result');
  assert.equal(save.state, 'result', 'finished save must set rooms.state to result');

  const savedSnap = save.config.game_state;
  assert.equal(savedSnap.item_index, 2, 'snapshot must be past the last item');
  const beto = savedSnap.players.find((p) => p.id === 'p2');
  assert.deepEqual(beto.items, [
    { name: 'Goku', cost: 5 },
    { name: 'Vegeta', cost: 0 },
  ], 'winner keeps the auctioned item and the auto-assigned remainder');
  assert.equal(beto.money, 15, 'winner paid the registered price');
  assert.deepEqual(save.config.catalog, CATALOG, 'finished save must keep the catalog too');
  assert.ok(m.goCalls.some((c) => c.name === 'subasta-end'), 'host must route to the shared end screen');
});

// ---- the room coming back to the lobby brings a parked player inside ------

test('joiner still on the game screen follows the room back to the lobby', async () => {
  const screen = mountSubasta({
    host: false,
    stateRoom: { config: { game: 'subasta' } },
    room: { id: 'CODE', state: 'playing', config: { game: 'subasta', catalog: CATALOG, game_state: snap() } },
  });
  await flush();
  await flush();
  assert.equal(itemName(screen), 'Goku', 'joiner did not render the first catalog item');
  m.goCalls.length = 0;

  // The host pressed "Volver a la sala" on the end screen: a player whose game
  // screen missed the 'result' update must not stay parked in the finished game.
  roomsHandler()({
    eventType: 'UPDATE',
    new: { id: 'CODE', state: 'lobby', config: { game: 'subasta' } },
  });
  await flush();

  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

test('joiner poll also follows a room that is already back in the lobby', async () => {
  mountSubasta({
    host: false,
    stateRoom: { config: { game: 'subasta' } },
    room: { id: 'CODE', state: 'playing', config: { game: 'subasta', catalog: CATALOG, game_state: snap() } },
  });
  await flush();
  await flush();
  m.goCalls.length = 0;

  // Frozen websocket (backgrounded phone): only the 6 s read sees the reopen.
  m.supabase.pollRoom = { state: 'lobby', config: { game: 'subasta' } };
  mock.timers.tick(6000);
  await flush();
  await flush();
  await flush();

  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});
