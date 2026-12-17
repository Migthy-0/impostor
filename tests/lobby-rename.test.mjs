import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { CARD_WARNING } from '../src/shared/text-privacy.js';

/**
 * Renamining yourself inside the waiting lobby: migration 0029 (a narrow
 * security-definer RPC that only touches auth.uid()'s row while the room is in
 * lobby) and the inline edit on the player's own card (shared lobby, Mansión
 * Clue gets the Impostor card layout).
 */

const root = new URL('../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');

// ---- Migration 0029 -------------------------------------------------------

const MIGRATION = 'supabase/migrations/0029_rename_player.sql';
const migrationRaw = read(MIGRATION);
const migrationNoComments = migrationRaw.replace(/--.*$/gm, '');
const migrationFlat = migrationNoComments.replace(/\s+/g, ' ').toLowerCase();

const GALLERY_IDS = [
  'cat', 'dog', 'rabbit', 'ghost', 'skull', 'crown', 'flame', 'star',
  'heart', 'rocket', 'gamepad-2', 'music', 'pizza', 'cherry', 'zap', 'moon',
];

test('0029 is a commented security-definer rename_player RPC with the app protocol gate', () => {
  assert.match(migrationRaw, /^--/m, 'migration carries the usual header comment');
  assert.match(migrationRaw, /rename_player/, 'header names the RPC');
  assert.match(
    migrationFlat,
    /create or replace function rename_player\(p_code text, p_name text, p_avatar text default null\)/,
    'signature matches rooms.id (text) and keeps p_avatar optional',
  );
  assert.match(migrationFlat, /returns void/);
  assert.match(migrationFlat, /language plpgsql/);
  assert.match(migrationFlat, /security definer/);
  assert.match(migrationFlat, /set search_path = public/);
  assert.match(migrationFlat, /if not app_proto_ok\(\) then raise exception/);
  assert.match(
    migrationFlat,
    /hay una versión nueva del juego\. recarga la página para entrar a la sala\.[\s\S]*?errcode = '42501'/,
    'same protocol refusal copy and errcode as join_room',
  );
});

test('0029 requires the room to exist and stay in lobby', () => {
  assert.match(migrationFlat, /select \* into r from rooms where id = p_code/);
  assert.match(migrationFlat, /if not found then raise exception 'no existe la sala'/);
  assert.match(migrationFlat, /if r\.state <> 'lobby' then raise exception 'la partida ya empezó'/);
});

test('0029 validates the trimmed name: non-empty and at most 16 characters', () => {
  assert.match(migrationFlat, /btrim\(p_name\)/, 'name is trimmed before validation/storage');
  assert.match(
    migrationFlat,
    /v_name = ''|(?:char_)?length\(v_name\) = 0/,
    'empty trimmed name is rejected',
  );
  assert.match(
    migrationFlat,
    /(?:char_)?length\(v_name\) > 16/,
    'names over 16 characters are rejected',
  );
  assert.match(
    migrationFlat,
    /if (?:v_name = '')[\s\S]*?raise exception[\s\S]*?if (?:char_)?length\(v_name\) > 16[\s\S]*?raise exception/,
    'both name errors are raised in Spanish server errors',
  );
});

test('0029 enforces case/space-insensitive unique names in the room excluding self', () => {
  assert.match(
    migrationFlat,
    /if exists \( select 1 from players where room_code = p_code and id <> auth\.uid\(\) and lower\(btrim\(name\)\) = lower\(btrim\(p_name\)\) \)/,
    'same unique rule as join_room, skipping the caller row',
  );
  assert.match(
    migrationFlat,
    /raise exception 'ese nombre ya está en la sala\. elige otro\.'/,
    'same duplicate-name message as join_room',
  );
});

