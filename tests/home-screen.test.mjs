import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Mounts the real src/shared/screens/home.js (plus room-ticket)
 * against a fake DOM and fake Supabase. Covers the global Salas abiertas list:
 * mixed Impostor + Subasta rooms, filters, loading/empty/error, ordering and
 * real navigation into the no-code join flow.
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
    tabIndex: 0,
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
      clearParents(node);
      node.children = v === '' || v === null || v === undefined ? [] : [String(v)];
    },
  });
  node.setAttribute = (k, v) => {
    node._attrs.set(k, String(v));
    if (k === 'class') node.className = v;
  };
  node.getAttribute = (k) => (node._attrs.has(k) ? node._attrs.get(k) : null);
  node.hasAttribute = (k) => node._attrs.has(k);
  node.removeAttribute = (k) => node._attrs.delete(k);
  node.addEventListener = (type, fn) => {
    const arr = node._listeners.get(type) ?? [];
    arr.push(fn);
    node._listeners.set(type, arr);
  };
  node.removeEventListener = (type, fn) => {
    const arr = node._listeners.get(type) ?? [];
    node._listeners.set(type, arr.filter((f) => f !== fn));
  };
  node.dispatchEvent = (event) => {
    const ev = {
      type: event.type ?? 'click',
      key: event.key,
      bubbles: event.bubbles !== false,
      defaultPrevented: false,
      _stopped: false,
      target: node,
      currentTarget: node,
      preventDefault() { ev.defaultPrevented = true; },
      stopPropagation() { ev._stopped = true; },
      ...event,
    };
    let cur = node;
    while (cur && !ev._stopped) {
      ev.currentTarget = cur;
      for (const fn of cur._listeners.get(ev.type) ?? []) fn(ev);
      if (!ev.bubbles) break;
      cur = cur.parentNode;
    }
    return !ev.defaultPrevented;
  };
  node.append = (...kids) => {
    for (const k of kids.flat(Infinity)) {
      if (k === null || k === undefined || k === false) continue;
      if (typeof k === 'object') {
        k.parentNode = node;
        node.children.push(k);
      } else {
        node.children.push(String(k));
      }
    }
  };
  node.replaceChildren = (...kids) => {
    clearParents(node);
    node.children = [];
    node.append(...kids);
  };
  node.remove = () => {
    if (!node.parentNode) return;
    const siblings = node.parentNode.children;
    const idx = siblings.indexOf(node);
    if (idx >= 0) siblings.splice(idx, 1);
    node.parentNode = null;
  };
  node.focus = () => { globalThis.document.activeElement = node; };
  node.blur = () => { if (globalThis.document.activeElement === node) globalThis.document.activeElement = null; };
  if (attrs.class) node.className = attrs.class;
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') continue;
    node.setAttribute(k, v);
  }
  return node;
}

function clearParents(node) {
  for (const c of node.children ?? []) {
    if (c && typeof c === 'object') c.parentNode = null;
  }
}

function makeEl(tag, attrs = {}, ...children) {
  const node = makeNode(tag, {});
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) {
      if (typeof v === 'function') {
        const type = k.slice(2);
        node.addEventListener(type, v);
        node[k] = v;
      }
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
  for (const child of node.children ?? []) findAll(child, match, out);
  return out;
}

const hasClass = (node, name) => Boolean(node.classList?.contains(name));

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

const doc = {
  activeElement: null,
  _listeners: new Map(),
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
    const ev = { type: event.type, key: event.key, defaultPrevented: false, preventDefault() { ev.defaultPrevented = true; } };
    for (const fn of [...(this._listeners.get(ev.type) ?? [])]) fn(ev);
    return !ev.defaultPrevented;
  },
  createElement(tag) { return makeNode(tag); },
  querySelector() { return null; },
  body: makeNode('body'),
};

