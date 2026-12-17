import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

/**
 * Mounts the real src/shared/screens/home.js (plus the real room-ticket
 * component) in Node with a minimal fake DOM and fake supabase.
 * The tests assert on the public screen tree and routing calls.
 */

// ---- minimal DOM -----------------------------------------------------------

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
const buttonWithText = (tree, label) =>
  findAll(tree, (n) => n.tag === 'button' && textOf(n).includes(label));
const ticketsOf = (tree) => findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'rooms-ticket'));
const filtersOf = (tree) => findAll(tree, (n) => n.tag === 'button' && n.getAttribute('data-filter'));

/** Visible text plus aria/placeholder/title copy the player can hear or read. */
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

// ---- mock state ------------------------------------------------------------

function makeEmitter() {
  return {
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
      const ev = {
        type: event.type,
        key: event.key,
        defaultPrevented: false,
        preventDefault() { ev.defaultPrevented = true; },
      };
      for (const fn of [...(this._listeners.get(ev.type) ?? [])]) fn(ev);
      return !ev.defaultPrevented;
    },
  };
}

const doc = {
  ...makeEmitter(),
  activeElement: null,
  visibilityState: 'visible',
  createElement(tag) { return makeNode(tag); },
  querySelector() { return null; },
  body: makeNode('body'),
};
const win = makeEmitter();