test('0029 updates only the caller own row and fails when they are not in the room', () => {
  assert.match(
    migrationFlat,
    /update players set name = v_name, avatar = coalesce\(v_avatar, avatar\) where id = auth\.uid\(\) and room_code = p_code/,
    'only the caller row in that room is updated; null avatar keeps the saved one',
  );
  assert.match(
    migrationFlat,
    /update players[\s\S]*?if not found then raise exception/,
    'a caller without a row in the room is refused',
  );
  assert.doesNotMatch(migrationFlat, /insert into players/, 'rename never inserts players');
  assert.doesNotMatch(migrationFlat, /delete from players/, 'rename never deletes players');
  assert.doesNotMatch(migrationFlat, /create or replace function join_room/, 'join_room stays untouched');
  assert.doesNotMatch(migrationFlat, /drop function[^;]*join_room/, 'join_room stays untouched');
});

test('0029 limits avatar to the 0024 gallery whitelist and grants execute to authenticated', () => {
  for (const id of GALLERY_IDS) {
    assert.ok(
      migrationFlat.includes(`'${id}'`),
      `avatar gallery whitelist must include ${id}`,
    );
  }
  assert.match(
    migrationFlat,
    /when p_avatar in \([\s\S]*?\) then p_avatar else null end/,
    'non-gallery avatars sanitize to null (and coalesce keeps the existing icon)',
  );
  assert.match(
    migrationFlat,
    /grant execute on function rename_player\(text, text, text\) to authenticated/,
  );
});