function makeSupabaseClient() {
  const store = {
    rooms: [],
    players: [],
    roomsError: null,
    playersError: null,
    roomsInsertError: null,
    playersInsertError: null,
    inserts: [],
  };
  const calls = [];
  const compare = (row, [op, col, val]) => {
    const cell = row[col];
    if (op === 'eq') return cell === val;
    if (op === 'gt') return new Date(cell).getTime() > new Date(val).getTime();
    if (op === 'in') return val.includes(cell);
    return true;
  };
  const from = (table) => {
    const q = { table, select: null, filters: [], orders: [], limit: null };
    const resolve = async () => {
      calls.push({ table, select: q.select, filters: q.filters, orders: q.orders, limit: q.limit });
      if (table === 'rooms') {
        if (store.roomsError) return { data: null, error: store.roomsError };
        let rows = store.rooms.filter((r) => q.filters.every((f) => compare(r, f)));
        if (q.limit != null) rows = rows.slice(0, q.limit);
        return { data: rows, error: null };
      }
      if (table === 'players') {
        if (store.playersError) return { data: null, error: store.playersError };
        let rows = store.players.filter((r) => q.filters.every((f) => compare(r, f)));
        for (const [col, opts] of [...q.orders].reverse()) {
          const dir = opts?.ascending === false ? -1 : 1;
          rows.sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * dir);
        }
        return { data: rows, error: null };
      }
      return { data: null, error: null };
    };
    const builder = {
      select(cols) { q.select = cols; return builder; },
      eq(col, val) { q.filters.push(['eq', col, val]); return builder; },
      gt(col, val) { q.filters.push(['gt', col, val]); return builder; },
      in(col, vals) { q.filters.push(['in', col, vals]); return builder; },
      order(col, opts) { q.orders.push([col, opts]); return builder; },
      limit(n) { q.limit = n; return builder; },
      insert: async (row) => {
        store.inserts.push({ table, row });
        if (table === 'rooms') {
          if (store.roomsInsertError) return { error: store.roomsInsertError };
          store.rooms.push(row);
          return { error: null };
        }
        if (table === 'players') {
          if (store.playersInsertError) return { error: store.playersInsertError };
          store.players.push(row);
          return { error: null };
        }
        return { error: null };
      },
      then(onFulfilled, onRejected) { return resolve().then(onFulfilled, onRejected); },
    };
    return builder;
  };
  return { store, calls, from };
}

const m = {
  screens: {},
  goCalls: [],
  navigateCalls: [],
  identityCalls: 0,
  saveSessionCalls: 0,
  intervals: [],
  cleared: [],
  timeouts: [],
  nextTimeoutId: 1,
  pageLeave: [],
  channels: [],
  state: {
    playerId: null,
    playerName: null,
    playerAvatar: null,
    roomCode: null,
    isHost: false,
    game: 'impostor',
    notice: null,
  },
  supabase: null,
  registerScreen(name, render) { m.screens[name] = render; },
  go(name, params = {}) { m.goCalls.push({ name, params }); },
  navigateTo(href) { m.navigateCalls.push(href); },
  el: makeEl,
  musicButton: () => makeNode('button', { class: 'music-btn', 'aria-label': 'Música' }),
  topbar: () => makeNode('nav', { class: 'topbar' }),
  makeIcon: (name) => makeNode('svg', { class: 'ic', 'data-icon': name }),
  makeChannel(name) {
    const ch = {
      name,
      handlers: [],
      subscribed: false,
      unsubscribed: false,
      statusCb: null,
      on(type, filter, cb) {
        ch.handlers.push({ type, filter, cb });
        return ch;
      },
      subscribe(cb) {
        ch.subscribed = true;
        ch.statusCb = cb ?? null;
        if (typeof cb === 'function') cb('SUBSCRIBED');
        return ch;
      },
      unsubscribe() {
        ch.unsubscribed = true;
        return ch;
      },
    };
    m.channels.push(ch);
    return ch;
  },
  ensurePlayerIdentity: async () => {
    m.identityCalls += 1;
    if (m.identityError) throw m.identityError;
    return 'player-1';
  },
};
globalThis.__homeScreenMocks = m;
m.supabase = makeSupabaseClient();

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
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });

const SUPABASE_SRC = `
const g = () => globalThis.__homeScreenMocks;
export const supabase = { from: (...args) => g().supabase.from(...args) };
export const ensurePlayerIdentity = () => g().ensurePlayerIdentity();
export const freshChannel = (name) => g().makeChannel(name);
export const getPlayerId = () => null;
export const removeAllChannels = () => {};
`;
const UI_SRC = `
const g = () => globalThis.__homeScreenMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function navigateTo(href) { g().navigateTo(href); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function topbar(...args) { return g().topbar(...args); }
export function musicButton(...args) { return g().musicButton(...args); }
`;
const ICONS_SRC = `
const g = () => globalThis.__homeScreenMocks;
export const icons = new Proxy({}, { get(_t, prop) {
  if (prop === 'avatar') return (id) => g().makeIcon('avatar:' + id);
  return () => g().makeIcon(prop);
} });
export const CATEGORY_ICONS = {};
`;
const STATE_SRC = `
const g = () => globalThis.__homeScreenMocks;
export const state = g().state;
export function saveSession() { g().saveSessionCalls += 1; }
`;
const VERSION_SRC = `export const isOutdated = async () => false; export const OUTDATED_MSG = 'old';`;
const LIFECYCLE_SRC = `
const g = () => globalThis.__homeScreenMocks;
export function pageInterval(fn, ms) { g().intervals.push({ fn, ms }); return g().intervals.length; }
export function clearPageInterval(id) { g().cleared.push(id); }
export function pageTimeout(fn, ms) {
  const id = g().nextTimeoutId++;
  g().timeouts.push({ id, fn, ms, cleared: false });
  return id;
}
export function clearPageTimeout(id) {
  const t = g().timeouts.find((item) => item.id === id);
  if (t) t.cleared = true;
}
export function onPageLeave(fn) { g().pageLeave.push(fn); return () => {}; }
`;
function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/state.js')) return STATE_SRC;
  if (url.endsWith('/src/shared/lifecycle.js')) return LIFECYCLE_SRC;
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

const homeModule = await import('../src/shared/screens/home.js');

const NOW = Date.now();
const ago = (min) => new Date(NOW - min * 60 * 1000).toISOString();

async function settle() {
  for (let i = 0; i < 14; i += 1) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
}

const mountSalas = () => homeModule.mountSalas(makeEl('div'));

function room(id, game = 'impostor', overrides = {}) {
  return {
    id,
    state: 'lobby',
    config: { game },
    last_seen: ago(1),
    created_at: ago(5),
    is_public: true,
    ...overrides,
  };
}

function players(roomCode, names) {
  return names.map((name, i) => ({
    room_code: roomCode,
    id: `${roomCode}-p${i}`,
    name,
    avatar: null,
    joined_at: ago(10 - i),
  }));
}

const ticketsOf = (tree) => findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'rooms-ticket'));
const filtersOf = (tree) => findAll(tree, (n) => n.tag === 'button' && n.getAttribute('data-filter'));

beforeEach(() => {
  globalThis.localStorage._store = {};
  m.goCalls.length = 0;
  m.navigateCalls.length = 0;
  m.identityCalls = 0;
  m.identityError = null;
  m.saveSessionCalls = 0;
  m.intervals.length = 0;
  m.cleared.length = 0;
  m.timeouts.length = 0;
  m.nextTimeoutId = 1;
  m.pageLeave.length = 0;
  m.channels.length = 0;
  m.state.playerId = null;
  m.state.playerName = null;
  m.state.playerAvatar = null;
  m.state.roomCode = null;
  m.state.isHost = false;
  m.state.game = 'impostor';
  m.state.notice = null;
  m.supabase = makeSupabaseClient();
  doc.activeElement = null;
  doc._listeners.clear();
});

afterEach(() => {
  doc._listeners.clear();
  doc.activeElement = null;
});

// ---- tests -----------------------------------------------------------------