function makeSupabaseClient() {
  const store = { rooms: [], players: [], roomsError: null, playersError: null };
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
  intervals: [],
  cleared: [],
  timeouts: [],
  nextTimeoutId: 1,
  pageLeave: [],
  channels: [],
  state: { game: 'impostor', notice: null },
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
globalThis.__homeMocks = m;
m.supabase = makeSupabaseClient();

Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
Object.defineProperty(globalThis, 'window', { value: win, configurable: true });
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
const g = () => globalThis.__homeMocks;
export const supabase = { from: (...args) => g().supabase.from(...args) };
export const ensurePlayerIdentity = () => g().ensurePlayerIdentity();
export const freshChannel = (name) => g().makeChannel(name);
export const getPlayerId = () => null;
export const removeAllChannels = () => {};
`;
const UI_SRC = `
const g = () => globalThis.__homeMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function navigateTo(href) { g().navigateTo(href); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function topbar(...args) { return g().topbar(...args); }
export function musicButton(...args) { return g().musicButton(...args); }
`;
const ICONS_SRC = `
const g = () => globalThis.__homeMocks;
export const icons = new Proxy({}, { get(_t, prop) {
  if (prop === 'avatar') return (id) => g().makeIcon('avatar:' + id);
  return () => g().makeIcon(prop);
} });
export const CATEGORY_ICONS = {};
`;
const STATE_SRC = `
const g = () => globalThis.__homeMocks;
export const state = g().state;
`;
const LIFECYCLE_SRC = `
const g = () => globalThis.__homeMocks;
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
  return null;
}
registerHooks({
  load(url, context, nextLoad) {
    const source = pickMock(url);
    if (source != null) return { format: 'module', shortCircuit: true, source };
    return nextLoad(url, context);
  },
});

await import('../src/shared/screens/home.js');

// ---- helpers ---------------------------------------------------------------

const NOW = Date.now();
const ago = (min) => new Date(NOW - min * 60 * 1000).toISOString();

async function settle() {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
}

function mountHome() {
  const tree = m.screens['home']({});
  return tree;
}

function room(id, overrides = {}) {
  return {
    id,
    state: 'lobby',
    config: { game: 'impostor' },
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

beforeEach(() => {
  globalThis.localStorage._store = {};
  m.goCalls.length = 0;
  m.navigateCalls.length = 0;
  m.identityCalls = 0;
  m.identityError = null;
  m.intervals.length = 0;
  m.cleared.length = 0;
  m.timeouts.length = 0;
  m.nextTimeoutId = 1;
  m.pageLeave.length = 0;
  m.channels.length = 0;
  m.state.game = 'impostor';
  m.state.notice = null;
  m.supabase = makeSupabaseClient();
  doc.activeElement = null;
  doc._listeners.clear();
  doc.visibilityState = 'visible';
  win._listeners.clear();
});

afterEach(() => {
  doc._listeners.clear();
  doc.activeElement = null;
});

// ---- tests -----------------------------------------------------------------

test('home renders the loading skeleton, then exactly ONE primary Crear sala button and no Unirme button', async () => {
  const tree = mountHome();
  assert.match(textOf(tree), /Buscando salas abiertas…/, 'loading state not shown while auth/query runs');
  assert.equal(m.identityCalls, 1, 'home must ensure the anonymous identity on mount');

  await settle();
  assert.doesNotMatch(textOf(tree), /Buscando salas abiertas…/, 'loading state did not clear');
  assert.match(textOf(tree), /Nadie ha abierto sala todavía/, 'empty state missing when there are no rooms');
  assert.match(textOf(tree), /Crea la primera\./, 'empty state must invite creating the first room');
  assertNoBannedCopy(tree, 'home empty');

  const primaries = findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'primary'));
  assert.equal(primaries.length, 1, `expected exactly one primary button, got ${primaries.length}`);
  assert.equal(textOf(primaries[0]).trim(), 'Crear sala', 'Crear sala must not carry a helper line');
  assert.equal(findAll(primaries[0], (n) => n.tag === 'small').length, 0, 'Crear sala helper must be gone');
  assert.equal(buttonWithText(tree, 'Unirme').length, 0, 'the old Unirme button must be gone');

  const sub = findAll(tree, (n) => hasClass(n, 'rooms-head__sub'))[0];
  assert.equal(textOf(sub).trim(), 'Toca una sala para entrar.');
  const listTitle = findAll(tree, (n) => hasClass(n, 'rooms-list__title'))[0];
  assert.equal(textOf(listTitle).trim(), 'Toca para entrar', 'cartelera label is just Toca para entrar');
  assert.equal(findAll(tree, (n) => hasClass(n, 'rooms-live')).length, 0, 'live count badge is gone');
  assert.doesNotMatch(wireText(tree), /EN VIVO|en vivo|Cartelera/i, 'no live badge or Cartelera label remains');
  assert.equal(m.intervals.length, 1, 'home must start one lifecycle poll interval');
  assert.equal(m.intervals[0].ms, 30000, 'fallback poll is slower now that realtime is the fast path');

  primaries[0].dispatchEvent({ type: 'click' });
  assert.deepEqual(m.goCalls, [{ name: 'name', params: { mode: 'host' } }]);
  assert.equal(m.cleared.length, 1, 'leaving home with Crear sala must clear the poll interval');
});

test('game home topbar sends the player back to the hub with an honest «Juegos» label and back icon', async () => {
  m.state.game = 'impostor';
  const tree = mountHome();
  await settle();
  const bar = findAll(tree, (n) => n.classList?.contains('topbar'))[0];
  assert.ok(bar, 'game home topbar missing');
  const back = findAll(bar, (n) => n.tag === 'button' && n.classList?.contains('back'))[0];
  assert.ok(back, 'game home back button missing');
  assert.equal(textOf(back).trim(), 'Juegos');
  const aria = back.getAttribute('aria-label');
  assert.ok(aria === null || aria === 'Juegos', 'accessible name must match visible text');
  const icon = findAll(back, (n) => n.tag === 'svg')[0];
  assert.equal(icon?.getAttribute('data-icon'), 'arrowLeft', 'hub exit uses a back arrow, not log-out');
  back.dispatchEvent({ type: 'click' });
  assert.deepEqual(m.navigateCalls, ['/']);
  assert.equal(m.goCalls.length, 0, 'leaving the game home returns to the hub');
});

test('game home lists only its own game rooms, keeps Crear sala, drops cross-game chips and links to all salas', async () => {
  m.supabase.store.rooms = [
    room('IMP1', { config: { game: 'impostor' }, last_seen: ago(1) }),
    room('SUB1', { config: { game: 'subasta' }, last_seen: ago(2) }),
    room('BAST', { config: { game: 'basta' }, last_seen: ago(3) }),
  ];
  m.supabase.store.players = [
    ...players('IMP1', ['Mari']),
    ...players('SUB1', ['Chuy']),
    ...players('BAST', ['Pau']),
  ];

  for (const [game, label, ownRoom] of [
    ['impostor', 'Impostor', 'IMP1'],
    ['subasta', 'Subasta', 'SUB1'],
    ['basta', 'Basta', 'BAST'],
  ]) {
    m.state.game = game;
    const tree = mountHome();
    await settle();

    assert.deepEqual(
      ticketsOf(tree).map((t) => t.getAttribute('data-room')),
      [ownRoom],
      `${game} home must list only its own rooms`,
    );
    assert.ok(ticketsOf(tree).every((t) => t.getAttribute('data-game') === game));
    assert.equal(tree.getAttribute('data-game'), game, 'game home exposes only its own game hook');
    assert.doesNotMatch(textOf(tree), /Salas de/, `${game} home must not show a «Salas de …» poster heading`);
    assert.equal(
      findAll(tree, (n) => n.tag === 'h1' && hasClass(n, 'rooms-heading')).length,
      0,
      `${game} home must not render an empty heading placeholder`,
    );
    assert.match(textOf(tree), /Noche de juegos/, `${game} home keeps the «Noche de juegos» kicker`);
    const headSub = findAll(tree, (n) => hasClass(n, 'rooms-head__sub'))[0];
    assert.equal(textOf(headSub).trim(), 'Toca una sala para entrar.', `${game} home keeps the subtitle`);
    const topbarTitle = findAll(tree, (n) => hasClass(n, 'topbar-title'))[0];
    assert.equal(textOf(topbarTitle).trim(), label, `${game} home keeps the topbar game name`);
    assert.doesNotMatch(textOf(tree), /Mesa global/, 'old global title is gone from the game home');
    assert.equal(filtersOf(tree).length, 0, 'game home has no cross-game filter chips');
    assert.equal(
      findAll(tree, (n) => /Todas|Impostor|Subasta|Basta/.test(textOf(n)) && n.getAttribute('data-filter')).length,
      0,
    );
    const primaries = findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'primary'));
    assert.equal(primaries.length, 1);
    assert.match(textOf(primaries[0]), /Crear sala/);

    const allLink = findAll(tree, (n) => n.tag === 'a' && /Ver todas las salas/.test(textOf(n)));
    assert.equal(allLink.length, 1, 'game home links to the global salas page');
    assert.equal(allLink[0].getAttribute('href'), '/salas/');
  }
});