// ---- Lobby screen / inline rename ----------------------------------------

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
    value: '',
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
    const type = typeof event === 'string' ? event : (event.type ?? 'click');
    const ev = {
      type,
      preventDefault() {},
      ...(typeof event === 'object' ? event : {}),
    };
    for (const fn of [...(node._listeners.get(type) ?? [])]) fn(ev);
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
    for (const fn of [...(this._listeners.get(event.type) ?? [])]) fn({ preventDefault() {}, ...event });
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
    rpcCalls: [],
    rpcResult: { data: null, error: null },
    rpcGate: null,
    functions: {
      async invoke(name, opts) {
        client.invokeCalls.push({ name, opts });
        return { data: { ok: true, round: { started_at: '2026-01-01T10:00:05.000Z' } }, error: null };
      },
    },
    async rpc(name, args) {
      client.rpcCalls.push({ name, args });
      if (client.rpcGate) await client.rpcGate;
      return typeof client.rpcResult === 'function'
        ? client.rpcResult(name, args)
        : client.rpcResult;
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
          return { eq: () => Promise.resolve({ data: null, error: client.updateError }) };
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
    playerAvatar: 'star',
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
globalThis.__lobbyRenameMocks = m;

const SUPABASE_SRC = `
const g = () => globalThis.__lobbyRenameMocks;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name + ':' + Math.random().toString(36).slice(2, 8));
export const ensurePlayerIdentity = async () => 'pid';
`;
const UI_SRC = `
const g = () => globalThis.__lobbyRenameMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function musicButton() { return g().musicButton(); }
export function topbar() { return g().el('nav', { class: 'topbar' }); }
`;
const STATE_SRC = `
const g = () => globalThis.__lobbyRenameMocks;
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
const g = () => globalThis.__lobbyRenameMocks;
export const icons = new Proxy({}, { get(_t, prop) { return () => g().makeIcon(prop); } });
export const CATEGORY_ICONS = {};
`;
const AVATAR_SRC = `
const g = () => globalThis.__lobbyRenameMocks;
export const colorFor = (id) => g().colorFor(id);
export const PLAYER_COLORS = [];
`;
const OVERLAY_SRC = `
const g = () => globalThis.__lobbyRenameMocks;
export const generatingOverlay = (text) => g().generatingOverlay(text);
`;
const LIFECYCLE_SRC = `
const g = () => globalThis.__lobbyRenameMocks;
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
    if (url.endsWith('/src/shared/screens/lobby.js')) {
      const source = read('src/shared/screens/lobby.js').replace('import.meta.env?.DEV', 'true');
      return { format: 'module', shortCircuit: true, source };
    }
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

const PLAYERS = [
  { id: 'p1', name: 'Mari', avatar: 'star' },
  { id: 'p2', name: 'Alex', avatar: 'star' },
  { id: 'p3', name: 'Pau', avatar: 'ghost' },
  { id: 'p4', name: 'Chuy', avatar: null },
];

const byClass = (tree, cls) => findAll(tree, (n) => hasClass(n, cls));
const ownButton = (tree) =>
  findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'player-ticket__tap'))[0];
const editingCard = (tree) => byClass(tree, 'player-ticket--editing')[0];
const editInput = (tree) =>
  findAll(tree, (n) => n.tag === 'input' && n.getAttribute('id') === 'lobby-name-input')[0];
const editStatus = (tree) =>
  findAll(tree, (n) => hasClass(n, 'player-ticket__edit-msg'))[0];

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
  m.state.playerName = 'Alex';
  m.state.playerAvatar = 'star';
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

test('lobby own card is the only one with a 44px dotted rename affordance, and only while in lobby', async () => {
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = PLAYERS;
  const tree = mountLobby();
  await settle();

  const buttons = findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'player-ticket__tap'));
  assert.equal(buttons.length, 1, 'only the player own card gets the rename button');
  const btn = buttons[0];
  assert.equal(btn.getAttribute('type'), 'button');
  assert.equal(btn.getAttribute('aria-label'), 'Alex, cambiar tu nombre');
  assert.match(textOf(btn), /Alex/, 'own name stays readable inside the button');
  assert.ok(findAll(btn, (n) => hasClass(n, 'mine-name'))[0], 'dotted underline hook on own name');
  assert.ok(findAll(btn, (n) => n.getAttribute('data-icon') === 'edit')[0], 'pencil icon on own name');

  const otherCards = findAll(
    tree,
    (n) => n.tag === 'li' && hasClass(n, 'player-ticket') && !hasClass(n, 'player-ticket--mine'),
  );
  assert.equal(otherCards.length, 3);
  for (const card of otherCards) {
    assert.equal(
      findAll(card, (n) => n.tag === 'button' && hasClass(n, 'player-ticket__tap')).length,
      0,
      'other players cards have no rename affordance',
    );
    assert.equal(findAll(card, (n) => hasClass(n, 'mine-name')).length, 0);
  }

  // Once the room is no longer in lobby there is no affordance to tap.
  m.supabase = makeSupabase();
  m.supabase.initialRoom = ROOM({ state: 'playing' });
  m.supabase.initialPlayers = PLAYERS;
  const playingTree = mountLobby();
  await settle();
  assert.equal(
    findAll(playingTree, (n) => n.tag === 'button' && hasClass(n, 'player-ticket__tap')).length,
    0,
    'no rename affordance once the round started',
  );

  // CSS hook requirements: dotted underline, touch target >=44px, gold (not red) error.
  const roomsCss = read('src/shared/styles/rooms.css');
  const tapRule = roomsCss.slice(
    roomsCss.indexOf('.player-ticket__tap'),
    roomsCss.indexOf('}', roomsCss.indexOf('.player-ticket__tap')),
  );
  assert.match(tapRule, /min-height:\s*2\.75rem/, 'touch target is at least 44px');
  assert.match(roomsCss, /\.mine-name[\s\S]*?text-decoration-style:\s*dotted/);
  const errorRule = roomsCss.slice(
    roomsCss.indexOf('.player-ticket__edit-msg'),
    roomsCss.indexOf('}', roomsCss.indexOf('.player-ticket__edit-msg')),
  );
  assert.match(errorRule, /color:\s*var\(--gold\)/, 'duplicate/empty message uses calm gold');
  assert.doesNotMatch(errorRule, /--accent|#ff4d6d|red/, 'error message is never red-looking');
});

test('dev lobby demo makes Mari the viewer so the own-card rename affordance is shown', async () => {
  const hadLocation = Object.prototype.hasOwnProperty.call(globalThis, 'location');
  const prevLocation = globalThis.location;
  try {
    for (const mode of ['blocked', 'ready', 'waiting']) {
      m.supabase = makeSupabase();
      m.state.playerId = 'p2';
      m.state.playerName = 'Alex';
      m.state.roomCode = 'CODE';
      m.state.isHost = false;
      globalThis.location = { search: `?demo=rooms&lobby=${mode}` };
      const tree = mountLobby();

      assert.equal(m.state.playerId, 'demo-mari', `${mode}: demo viewer is the demo-mari player`);
      assert.equal(m.state.playerName, 'Mari', `${mode}: demo viewer name is Mari`);
      const buttons = findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'player-ticket__tap'));
      assert.equal(buttons.length, 1, `${mode}: only Mari's card gets the rename affordance`);
      assert.equal(buttons[0].getAttribute('aria-label'), 'Mari, cambiar tu nombre');
      const ownCard = byClass(tree, 'player-ticket--mine')[0];
      assert.ok(ownCard, `${mode}: Mari's card is marked as the own card`);
      assert.match(textOf(ownCard), /Mari/);
      assert.ok(findAll(ownCard, (n) => hasClass(n, 'mine-name'))[0], `${mode}: dotted underline hook`);
      assert.ok(findAll(ownCard, (n) => n.getAttribute('data-icon') === 'edit')[0], `${mode}: pencil icon`);
    }

    // The affordance is gated on state.playerId: with no identity, nobody owns a card.
    delete globalThis.location;
    m.supabase = makeSupabase();
    m.state.playerId = null;
    m.state.roomCode = 'CODE';
    m.supabase.initialRoom = ROOM();
    m.supabase.initialPlayers = PLAYERS;
    const tree = mountLobby();
    await settle();
    assert.equal(
      findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'player-ticket__tap')).length,
      0,
      'without state.playerId no card gets the rename affordance',
    );
  } finally {
    if (hadLocation) globalThis.location = prevLocation;
    else delete globalThis.location;
  }
});

