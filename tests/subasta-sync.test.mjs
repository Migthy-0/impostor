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
      const q = { select: null, filters: [], deleting: false };
      let pendingUpsert = null;
      const applyFilters = (rows) => {
        let out = Array.isArray(rows) ? [...rows] : rows;
        if (!Array.isArray(out)) return out;
        for (const [col, val] of q.filters) {
          out = out.filter((row) => row && row[col] === val);
        }
        return out;
      };
      const resolveQuery = async () => {
        if (table === 'rooms') {
          if (q.select === 'state, config') return { data: client.pollRoom, error: null };
          if (q.select === 'last_seen') return { data: { last_seen: '2026-01-01T00:00:00.000Z' }, error: null };
          return { data: client.initialRoom, error: null };
        }
        if (table === 'players') return { data: client.initialPlayers, error: null };
        if (table === 'subasta_registrations') {
          return { data: applyFilters(client.registrations), error: null };
        }
        return { data: null, error: null };
      };
      const builder = {
        select(cols) { q.select = cols; return builder; },
        eq(col, val) { q.filters.push([col, val]); return builder; },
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
          if (table === 'subasta_registrations') {
            client.regUpserts.push(row);
            const i = client.registrations.findIndex(
              (r) =>
                r.room_code === row.room_code &&
                r.item_index === row.item_index &&
                r.player_id === row.player_id,
            );
            if (i >= 0) client.registrations[i] = { ...row };
            else client.registrations.push({ ...row });
          }
          return Promise.resolve({ data: null, error: null });
        },
        delete() {
          q.deleting = true;
          if (table === 'subasta_registrations') client.regDeletes += 1;
          return builder;
        },
        then(onFulfilled, onRejected) {
          if (q.deleting && table === 'subasta_registrations') {
            const doomed = new Set();
            client.registrations.forEach((row, i) => {
              const match = q.filters.every(([col, val]) => row[col] === val);
              if (match) doomed.add(i);
            });
            client.registrations = client.registrations.filter((_, i) => !doomed.has(i));
            return Promise.resolve({ data: null, error: null }).then(onFulfilled, onRejected);
          }
          return resolveQuery().then(onFulfilled, onRejected);
        },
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
export const REVEAL_COUNTDOWN_MS = 5000;
export const loteriaCards = (teams) => g().loteriaCards(teams);
`;

const GAME_ICONS_SRC = `
const g = () => globalThis.__subastaMocks;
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
  if (url.endsWith('/src/games/subasta/components/loteria-cards.js')) return LOTERIA_SRC;
  if (url.endsWith('/src/games/subasta/game-icons.js')) return GAME_ICONS_SRC;
  if (url.endsWith('/src/games/subasta/subasta-game.css')) return 'export {};';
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
  { name: 'X1', note: 'Uno.', tier: 'popular' },
  { name: 'X2', note: 'Dos.', tier: 'popular' },
  { name: 'X3', note: 'Tres.', tier: 'medio' },
  { name: 'X4', note: 'Cuatro.', tier: 'medio' },
  { name: 'Goku', note: 'El protagonista.', tier: 'popular' },
  { name: 'Vegeta', note: 'El príncipe.', tier: 'medio' },
];

/** Shared snapshot: Ana is full (lots 0..3), Beto still open; lot 4 (Goku)
 *  is pending and lot 5 (Vegeta) follows. */
const SNAP = {
  item_index: 4,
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
  lots: [
    { index: 0, name: 'X1', winner_id: 'p1', price: 1, auto: false },
    { index: 1, name: 'X2', winner_id: 'p1', price: 1, auto: false },
    { index: 2, name: 'X3', winner_id: 'p1', price: 1, auto: false },
    { index: 3, name: 'X4', winner_id: 'p1', price: 1, auto: false },
    { index: 4, name: 'Goku', winner_id: null, price: 0, auto: false },
    { index: 5, name: 'Vegeta', winner_id: null, price: 0, auto: false },
  ],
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

const buttonsByClass = (root, cls) =>
  descendants(root).filter((n) => (String(n.className || '')).split(/\s+/).includes(cls));

const childByClass = (root, cls) => findByClass(root, cls);

/** All buttons in the current screen with a given aria-label. */
const byAria = (root, label) =>
  descendants(root).find((n) => n.attrs?.['aria-label'] === label);

/** Click the target row for a player (Registro D one-tap winner). */
function tapPlayerRow(screen, playerId) {
  const row = descendants(screen).find(
    (n) => String(n.className || '').split(/\s+/).includes('target-row')
      && n.attrs?.['data-player'] === playerId,
  );
  assert.ok(row, `target row for ${playerId} is missing`);
  row.onclick();
}

/** Bump the live price to $5 with the + button. */
function setLivePriceToFive(screen) {
  const plus = byAria(screen, 'Sumar 1 al precio vivo');
  assert.ok(plus, 'live price + button is missing');
  for (let i = 0; i < 4; i += 1) {
    plus.onclick();
  }
}

/**
 * Drive the public flow that ends the game: the host bumps the live price to
 * $5 and taps Beto as the winner of the last lot; the registration row is
 * written, the host mirrors it into the snapshot, auto-assigns the remaining
 * lot at $0 and saves the finished state.
 */
async function hostRegistersLastItem(screen) {
  setLivePriceToFive(screen);
  tapPlayerRow(screen, 'p2');
  for (let i = 0; i < 12; i += 1) await flush();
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
  const nextSnap = snap();
  nextSnap.item_index = 5;
  nextSnap.lots[4] = { index: 4, name: 'Goku', winner_id: 'p2', price: 5, auto: false };
  nextSnap.players[1].items = [{ name: 'Goku', cost: 5 }];
  nextSnap.players[1].money = 15;
  roomsHandler()({
    eventType: 'UPDATE',
    new: {
      id: 'CODE',
      state: 'playing',
      config: { game: 'subasta', game_state: nextSnap },
    },
  });
  await flush();
  assert.equal(itemName(screen), 'Vegeta', 'joiner blanked the catalog on a catalog-less update');
});