test('locked tickets are aria-disabled with a visible reason; open ticket is actionable', async () => {
  m.supabase.store.rooms = [
    room('OPEN'),
    room('PLAY', { state: 'playing' }),
    room('FULL'),
  ];
  m.supabase.store.players = [
    // Deliberately out of joined_at order: host must still be the earliest.
    { room_code: 'OPEN', id: 'OPEN-z', name: 'Zoe', avatar: null, joined_at: ago(1) },
    { room_code: 'OPEN', id: 'OPEN-m', name: 'Mari', avatar: null, joined_at: ago(10) },
    ...players('PLAY', ['Ale', 'Ana']),
    ...players('FULL', Array.from({ length: 10 }, (_, i) => `J${i}`)),
  ];

  const tree = mountHome();
  await settle();

  const tickets = findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'rooms-ticket'));
  assert.equal(tickets.length, 3, 'expected one ticket per live room');
  const byRoom = new Map(tickets.map((t) => [t.getAttribute('data-room'), t]));

  const open = byRoom.get('OPEN');
  assert.equal(open.getAttribute('aria-disabled'), null, 'open ticket must not be aria-disabled');
  assert.equal(findAll(open, (n) => hasClass(n, 'rooms-host'))[0].textContent, 'Mari');

  const playing = byRoom.get('PLAY');
  assert.equal(playing.getAttribute('aria-disabled'), 'true');
  assert.match(textOf(playing), /Jugando/);
  assert.match(textOf(playing), /En partida/);

  const full = byRoom.get('FULL');
  assert.equal(full.getAttribute('aria-disabled'), 'true');
  assert.match(textOf(full), /Llena/);
  assert.match(textOf(full), /10\s*\/\s*10/);
  assertNoBannedCopy(tree, 'home tickets');

  // Clicking a locked ticket never navigates or opens anything.
  playing.dispatchEvent({ type: 'click' });
  full.dispatchEvent({ type: 'click' });
  assert.equal(findAll(tree, (n) => n.getAttribute('role') === 'dialog').length, 0);
  assert.equal(m.goCalls.length, 0, 'a locked ticket must not start a join');
  assert.equal(m.navigateCalls.length, 0, 'a locked ticket must not navigate');
});