test('dev demo rename applies locally without any RPC and updates the row, state and phone storage', async () => {
  const hadLocation = Object.prototype.hasOwnProperty.call(globalThis, 'location');
  const prevLocation = globalThis.location;
  try {
    globalThis.location = { search: '?demo=rooms&lobby=ready' };
    m.supabase = makeSupabase();
    m.state.playerId = 'p2';
    m.state.playerName = 'Alex';
    m.state.playerAvatar = null;
    const tree = mountLobby();
    assert.equal(m.state.playerId, 'demo-mari');
    assert.equal(m.state.playerName, 'Mari');

    ownButton(tree).dispatchEvent({ type: 'click' });
    const input = editInput(tree);
    input.value = 'Mari2';
    input.dispatchEvent({ type: 'input' });
    findAll(tree, (n) => n.tag === 'button' && n.getAttribute('aria-label') === 'Guardar nombre')[0]
      .dispatchEvent({ type: 'click' });
    await settle();

    assert.equal(m.supabase.rpcCalls.length, 0, 'demo rename never calls supabase.rpc');
    assert.equal(editingCard(tree), undefined, 'demo rename closes edit mode');
    assert.equal(m.state.playerName, 'Mari2');
    assert.equal(m.state.playerAvatar, 'star');
    assert.equal(globalThis.localStorage.getItem('impostor:name'), 'Mari2');
    assert.equal(globalThis.localStorage.getItem('impostor:avatar'), 'star');
    const ownCard = byClass(tree, 'player-ticket--mine')[0];
    assert.match(textOf(ownCard), /Mari2/, 'the demo own card paints the new name');
  } finally {
    if (hadLocation) globalThis.location = prevLocation;
    else delete globalThis.location;
  }
});