test('global Salas abiertas list mixes Impostor and Subasta, labels each game and orders open-first fresh-first across games', async () => {
  m.supabase.store.rooms = [
    room('IMP_OPEN', 'impostor', { last_seen: ago(2) }),
    room('SUB_OPEN', 'subasta', { last_seen: ago(1) }),
    room('IMP_PLAY', 'impostor', { state: 'playing', last_seen: ago(1) }),
    room('SUB_PLAY', 'subasta', { state: 'playing', last_seen: ago(3) }),
  ];
  m.supabase.store.players = [
    ...players('IMP_OPEN', ['Mari', 'Ana']),
    ...players('SUB_OPEN', ['Chuy', 'Pau']),
    ...players('IMP_PLAY', ['Dany']),
    ...players('SUB_PLAY', ['Ale']),
  ];

  const tree = mountSalas();
  assert.match(textOf(tree), /Buscando salas abiertas…/, 'loading state must show while auth/query run');
  assert.equal(m.identityCalls, 1);
  assert.match(textOf(tree), /¿A qué\s+jugamos\?/, 'global salas page keeps its heading');
  assert.equal(
    findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'primary')).length,
    0,
    'global salas page has no Crear sala; creation lives in each game',
  );
  await settle();

  const tickets = ticketsOf(tree);
  assert.deepEqual(
    tickets.map((t) => t.getAttribute('data-room')),
    ['SUB_OPEN', 'IMP_OPEN', 'IMP_PLAY', 'SUB_PLAY'],
    'mixed list must stay open-first and freshest-first across both games',
  );
  assert.deepEqual(
    tickets.map((t) => t.getAttribute('data-game')),
    ['subasta', 'impostor', 'impostor', 'subasta'],
  );
  assert.ok(hasClass(tickets[0], 'ticket--subasta'));
  assert.ok(hasClass(tickets[1], 'ticket--impostor'));
  assert.match(wireText(tickets[0]), /Subasta/, 'Subasta room must identify its game');
  assert.match(wireText(tickets[1]), /Impostor/, 'Impostor room must identify its game');
  assert.match(tickets[0].getAttribute('aria-label'), /Subasta/);
  assert.match(tickets[1].getAttribute('aria-label'), /Impostor/);
  const listTitle = findAll(tree, (n) => hasClass(n, 'rooms-list__title'))[0];
  assert.equal(textOf(listTitle).trim(), 'Toca para entrar', 'global salas label is just Toca para entrar');
  assert.equal(findAll(tree, (n) => hasClass(n, 'rooms-live')).length, 0, 'global salas drops the live badge');
  assert.doesNotMatch(wireText(tree), /EN VIVO|en vivo|Cartelera/i);
  assertNoBannedCopy(tree, 'global mixed list');

  const roomsCall = m.supabase.calls.find((c) => c.table === 'rooms');
  assert.deepEqual(
    roomsCall.filters.find((f) => f[1] === 'is_public'),
    ['eq', 'is_public', true],
    'global read keeps the public-room filter',
  );
  assert.equal(
    roomsCall.filters.some((f) => f[1] === 'state'),
    false,
    'global list still reads lobby and playing public rooms',
  );

  const chips = filtersOf(tree);
  assert.deepEqual(chips.map((c) => c.getAttribute('data-filter')), ['all', 'impostor', 'subasta', 'basta']);
  assert.equal(chips[0].getAttribute('aria-pressed'), 'true');
  assert.match(textOf(chips[0]), /Todas\s*4/);
  assert.match(textOf(chips[1]), /Impostor\s*2/);
  assert.match(textOf(chips[2]), /Subasta\s*2/);
  assert.match(textOf(chips[3]), /Basta\s*0/);
});

test('Basta rooms appear in the global cartelera with their chip, ticket style and /basta/ handoff', async () => {
  m.supabase.store.rooms = [
    room('IMP1', 'impostor', { last_seen: ago(1) }),
    room('BAST', 'basta', { last_seen: ago(2) }),
  ];
  m.supabase.store.players = [
    ...players('IMP1', ['Mari']),
    ...players('BAST', ['Chuy']),
  ];

  const tree = mountSalas();
  await settle();

  const chips = filtersOf(tree);
  assert.deepEqual(chips.map((c) => c.getAttribute('data-filter')), ['all', 'impostor', 'subasta', 'basta']);
  assert.match(textOf(chips[3]), /Basta\s*1/);
  assert.ok(hasClass(chips[3], 'rooms-chip--basta'), 'Basta chip carries its cyan dot style hook');

  const ticket = ticketsOf(tree).find((t) => t.getAttribute('data-room') === 'BAST');
  assert.ok(ticket, 'Basta room ticket missing from global list');
  assert.ok(hasClass(ticket, 'ticket--basta'), 'Basta ticket keeps its existing color class');
  assert.equal(ticket.getAttribute('data-game'), 'basta');
  assert.match(wireText(ticket), /Basta/, 'Basta room identifies its game');
  assert.match(ticket.getAttribute('aria-label'), /Basta/);

  chips[3].dispatchEvent({ type: 'click' });
  assert.equal(chips[3].getAttribute('aria-pressed'), 'true');
  assert.deepEqual(ticketsOf(tree).map((t) => t.getAttribute('data-room')), ['BAST']);

  ticketsOf(tree)[0].dispatchEvent({ type: 'click' });
  assert.deepEqual(m.navigateCalls, ['/basta/?sala=BAST']);
  assert.equal(m.goCalls.length, 0, 'salas hands a Basta room to its own game page');
});