test('home shows an error state with Reintentar and recovers on retry', async () => {
  m.supabase.store.roomsError = new Error('offline');
  const tree = mountHome();
  await settle();

  assert.match(textOf(tree), /No se pudieron cargar las salas/);
  assertNoBannedCopy(tree, 'home error');
  const retry = buttonWithText(tree, 'Reintentar');
  assert.equal(retry.length, 1, 'error state must offer a single Reintentar button');

  m.supabase.store.roomsError = null;
  m.supabase.store.rooms = [];
  retry[0].dispatchEvent({ type: 'click' });
  await settle();

  assert.match(textOf(tree), /Nadie ha abierto sala todavía/);
  assertNoBannedCopy(tree, 'home after retry');
  assert.equal(m.intervals.length, 1, 'retry must not leak a second poll interval');
});

test('a saved name joins in ONE tap with no sheet and no name screen, and double taps join once', async () => {
  globalThis.localStorage.setItem('impostor:name', 'Mari');
  m.supabase.store.rooms = [room('MARI')];
  m.supabase.store.players = players('MARI', ['Ana']);

  const tree = mountHome();
  await settle();

  const ticket = findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'rooms-ticket'))[0];
  ticket.dispatchEvent({ type: 'click' });
  ticket.dispatchEvent({ type: 'click' });

  assert.equal(findAll(tree, (n) => n.getAttribute('role') === 'dialog').length, 0, 'the confirmation sheet must be gone');
  assert.deepEqual(m.goCalls, [{ name: 'join', params: { roomCode: 'MARI' } }]);
  assert.equal(m.cleared.length, 1, 'leaving the cartelera clears the poll interval');
});

test('a saved name and avatar also join in one tap', async () => {
  globalThis.localStorage.setItem('impostor:name', 'Mari');
  globalThis.localStorage.setItem('impostor:avatar', 'cat');
  m.supabase.store.rooms = [room('MARI')];
  m.supabase.store.players = players('MARI', ['Ana']);

  const tree = mountHome();
  await settle();
  findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'rooms-ticket'))[0].dispatchEvent({ type: 'click' });

  assert.deepEqual(m.goCalls, [{ name: 'join', params: { roomCode: 'MARI' } }]);
});

test('without a saved name a ticket goes straight to the ONE name screen with the room preselected', async () => {
  m.supabase.store.rooms = [room('MARI')];
  m.supabase.store.players = players('MARI', ['Ana']);

  const tree = mountHome();
  await settle();

  const ticket = findAll(tree, (n) => n.tag === 'button' && hasClass(n, 'rooms-ticket'))[0];
  ticket.dispatchEvent({ type: 'click' });

  assert.equal(findAll(tree, (n) => n.getAttribute('role') === 'dialog').length, 0, 'no confirmation sheet first');
  assert.deepEqual(m.goCalls, [{ name: 'name', params: { mode: 'join', roomCode: 'MARI' } }]);
  assert.equal(m.cleared.length, 1);
});