test('tapping own card opens edit mode with input, live counter, confirm/cancel and autofocus', async () => {
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = PLAYERS;
  const tree = mountLobby();
  await settle();

  ownButton(tree).dispatchEvent({ type: 'click' });

  const card = editingCard(tree);
  assert.ok(card, 'own card enters edit mode');
  assert.equal(hasClass(card, 'player-ticket--mine'), true);
  assert.equal(hasClass(card, 'player-ticket--host'), false, 'edited card is not confused with host');
  const list = byClass(tree, 'ticket-rows')[0];
  assert.equal(hasClass(list, 'ticket-rows--editing'), true, 'list gets the compacting hook');
  assert.equal(byClass(tree, 'player-ticket').length, 4, 'all players remain rendered while editing');
  const orderedRows = findAll(tree, (n) => n.tag === 'li' && hasClass(n, 'player-ticket'));
  assert.equal(orderedRows[0], card, 'editing card goes first so the other three fit one compact row');
  assert.equal(orderedRows.slice(1).length, 3);

  const input = editInput(tree);
  assert.ok(input, 'inline input missing');
  assert.equal(input.value, 'Alex', 'input is prefilled with the current name');
  assert.equal(input.getAttribute('maxlength'), '16');
  assert.equal(input.getAttribute('type'), 'text');
  assert.equal(input.getAttribute('inputmode'), 'text');
  assert.equal(input.getAttribute('autocomplete'), 'nickname');
  assert.equal(input.getAttribute('name'), 'player-nickname');
  assert.equal(input.getAttribute('autocapitalize'), 'none');
  assert.equal(input.getAttribute('placeholder'), 'Tu nombre');
  assert.equal(doc.activeElement, input, 'input autofocuses');
  const label = findAll(tree, (n) => n.tag === 'label' && n.getAttribute('for') === 'lobby-name-input')[0];
  assert.equal(textOf(label).trim(), 'Tu nombre');

  assert.equal(textOf(byClass(tree, 'player-ticket__edit-count')[0]).trim(), '4/16');
  const save = findAll(tree, (n) => n.tag === 'button' && n.getAttribute('aria-label') === 'Guardar nombre')[0];
  const cancel = findAll(tree, (n) => n.tag === 'button' && n.getAttribute('aria-label') === 'Cancelar cambio')[0];
  assert.ok(save, 'confirm button missing');
  assert.ok(cancel, 'cancel button missing');
  assert.ok(findAll(card, (n) => n === save)[0] && findAll(card, (n) => n === cancel)[0], 'buttons live inside the card');

  input.value = 'Alexis';
  input.dispatchEvent({ type: 'input' });
  assert.equal(textOf(byClass(tree, 'player-ticket__edit-count')[0]).trim(), '6/16', 'counter updates live');

  // CSS layout: Impostor editing card spans the 2 columns and compacts the rest to 3 columns.
  const mansion = read('src/games/impostor/mansion-clue.css');
  assert.match(mansion, /\[data-game="impostor"\][\s\S]*?\.ticket-rows--editing[\s\S]*?repeat\(3,\s*1fr\)/);
  assert.match(mansion, /\[data-game="impostor"\][\s\S]*?\.player-ticket--editing[\s\S]*?grid-column:\s*1\s*\/\s*-1/);
});

test('cancel and Escape close edit mode without any RPC or stored-data change', async () => {
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = PLAYERS;
  const tree = mountLobby();
  await settle();

  ownButton(tree).dispatchEvent({ type: 'click' });
  let input = editInput(tree);
  input.value = 'Otro';
  input.dispatchEvent({ type: 'input' });
  findAll(tree, (n) => n.tag === 'button' && n.getAttribute('aria-label') === 'Cancelar cambio')[0]
    .dispatchEvent({ type: 'click' });
  await settle();

  assert.equal(editingCard(tree), undefined, 'cancel leaves edit mode');
  assert.equal(editInput(tree), undefined);
  assert.equal(m.supabase.rpcCalls.length, 0, 'cancel sends no RPC');
  assert.equal(m.state.playerName, 'Alex', 'cancel restores previous state');
  assert.equal(globalThis.localStorage.getItem('impostor:name'), null);
  assert.equal(textOf(byClass(tree, 'player-ticket--mine')[0]).includes('Alex'), true);

  // Escape also cancels.
  ownButton(tree).dispatchEvent({ type: 'click' });
  input = editInput(tree);
  input.value = 'Otro';
  input.dispatchEvent({ type: 'input' });
  input.dispatchEvent({ type: 'keydown', key: 'Escape' });
  await settle();
  assert.equal(editingCard(tree), undefined, 'Escape leaves edit mode');
  assert.equal(m.supabase.rpcCalls.length, 0, 'Escape sends no RPC');
  assert.equal(m.state.playerName, 'Alex');
  assert.equal(globalThis.localStorage.getItem('impostor:name'), null);
});