test('game home resolves #app[data-game="basta"] to Basta instead of falling back to Impostor', async () => {
  const app = makeNode('div', { 'data-game': 'basta' });
  const original = doc.querySelector;
  doc.querySelector = (sel) => (sel === '#app' ? app : original.call(doc, sel));
  try {
    m.state.game = 'impostor';
    const tree = m.screens['home']({});
    assert.equal(m.state.game, 'basta', 'page game is authoritative for the Basta home');
    assert.equal(tree.getAttribute('data-game'), 'basta');
    assert.doesNotMatch(textOf(tree), /Salas de/, 'Basta home must not show a «Salas de …» poster heading');
    assert.equal(findAll(tree, (n) => n.tag === 'h1').length, 0, 'Basta home must not render a heading placeholder');
    assert.match(textOf(tree), /Noche de juegos/, 'Basta home keeps the «Noche de juegos» kicker');
    await settle();
  } finally {
    doc.querySelector = original;
  }
});

test('filter chips switch between the global list and each per-game cartelera without refetching', async () => {
  m.supabase.store.rooms = [
    room('IMP1', 'impostor', { last_seen: ago(1) }),
    room('SUB1', 'subasta', { last_seen: ago(2) }),
  ];
  m.supabase.store.players = [
    ...players('IMP1', ['Mari']),
    ...players('SUB1', ['Chuy']),
  ];

  const tree = mountSalas();
  await settle();
  const roomCallsBefore = m.supabase.calls.filter((c) => c.table === 'rooms').length;
  const [all, imp, sub] = filtersOf(tree);

  imp.dispatchEvent({ type: 'click' });
  assert.equal(imp.getAttribute('aria-pressed'), 'true');
  assert.equal(all.getAttribute('aria-pressed'), 'false');
  assert.deepEqual(ticketsOf(tree).map((t) => t.getAttribute('data-room')), ['IMP1']);
  assert.match(wireText(ticketsOf(tree)[0]), /Impostor/);

  sub.dispatchEvent({ type: 'click' });
  assert.equal(sub.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(ticketsOf(tree).map((t) => t.getAttribute('data-room')), ['SUB1']);
  assert.match(wireText(ticketsOf(tree)[0]), /Subasta/);

  all.dispatchEvent({ type: 'click' });
  assert.equal(all.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(
    ticketsOf(tree).map((t) => t.getAttribute('data-room')),
    ['IMP1', 'SUB1'],
  );
  assert.equal(
    m.supabase.calls.filter((c) => c.table === 'rooms').length,
    roomCallsBefore,
    'filtering is local and must not refetch rooms',
  );
  assertNoBannedCopy(tree, 'filtered cartelera');
});

test('a filter with no matching rooms keeps the chips visible and explains the empty result', async () => {
  m.supabase.store.rooms = [room('IMP1', 'impostor')];
  m.supabase.store.players = players('IMP1', ['Mari']);

  const tree = mountSalas();
  await settle();
  const sub = filtersOf(tree).find((c) => c.getAttribute('data-filter') === 'subasta');
  sub.dispatchEvent({ type: 'click' });

  assert.equal(ticketsOf(tree).length, 0);
  assert.match(textOf(tree), /No hay salas de Subasta/);
  assert.equal(filtersOf(tree).length, 4, 'filters stay available to return to the full list');
  assert.match(textOf(filtersOf(tree)[0]), /Todas\s*1/);
  assertNoBannedCopy(tree, 'filtered empty');
});

test('empty, loading and error+retry states remain intact for the global list', async () => {
  const emptyTree = mountSalas();
  assert.match(textOf(emptyTree), /Buscando salas abiertas…/);
  await settle();
  assert.match(textOf(emptyTree), /Nadie ha abierto sala todavía/);
  assert.match(textOf(emptyTree), /Crea la primera\./);
  assert.equal(ticketsOf(emptyTree).length, 0);
  assertNoBannedCopy(emptyTree, 'global empty');

  m.supabase = makeSupabaseClient();
  m.supabase.store.roomsError = new Error('offline');
  const errorTree = mountSalas();
  await settle();
  assert.match(textOf(errorTree), /No se pudieron cargar las salas/);
  const retry = findAll(errorTree, (n) => n.tag === 'button' && textOf(n).includes('Reintentar'));
  assert.equal(retry.length, 1);
  assertNoBannedCopy(errorTree, 'global error');

  m.supabase.store.roomsError = null;
  m.supabase.store.rooms = [room('SUB1', 'subasta')];
  m.supabase.store.players = players('SUB1', ['Chuy']);
  const intervalsBeforeRetry = m.intervals.length;
  retry[0].dispatchEvent({ type: 'click' });
  assert.match(textOf(errorTree), /Buscando salas abiertas…/, 'retry shows loading again');
  await settle();
  assert.deepEqual(ticketsOf(errorTree).map((t) => t.getAttribute('data-room')), ['SUB1']);
  assert.match(wireText(ticketsOf(errorTree)[0]), /Subasta/);
  assert.equal(
    m.intervals.length,
    intervalsBeforeRetry,
    'retry must reuse the poll interval instead of leaking a second one',
  );
  assertNoBannedCopy(errorTree, 'global after retry');
});

test('an open Subasta ticket jumps straight to its game handoff in ONE tap; locked tickets stay disabled', async () => {
  m.supabase.store.rooms = [
    room('SUB1', 'subasta'),
    room('IMP_PLAY', 'impostor', { state: 'playing' }),
  ];
  m.supabase.store.players = [
    ...players('SUB1', ['Chuy', 'Pau', 'Mari']),
    ...players('IMP_PLAY', ['Dany']),
  ];

  const tree = mountSalas();
  await settle();
  const tickets = ticketsOf(tree);
  const subastaTicket = tickets.find((t) => t.getAttribute('data-room') === 'SUB1');
  const lockedTicket = tickets.find((t) => t.getAttribute('data-room') === 'IMP_PLAY');

  assert.equal(lockedTicket.getAttribute('aria-disabled'), 'true');
  lockedTicket.dispatchEvent({ type: 'click' });
  assert.equal(m.navigateCalls.length, 0, 'locked ticket must not navigate');
  assert.equal(findAll(tree, (n) => n.getAttribute('role') === 'dialog').length, 0, 'no sheet exists');

  subastaTicket.focus();
  subastaTicket.dispatchEvent({ type: 'click' });
  subastaTicket.dispatchEvent({ type: 'click' });
  assert.equal(findAll(tree, (n) => n.getAttribute('role') === 'dialog').length, 0, 'no confirmation sheet exists');
  assert.deepEqual(m.navigateCalls, ['/subasta/?sala=SUB1']);
  assert.equal(m.goCalls.length, 0, 'salas page hands the room to the game page');
  assert.equal(m.cleared.length, 1, 'leaving salas must clear the poll interval');
});

test('consumeJoinRoomCode reads ?sala, uppercases it and removes only that param from the URL', () => {
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const previousHistory = Object.getOwnPropertyDescriptor(globalThis, 'history');
  const calls = [];
  Object.defineProperty(globalThis, 'location', {
    value: { search: '?sala=abcd&demo=rooms', pathname: '/impostor/', hash: '#x' },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'history', {
    value: { state: null, replaceState(...args) { calls.push(args); } },
    configurable: true,
  });
  try {
    assert.equal(homeModule.consumeJoinRoomCode(), 'ABCD');
    assert.deepEqual(calls, [[null, '', '/impostor/?demo=rooms#x']]);
  } finally {
    if (previousLocation) Object.defineProperty(globalThis, 'location', previousLocation);
    else Reflect.deleteProperty(globalThis, 'location');
    if (previousHistory) Object.defineProperty(globalThis, 'history', previousHistory);
    else Reflect.deleteProperty(globalThis, 'history');
  }
});

test('/salas handoff follows the same rule: saved name goes straight to join, no name goes to the name screen', () => {
  assert.deepEqual(homeModule.joinDestination('abcd'), {
    name: 'name',
    params: { mode: 'join', roomCode: 'ABCD' },
  });
  globalThis.localStorage.setItem('impostor:name', 'Mari');
  assert.deepEqual(homeModule.joinDestination('abcd'), {
    name: 'join',
    params: { roomCode: 'ABCD' },
  });
});

test('salas page sends each open ticket to the join route of its own game in one tap', async () => {
  m.supabase.store.rooms = [
    room('IMP1', 'impostor', { last_seen: ago(1) }),
    room('SUB1', 'subasta', { last_seen: ago(2) }),
    room('BAST', 'basta', { last_seen: ago(3) }),
  ];
  m.supabase.store.players = [
    ...players('IMP1', ['Mari']),
    ...players('SUB1', ['Chuy']),
    ...players('BAST', ['Pau']),
  ];

  for (const [roomId, href] of [
    ['IMP1', '/impostor/?sala=IMP1'],
    ['SUB1', '/subasta/?sala=SUB1'],
    ['BAST', '/basta/?sala=BAST'],
  ]) {
    m.navigateCalls.length = 0;
    const tree = mountSalas();
    await settle();
    const ticket = ticketsOf(tree).find((t) => t.getAttribute('data-room') === roomId);
    ticket.dispatchEvent({ type: 'click' });
    assert.equal(findAll(tree, (n) => n.getAttribute('role') === 'dialog').length, 0, 'no sheet between tap and game');
    assert.equal(m.navigateCalls.at(-1), href, `room ${roomId} must join inside its own game`);
  }
});

test('Crear sala from a game home with a saved name creates the room directly for every game and lands in the lobby', async () => {
  globalThis.localStorage.setItem('impostor:name', 'Mari');
  globalThis.localStorage.setItem('impostor:avatar', 'skull');

  for (const game of ['impostor', 'subasta', 'basta']) {
    m.supabase = makeSupabaseClient();
    m.goCalls.length = 0;
    m.identityCalls = 0;
    m.saveSessionCalls = 0;
    m.state.playerId = null;
    m.state.playerName = null;
    m.state.playerAvatar = null;
    m.state.roomCode = null;
    m.state.isHost = false;
    m.state.game = game;

    const tree = m.screens['home']({});
    await settle();
    const createBtn = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Crear sala'))[0];
    assert.ok(createBtn, `Crear sala button missing for ${game}`);
    createBtn.dispatchEvent({ type: 'click' });
    await settle();

    assert.equal(
      m.goCalls.some((c) => c.name === 'name'),
      false,
      `${game}: saved name must skip the name screen`,
    );
    assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }], `${game}: must land in the lobby`);
    assert.equal(
      m.identityCalls,
      2,
      `${game}: one identity call for the home list and one for the direct create`,
    );

    const roomInsert = m.supabase.store.inserts.find((i) => i.table === 'rooms');
    const playerInsert = m.supabase.store.inserts.find((i) => i.table === 'players');
    assert.ok(roomInsert, `${game}: rooms insert missing`);
    assert.match(roomInsert.row.id, /^[A-Z]{4}$/);
    assert.equal(new Set(roomInsert.row.id).size, 4, 'room code letters must be distinct');
    assert.equal(roomInsert.row.host_id, 'player-1');
    assert.equal(roomInsert.row.state, 'lobby');
    assert.deepEqual(roomInsert.row.config, { game });
    assert.equal(roomInsert.row.is_public, true);
    assert.ok(playerInsert, `${game}: players insert missing`);
    assert.deepEqual(playerInsert.row, {
      room_code: roomInsert.row.id,
      id: 'player-1',
      name: 'Mari',
      avatar: 'skull',
    });
    assert.equal(m.state.playerId, 'player-1');
    assert.equal(m.state.playerName, 'Mari');
    assert.equal(m.state.playerAvatar, 'skull');
    assert.equal(m.state.roomCode, roomInsert.row.id);
    assert.equal(m.state.isHost, true);
    assert.equal(m.saveSessionCalls, 1);
  }
});