test('a non-host phone renders the read-only live board and never writes registrations', async () => {
  const room = { id: 'CODE', state: 'playing', config: { game: 'subasta', catalog: CATALOG, game_state: snap() } };
  const screen = mountSubasta({
    host: false,
    stateRoom: { config: { game: 'subasta' } },
    room,
  });
  await flush();
  await flush();

  assert.equal(itemName(screen), 'Goku', 'the guest sees the same live lot');
  assert.equal(findByClass(screen, 'ro-hint')?.textContent, 'Quien creó la sala anota quién se queda cada lote');
  assert.equal(buttonsByClass(screen, 'target-row').length, 0, 'no target buttons on a guest phone');
  assert.equal(buttonsByClass(screen, 'inline-step').length, 0, 'no price stepper on a guest phone');
  assert.equal(buttonsByClass(screen, 'hist-fix').length, 0, 'no Corregir buttons on a guest phone');
  assert.equal(findByClass(screen, 'fix-layer'), undefined, 'no correction sheet on a guest phone');
  assert.equal(buttonsByClass(screen, 'ro-row').length, 2, 'players, money and slots stay visible');
  assert.doesNotMatch(screen.textContent, /Corregir|Quitar/);

  // A registration event and the 6 s poll only refresh the shared board; the
  // guest never writes a registration row or the room.
  m.supabase.pollRoom = { state: 'playing', config: room.config };
  const reg = m.supabase.channels
    .flatMap((c) => c.handlers)
    .find((h) => h.filter?.table === 'subasta_registrations');
  assert.ok(reg, 'the guest subscribed to registration changes');
  reg.cb({ eventType: 'INSERT', new: { room_code: 'CODE', item_index: 4 } });
  mock.timers.tick(6000);
  await flush();
  await flush();

  assert.equal(m.supabase.regUpserts.length, 0, 'a guest never upserts registrations');
  assert.equal(m.supabase.regDeletes, 0, 'a guest never deletes registrations');
  assert.equal(m.supabase.roomUpdates.filter((p) => p.config).length, 0, 'a guest never mirrors the snapshot');
  assert.equal(
    m.supabase.roomUpdates.some((p) => p.config && 'reveal_at' in p.config),
    false,
    'a guest never writes reveal_at',
  );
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
  assert.equal(savedSnap.item_index, 6, 'snapshot must be past the last catalog item');
  const beto = savedSnap.players.find((p) => p.id === 'p2');
  assert.deepEqual(beto.items, [
    { name: 'Goku', cost: 5 },
    { name: 'Vegeta', cost: 0 },
  ], 'winner keeps the auctioned item and the auto-assigned remainder');
  assert.equal(beto.money, 15, 'winner paid the registered price');
  assert.deepEqual(save.config.catalog, CATALOG, 'finished save must keep the catalog too');
  assert.equal(
    save.config.reveal_at,
    '1970-01-01T00:00:05.000Z',
    'the host sets the shared reveal timestamp once (now + 5 s countdown)',
  );
  assert.ok(m.goCalls.some((c) => c.name === 'subasta-end'), 'host must route to the shared end screen');
});

test('host writes reveal_at into the freshest room config and never overwrites a key another writer added', async () => {
  const screen = mountSubasta({
    host: true,
    stateRoom: { config: { game: 'subasta' } },
    room: { id: 'CODE', state: 'playing', config: { game: 'subasta', catalog: CATALOG, game_state: snap() } },
  });
  await flush();
  await flush();

  // Another writer touched the room row after this phone mounted: the finished
  // save must merge into the freshest config instead of replacing it.
  m.supabase.initialRoom.config.recent_catalog = ['Goku', 'Vegeta'];
  m.supabase.initialRoom.config.auction_theme = 'Dragon Ball';

  const save = await hostRegistersLastItem(screen);
  assert.ok(save, 'host never saved the result');
  assert.equal(save.state, 'result');
  assert.equal(save.config.reveal_at, '1970-01-01T00:00:05.000Z');
  assert.deepEqual(save.config.recent_catalog, ['Goku', 'Vegeta'], 'a fresher key was overwritten');
  assert.equal(save.config.auction_theme, 'Dragon Ball', 'a fresher key was overwritten');
  assert.deepEqual(save.config.catalog, CATALOG);
});

test('host never rewrites an existing reveal_at when the finished save runs again', async () => {
  const room = {
    id: 'CODE',
    state: 'playing',
    config: {
      game: 'subasta',
      catalog: CATALOG,
      reveal_at: '2026-01-01T00:00:05.000Z',
      game_state: snap(),
    },
  };
  const screen = mountSubasta({ host: true, stateRoom: { config: { game: 'subasta' } }, room });
  await flush();
  await flush();

  const save = await hostRegistersLastItem(screen);
  assert.ok(save, 'host never saved the result');
  assert.equal(save.state, 'result');
  assert.equal(save.config.reveal_at, '2026-01-01T00:00:05.000Z', 'reveal_at must be idempotent');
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