test('confirm (button and Enter) calls rename_player with p_code/p_name/p_avatar, updates state, phone and card', async () => {
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = PLAYERS;
  const tree = mountLobby();
  await settle();

  ownButton(tree).dispatchEvent({ type: 'click' });
  const input = editInput(tree);
  input.value = '  Alexis  ';
  input.dispatchEvent({ type: 'input' });
  findAll(tree, (n) => n.tag === 'button' && n.getAttribute('aria-label') === 'Guardar nombre')[0]
    .dispatchEvent({ type: 'click' });
  await settle();

  assert.deepEqual(m.supabase.rpcCalls, [
    { name: 'rename_player', args: { p_code: 'CODE', p_name: 'Alexis', p_avatar: 'star' } },
  ]);
  assert.equal(editingCard(tree), undefined, 'success closes edit mode');
  assert.equal(editInput(tree), undefined);
  assert.equal(m.state.playerName, 'Alexis');
  assert.equal(m.state.playerAvatar, 'star');
  assert.equal(globalThis.localStorage.getItem('impostor:name'), 'Alexis', 'name saved on the phone');
  assert.equal(globalThis.localStorage.getItem('impostor:avatar'), 'star', 'avatar saved on the phone');
  const ownCard = byClass(tree, 'player-ticket--mine')[0];
  assert.match(textOf(ownCard), /Alexis/, 'own card paints the new name optimistically');

  // Enter confirms too.
  ownButton(tree).dispatchEvent({ type: 'click' });
  const second = editInput(tree);
  second.value = 'Alexito';
  second.dispatchEvent({ type: 'input' });
  second.dispatchEvent({ type: 'keydown', key: 'Enter' });
  await settle();
  assert.equal(m.supabase.rpcCalls.length, 2);
  assert.deepEqual(m.supabase.rpcCalls[1], {
    name: 'rename_player',
    args: { p_code: 'CODE', p_name: 'Alexito', p_avatar: 'star' },
  });
  assert.equal(m.state.playerName, 'Alexito');
  assert.equal(globalThis.localStorage.getItem('impostor:name'), 'Alexito');
  assert.match(textOf(byClass(tree, 'player-ticket--mine')[0]), /Alexito/);
});

test('a duplicate name keeps edit mode open with the calm gold message and leaves data unchanged', async () => {
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = PLAYERS;
  m.supabase.rpcResult = {
    data: null,
    error: { message: 'Ese nombre ya está en la sala. Elige otro.', code: 'P0001' },
  };
  const tree = mountLobby();
  await settle();

  ownButton(tree).dispatchEvent({ type: 'click' });
  const input = editInput(tree);
  input.value = 'Chuy';
  input.dispatchEvent({ type: 'input' });
  findAll(tree, (n) => n.tag === 'button' && n.getAttribute('aria-label') === 'Guardar nombre')[0]
    .dispatchEvent({ type: 'click' });
  await settle();

  assert.equal(m.supabase.rpcCalls.length, 1);
  assert.equal(m.supabase.rpcCalls[0].args.p_name, 'Chuy');
  const card = editingCard(tree);
  assert.ok(card, 'duplicate error stays in edit mode');
  assert.equal(card.getAttribute('data-state'), 'error', 'card switches to the gold error state');
  const status = editStatus(tree);
  assert.ok(status, 'inline message missing under the field');
  assert.equal(status.getAttribute('role'), 'status');
  assert.equal(textOf(status).trim(), 'Ya hay un Chuy en la sala. Prueba con otro.');
  assert.equal(editInput(tree).getAttribute('aria-invalid'), 'true');
  assert.equal(m.state.playerName, 'Alex', 'rejected rename leaves state unchanged');
  assert.equal(m.state.playerAvatar, 'star');
  assert.equal(globalThis.localStorage.getItem('impostor:name'), null, 'rejected rename stores nothing');
  assert.equal(editInput(tree).value, 'Chuy', 'the rejected draft stays in the field');
  // Cancelling the rejected draft restores the old name without any RPC.
  findAll(tree, (n) => n.tag === 'button' && n.getAttribute('aria-label') === 'Cancelar cambio')[0]
    .dispatchEvent({ type: 'click' });
  assert.equal(m.supabase.rpcCalls.length, 1, 'cancel after an error sends no RPC');
  assert.match(textOf(byClass(tree, 'player-ticket--mine')[0]), /Alex/, 'old name remains on the card');
});