test('room ticket mini avatars show the chosen icon and a blank colored circle without initials when no icon is picked', async () => {
  m.supabase.store.rooms = [room('AV')];
  m.supabase.store.players = [
    { room_code: 'AV', id: 'p-icon', name: 'Mari', avatar: 'cat', joined_at: ago(10) },
    { room_code: 'AV', id: 'p-dot', name: 'Chuy', avatar: null, joined_at: ago(9) },
  ];

  const tree = mountHome();
  await settle();
  const avatars = findAll(
    ticketsOf(tree)[0],
    (n) => hasClass(n, 'rooms-av') && !hasClass(n, 'rooms-av--more'),
  );
  assert.equal(avatars.length, 2, 'one mini avatar per shown player');
  assert.equal(
    findAll(avatars[0], (n) => n.tag === 'svg')[0]?.getAttribute('data-icon'),
    'avatar:cat',
    'the player icon renders instead of initials',
  );
  assert.equal(textOf(avatars[0]).trim(), '', 'icon avatar has no initials');
  assert.equal(findAll(avatars[1], (n) => n.tag === 'svg').length, 0, 'no-icon player shows no icon');
  assert.equal(textOf(avatars[1]).trim(), '', 'no-icon player shows no letter initials');
  assert.match(avatars[1].getAttribute('style') ?? '', /--av:#/, 'no-icon player keeps the colored circle');
});

test('home shows the saved identity chip only when a name is saved, with avatar, «Jugando como» and Cambiar', async () => {
  let tree = mountHome();
  await settle();
  assert.equal(findAll(tree, (n) => hasClass(n, 'rooms-identity')).length, 0, 'no chip without a saved name');
  assert.equal(buttonWithText(tree, 'Cambiar').length, 0, 'no Cambiar without a saved name');

  globalThis.localStorage.setItem('impostor:name', 'Mari');
  globalThis.localStorage.setItem('impostor:avatar', 'cat');
  tree = mountHome();
  await settle();

  const chip = findAll(tree, (n) => hasClass(n, 'rooms-identity'))[0];
  assert.ok(chip, 'identity chip missing with a saved name');
  assert.match(textOf(chip), /Jugando como\s+Mari/);
  const avatar = findAll(chip, (n) => hasClass(n, 'player-avatar'))[0];
  assert.ok(avatar, 'saved avatar icon missing from the chip');
  assert.ok(findAll(avatar, (n) => n.tag === 'svg').length > 0, 'avatar icon must render an svg');
  const change = buttonWithText(chip, 'Cambiar')[0];
  assert.ok(change, 'Cambiar button missing from the chip');
  assert.ok(hasClass(change, 'rooms-identity__change'), 'Cambiar needs its compact pill class');
  assertNoBannedCopy(tree, 'home identity chip');
});

test('Cambiar opens the prefilled name screen in edit mode without joining or creating a room', async () => {
  globalThis.localStorage.setItem('impostor:name', 'Mari');
  m.supabase.store.rooms = [room('MARI')];
  m.supabase.store.players = players('MARI', ['Ana']);

  const tree = mountHome();
  await settle();
  const change = buttonWithText(tree, 'Cambiar')[0];
  change.dispatchEvent({ type: 'click' });

  assert.deepEqual(m.goCalls, [{ name: 'name', params: { mode: 'edit' } }], 'Cambiar opens the name screen in edit mode');
  assert.equal(m.cleared.length, 1, 'leaving home to edit clears the poll interval');
  assert.equal(m.identityCalls, 1, 'opening edit must not touch Supabase again');
});

// ---- realtime room list ----------------------------------------------------

const roomsFetches = () => m.supabase.calls.filter((c) => c.table === 'rooms').length;
const activeTimeouts = () => m.timeouts.filter((t) => !t.cleared);

test('home subscribes to rooms and players realtime, debounces refetch ~300ms and cleans up on leave', async () => {
  m.supabase.store.rooms = [room('A')];
  m.supabase.store.players = players('A', ['Mari']);
  const tree = mountHome();
  await settle();

  assert.equal(roomsFetches(), 1, 'initial fetch ran once');
  assert.equal(m.channels.length, 1, 'home creates one realtime channel');
  const ch = m.channels[0];
  assert.equal(ch.subscribed, true);
  const tables = ch.handlers.map((h) => h.filter?.table).sort();
  assert.deepEqual(tables, ['players', 'rooms'], 'subscribes to rooms and players changes');
  for (const h of ch.handlers) {
    assert.equal(h.type, 'postgres_changes');
    assert.equal(h.filter?.event, '*');
    assert.equal(h.filter?.schema, 'public');
  }

  // A room created elsewhere arrives via realtime: no immediate fetch; one debounced refetch.
  m.supabase.store.rooms.push(room('B'));
  m.supabase.store.players.push(...players('B', ['Chuy']));
  const before = roomsFetches();
  ch.handlers.find((h) => h.filter.table === 'rooms').cb({ eventType: 'INSERT' });
  assert.equal(roomsFetches(), before, 'realtime event must not refetch synchronously');
  const first = activeTimeouts();
  assert.equal(first.length, 1, 'a debounce timer is scheduled');
  assert.equal(first[0].ms, 300, 'debounce waits ~300 ms');

  // A second event inside the window resets the debounce instead of stacking timers.
  ch.handlers.find((h) => h.filter.table === 'players').cb({ eventType: 'INSERT' });
  const pending = activeTimeouts();
  assert.equal(pending.length, 1, 'only one debounce timer stays active');
  assert.notEqual(pending[0].id, first[0].id, 'the previous timer was cleared and replaced');

  pending[0].fn();
  await settle();
  assert.equal(roomsFetches(), before + 1, 'debounced event triggers one refetch');
  assert.deepEqual(
    ticketsOf(tree).map((t) => t.getAttribute('data-room')),
    ['A', 'B'],
    'the new room appears in the list',
  );

  // Leaving the screen unsubscribes the channel and removes the tab listeners.
  assert.equal(m.pageLeave.length, 1, 'home registers a page-leave cleanup');
  m.pageLeave.at(-1)();
  assert.equal(ch.unsubscribed, true, 'channel is dropped on unmount');
  assert.equal((doc._listeners.get('visibilitychange') ?? []).length, 0, 'visibility listener removed');
  assert.equal((win._listeners.get('focus') ?? []).length, 0, 'focus listener removed');
  assert.equal((win._listeners.get('online') ?? []).length, 0, 'online listener removed');
});

test('remounting home creates a fresh channel with no duplicate subscription', async () => {
  m.supabase.store.rooms = [room('A')];
  m.supabase.store.players = players('A', ['Mari']);
  mountHome();
  await settle();
  const first = m.channels[0];
  m.pageLeave.at(-1)();
  assert.equal(first.unsubscribed, true);

  mountHome();
  await settle();
  assert.equal(m.channels.length, 2, 'remount uses a fresh channel');
  assert.notEqual(m.channels[1], first);
  assert.equal(m.channels[1].subscribed, true);
  const active = m.channels.filter((c) => c.subscribed && !c.unsubscribed);
  assert.equal(active.length, 1, 'only the mounted screen has an active channel');
  assert.equal((doc._listeners.get('visibilitychange') ?? []).length, 1, 'no duplicate tab listeners');
  assert.equal((win._listeners.get('focus') ?? []).length, 1, 'no duplicate focus listeners');
});

test('home refreshes on tab visibility, focus and realtime reconnect', async () => {
  m.supabase.store.rooms = [room('A')];
  m.supabase.store.players = players('A', ['Mari']);
  mountHome();
  await settle();
  const ch = m.channels[0];
  assert.equal(roomsFetches(), 1);

  doc.visibilityState = 'hidden';
  doc.dispatchEvent({ type: 'visibilitychange' });
  await settle();
  assert.equal(roomsFetches(), 1, 'hidden tab does not refetch');

  doc.visibilityState = 'visible';
  doc.dispatchEvent({ type: 'visibilitychange' });
  await settle();
  assert.equal(roomsFetches(), 2, 'returning to the tab refreshes the list');

  win.dispatchEvent({ type: 'focus' });
  await settle();
  assert.equal(roomsFetches(), 3, 'window focus refreshes the list');

  ch.statusCb('CHANNEL_ERROR');
  ch.statusCb('SUBSCRIBED');
  await settle();
  assert.equal(roomsFetches(), 4, 'reconnect refreshes the list');

  win.dispatchEvent({ type: 'online' });
  await settle();
  assert.equal(roomsFetches(), 5, 'network online refreshes the list');
});

// ---- per-game home wallpaper (design/fondos-salas-basta-subasta) -----------

test('Basta and Subasta homes render their own ghost wallpaper hook; Impostor renders none', async () => {
  for (const [game, hook] of [
    ['basta', 'basta'],
    ['subasta', 'subasta'],
  ]) {
    m.state.game = game;
    const tree = mountHome();
    await settle();

    assert.equal(tree.getAttribute('data-game'), game, `${game} home exposes its game hook`);
    const walls = findAll(tree, (n) => hasClass(n, 'rooms-wallpaper'));
    assert.equal(walls.length, 1, `${game} home must mount exactly one wallpaper layer`);
    assert.equal(walls[0].getAttribute('aria-hidden'), 'true', 'wallpaper is decorative');
    const svg = findAll(walls[0], (n) => n.tag === 'svg');
    assert.equal(svg.length, 1, `${game} wallpaper must contain one self-contained SVG`);
    assert.equal(svg[0].getAttribute('data-wallpaper'), hook, 'wallpaper SVG marks its game hook');
    assert.equal(svg[0].getAttribute('aria-hidden'), 'true', 'wallpaper SVG is decorative');
  }

  m.state.game = 'impostor';
  const tree = mountHome();
  await settle();
  assert.equal(
    findAll(tree, (n) => hasClass(n, 'rooms-wallpaper')).length,
    0,
    'Impostor home must not mount the wallpaper',
  );
  assert.equal(tree.getAttribute('data-game'), 'impostor', 'Impostor keeps its own game hook');
  assert.doesNotMatch(textOf(tree), /Nombre|Flor o fruto|LOTE/, 'no ghost motifs leak onto Impostor');
});

test('wallpaper never replaces the create button + icon or reintroduces a title', async () => {
  m.state.game = 'basta';
  const tree = mountHome();
  await settle();

  const create = findAll(tree, (n) => n.tag === 'button' && textOf(n).includes('Crear sala'))[0];
  assert.ok(create, 'Crear sala must survive the wallpaper');
  const ic = findAll(create, (n) => hasClass(n, 'rooms-crear__ic'));
  assert.equal(ic.length, 1, 'create keeps its icon tile');
  assert.equal(ic[0].getAttribute('aria-hidden'), 'true', 'create icon tile is decorative');
  assert.ok(
    findAll(ic[0], (n) => n.tag === 'svg' && n.getAttribute('data-icon') === 'plus')[0],
    'create keeps the visible + icon',
  );
  assert.equal(findAll(tree, (n) => n.tag === 'h1').length, 0, 'no «Salas de …» title placeholder returns');
  assert.equal(findAll(tree, (n) => hasClass(n, 'rooms-heading')).length, 0);
  assert.doesNotMatch(textOf(tree), /Salas de/, 'no removed poster heading returns');
  assert.match(textOf(tree), /Noche de juegos/, 'kicker stays intact');
});

test('wallpaper motifs are ghost inline-SVG text and stay self-contained', () => {
  const src = readFileSync(new URL('../src/shared/screens/home.js', import.meta.url), 'utf8');
  assert.match(src, />Nombre<\/text>/, 'Basta notebook lists the Nombre category ghost');
  assert.match(src, />Flor o fruto<\/text>/, 'Basta notebook lists Flor o fruto');
  assert.match(src, />Animal<\/text>/, 'Basta notebook lists Animal');
  assert.match(src, />A<\/text>/, 'Basta ghost letter A');
  assert.match(src, />Ñ<\/text>/, 'Basta ghost letter Ñ');
  assert.match(src, />B<\/text>/, 'Basta ghost letter B');
  assert.match(src, /LOTE/, 'Subasta talonario carries ghost LOTE labels');
  assert.match(src, />\$<\/text>/, 'Subasta talonario carries $ seals');
  assert.doesNotMatch(src, /<image\b|<script\b|data:image/i, 'wallpaper is inline SVG with no external assets');
});