test('Crear sala without a saved name still opens the name screen and creates nothing', async () => {
  const tree = m.screens['home']({});
  await settle();
  const createBtn = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Crear sala'))[0];
  assert.ok(createBtn);
  createBtn.dispatchEvent({ type: 'click' });
  await settle();

  assert.deepEqual(m.goCalls, [{ name: 'name', params: { mode: 'host' } }]);
  assert.equal(m.supabase.store.inserts.length, 0);
  assert.equal(m.saveSessionCalls, 0);
});

test('a duplicate-name failure creating with the saved identity opens the name screen with the calm message', async () => {
  globalThis.localStorage.setItem('impostor:name', 'Mari');
  globalThis.localStorage.setItem('impostor:avatar', 'cat');
  const tree = m.screens['home']({});
  await settle();
  m.supabase.store.playersInsertError = {
    message: 'Ese nombre ya está en la sala. Elige otro.',
  };
  const createBtn = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Crear sala'))[0];
  createBtn.dispatchEvent({ type: 'click' });
  await settle();

  assert.equal(m.supabase.store.inserts.filter((i) => i.table === 'players').length, 1);
  assert.deepEqual(m.goCalls, [
    {
      name: 'name',
      params: { mode: 'host', message: 'Ese nombre ya está en la sala. Elige otro.' },
    },
  ]);
  assert.equal(m.saveSessionCalls, 0, 'a failed create must not write a room session');
});