test('unknown server errors fall back to generic Spanish copy; known server messages stay Spanish', async () => {
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = PLAYERS;
  m.supabase.rpcResult = {
    data: null,
    error: {
      message: 'Could not find the function public.rename_player(p_code, p_name, p_avatar) in the schema cache',
    },
  };
  const tree = mountLobby();
  await settle();

  ownButton(tree).dispatchEvent({ type: 'click' });
  const input = editInput(tree);
  input.value = 'Nuevo';
  input.dispatchEvent({ type: 'input' });
  findAll(tree, (n) => n.tag === 'button' && n.getAttribute('aria-label') === 'Guardar nombre')[0]
    .dispatchEvent({ type: 'click' });
  await settle();

  assert.equal(m.supabase.rpcCalls.length, 1);
  assert.ok(editingCard(tree), 'unknown failure keeps edit mode open');
  const status = editStatus(tree);
  assert.equal(textOf(status).trim(), 'No se pudo cambiar el nombre. Intenta de nuevo.');
  assert.doesNotMatch(textOf(status), /Could not find|rename_player|schema cache/i);
  assert.equal(m.state.playerName, 'Alex');
  assert.equal(globalThis.localStorage.getItem('impostor:name'), null);

  // A known Spanish server message from the migration is shown as-is.
  m.supabase.rpcResult = { data: null, error: { message: 'La partida ya empezó' } };
  findAll(tree, (n) => n.tag === 'button' && n.getAttribute('aria-label') === 'Guardar nombre')[0]
    .dispatchEvent({ type: 'click' });
  await settle();
  assert.equal(m.supabase.rpcCalls.length, 2);
  assert.equal(textOf(editStatus(tree)).trim(), 'La partida ya empezó');
  assert.equal(m.state.playerName, 'Alex');
  assert.equal(globalThis.localStorage.getItem('impostor:name'), null);
});

test('an empty name cannot be saved: no RPC, edit mode stays with a calm gold message', async () => {
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = PLAYERS;
  const tree = mountLobby();
  await settle();

  ownButton(tree).dispatchEvent({ type: 'click' });
  const input = editInput(tree);
  input.value = '   ';
  input.dispatchEvent({ type: 'input' });
  findAll(tree, (n) => n.tag === 'button' && n.getAttribute('aria-label') === 'Guardar nombre')[0]
    .dispatchEvent({ type: 'click' });
  await settle();

  assert.equal(m.supabase.rpcCalls.length, 0, 'empty name never calls the RPC');
  const card = editingCard(tree);
  assert.ok(card, 'empty name keeps edit mode');
  assert.equal(card.getAttribute('data-state'), 'error');
  const status = editStatus(tree);
  assert.ok(status);
  assert.match(textOf(status).trim(), /^Escribe tu nombre/);
  assert.equal(editInput(tree).getAttribute('aria-invalid'), 'true');
  assert.equal(m.state.playerName, 'Alex');
  assert.equal(globalThis.localStorage.getItem('impostor:name'), null);

  // Enter on an empty field is blocked the same way.
  const before = m.supabase.rpcCalls.length;
  editInput(tree).dispatchEvent({ type: 'keydown', key: 'Enter' });
  await settle();
  assert.equal(m.supabase.rpcCalls.length, before);
  assert.ok(editingCard(tree));
});

test('card-like rename values are blocked without RPC, state, storage or echoing them', async () => {
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = PLAYERS;
  const tree = mountLobby();
  await settle();

  ownButton(tree).dispatchEvent({ type: 'click' });
  for (const card of ['4111 1111 1111 1111', '4111-1111-1111-1111']) {
    const input = editInput(tree);
    input.value = card;
    input.dispatchEvent({ type: 'input' });
    findAll(tree, (n) => n.tag === 'button' && n.getAttribute('aria-label') === 'Guardar nombre')[0]
      .dispatchEvent({ type: 'click' });
    await settle();

    assert.equal(m.supabase.rpcCalls.length, 0, 'card-like name never reaches the RPC');
    assert.equal(editingCard(tree).getAttribute('data-state'), 'error');
    const status = editStatus(tree);
    assert.equal(textOf(status).trim(), CARD_WARNING);
    assert.doesNotMatch(textOf(status), /4111|1111/);
    assert.equal(editInput(tree).getAttribute('aria-invalid'), 'true');
    assert.equal(m.state.playerName, 'Alex');
    assert.equal(globalThis.localStorage.getItem('impostor:name'), null);
  }

  const input = editInput(tree);
  input.value = '4111 1111 1111 1111';
  input.dispatchEvent({ type: 'input' });
  input.dispatchEvent({ type: 'keydown', key: 'Enter' });
  await settle();
  assert.equal(m.supabase.rpcCalls.length, 0, 'Enter also blocks a card-like name');
  assert.equal(m.state.playerName, 'Alex');
});

test('card-like paste and beforeinput are prevented on the lobby rename input', async () => {
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = PLAYERS;
  const tree = mountLobby();
  await settle();

  ownButton(tree).dispatchEvent({ type: 'click' });
  const input = editInput(tree);
  const card = '4111 1111 1111 1111';
  let prevented = false;
  input.dispatchEvent({
    type: 'paste',
    clipboardData: { getData: () => card },
    preventDefault() { prevented = true; },
  });
  assert.equal(prevented, true);
  assert.equal(textOf(editStatus(tree)).trim(), CARD_WARNING);
  assert.doesNotMatch(textOf(editStatus(tree)), /4111|1111/);

  let beforePrevented = false;
  input.dispatchEvent({
    type: 'beforeinput',
    data: 'Ale123',
    preventDefault() { beforePrevented = true; },
  });
  assert.equal(beforePrevented, false, 'ordinary names are not intercepted');
});

test('a lobby rename to a name with permissive digits still saves', async () => {
  m.supabase.initialRoom = ROOM();
  m.supabase.initialPlayers = PLAYERS;
  const tree = mountLobby();
  await settle();

  ownButton(tree).dispatchEvent({ type: 'click' });
  const input = editInput(tree);
  input.value = 'Migthy-0';
  input.dispatchEvent({ type: 'input' });
  findAll(tree, (n) => n.tag === 'button' && n.getAttribute('aria-label') === 'Guardar nombre')[0]
    .dispatchEvent({ type: 'click' });
  await settle();

  assert.deepEqual(m.supabase.rpcCalls, [
    { name: 'rename_player', args: { p_code: 'CODE', p_name: 'Migthy-0', p_avatar: 'star' } },
  ]);
  assert.equal(m.state.playerName, 'Migthy-0');
  assert.equal(globalThis.localStorage.getItem('impostor:name'), 'Migthy-0');
});

test('lobby never writes players directly from the client after this change', async () => {
  const source = read('src/shared/screens/lobby.js');
  assert.doesNotMatch(
    source,
    /from\(['"]players['"]\)[\s\S]{0,160}\.update\(/,
    'no direct players update path; rename goes through rename_player RPC',
  );
  assert.match(source, /\.rpc\(['"]rename_player['"]/);
});