test('a generic create failure with the saved identity keeps the calm create error and never leaves a blank screen', async () => {
  globalThis.localStorage.setItem('impostor:name', 'Mari');
  globalThis.localStorage.setItem('impostor:avatar', 'cat');
  const tree = m.screens['home']({});
  await settle();
  m.supabase.store.roomsInsertError = {
    code: 'XX000',
    message: 'La IA no está configurada en el servidor (falta GEMINI_API_KEY).',
  };
  const createBtn = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Crear sala'))[0];
  createBtn.dispatchEvent({ type: 'click' });
  await settle();

  assert.deepEqual(m.goCalls, [
    {
      name: 'name',
      params: { mode: 'host', message: 'No se pudo crear la sala. Intenta de nuevo.' },
    },
  ]);
  assert.equal(m.saveSessionCalls, 0);
});

test('salas shows the saved identity chip only with a saved name and Cambiar opens the edit route', async () => {
  m.supabase.store.rooms = [];
  let tree = mountSalas();
  await settle();
  assert.equal(findAll(tree, (n) => hasClass(n, 'rooms-identity')).length, 0, 'no chip without a saved name');
  assert.equal(findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Cambiar')).length, 0);

  globalThis.localStorage.setItem('impostor:name', 'Mari');
  globalThis.localStorage.setItem('impostor:avatar', 'skull');
  tree = mountSalas();
  await settle();
  const chip = findAll(tree, (n) => hasClass(n, 'rooms-identity'))[0];
  assert.ok(chip, 'salas identity chip missing with a saved name');
  assert.match(textOf(chip), /Jugando como\s+Mari/);
  assert.ok(findAll(chip, (n) => hasClass(n, 'player-avatar'))[0], 'saved avatar icon missing from the salas chip');
  const change = findAll(chip, (n) => n.tag === 'button' && textOf(n).includes('Cambiar'))[0];
  assert.ok(change, 'Cambiar button missing from the salas chip');
  assertNoBannedCopy(tree, 'salas identity chip');

  change.dispatchEvent({ type: 'click' });
  assert.deepEqual(m.navigateCalls, ['/impostor/?editar=salas'], 'salas hands editing to the shared name screen');
  assert.equal(m.goCalls.length, 0, 'salas edit must not try the in-page router');
});

test('consumeEditRequest reads ?editar=salas and removes only that param from the URL', () => {
  const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const previousHistory = Object.getOwnPropertyDescriptor(globalThis, 'history');
  const calls = [];
  Object.defineProperty(globalThis, 'location', {
    value: { search: '?editar=salas&demo=rooms', pathname: '/impostor/', hash: '#x' },
    configurable: true,
  });
  Object.defineProperty(globalThis, 'history', {
    value: { state: null, replaceState(...args) { calls.push(args); } },
    configurable: true,
  });
  try {
    assert.equal(homeModule.consumeEditRequest(), 'salas');
    assert.deepEqual(calls, [[null, '', '/impostor/?demo=rooms#x']]);
    Object.defineProperty(globalThis, 'location', {
      value: { search: '?demo=rooms', pathname: '/impostor/', hash: '' },
      configurable: true,
    });
    assert.equal(homeModule.consumeEditRequest(), null);
  } finally {
    if (previousLocation) Object.defineProperty(globalThis, 'location', previousLocation);
    else Reflect.deleteProperty(globalThis, 'location');
    if (previousHistory) Object.defineProperty(globalThis, 'history', previousHistory);
    else Reflect.deleteProperty(globalThis, 'history');
  }
});

test('the global /salas hub mounts no game wallpaper; per-game homes keep their own hook', async () => {
  const hub = mountSalas();
  await settle();
  assert.equal(hub.getAttribute('data-game'), null, 'hub has no data-game hook');
  assert.equal(
    findAll(hub, (n) => hasClass(n, 'rooms-wallpaper')).length,
    0,
    'the global cartelera keeps its shared background, no game wallpaper',
  );
  assert.doesNotMatch(textOf(hub), /Nombre|Flor o fruto|LOTE/, 'no ghost motifs leak onto the hub');
});
