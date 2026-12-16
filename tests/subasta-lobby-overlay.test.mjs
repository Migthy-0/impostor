import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * The lobby catalog overlay: it may only cover the lobby while a catalog
 * generation is genuinely in progress (fresh generating marker), and it must
 * disappear on success, failure or after the staleness cutoff so no joiner or
 * returning host is stuck behind it forever.
 */

import { catalogOverlayActive, CATALOG_GENERATING_MAX_MS } from '../src/games/subasta/config-rules.js';

const NOW = Date.parse('2026-01-01T12:00:00.000Z');
const iso = (offset = 0) => new Date(NOW + offset).toISOString();
const ROW = (config = {}, overrides = {}) => ({
  id: 'CODE',
  state: 'lobby',
  config: { game: 'subasta', ...config },
  started_at: '2026-01-01T10:00:00.000Z',
  host_id: 'host',
  ...overrides,
});

// ---- pure predicate --------------------------------------------------------

test('overlay is active only during a fresh, bounded, subasta catalog generation', () => {
  assert.equal(CATALOG_GENERATING_MAX_MS, 90_000);
  const generating = { auction_theme: 'Tacos mexicanos', catalog_generating_since: iso(0) };
  assert.equal(catalogOverlayActive(ROW(generating), NOW), true);
  assert.equal(catalogOverlayActive(ROW(generating), NOW + CATALOG_GENERATING_MAX_MS - 1), true);
  assert.equal(catalogOverlayActive(ROW(generating), NOW + CATALOG_GENERATING_MAX_MS), false);
  assert.equal(catalogOverlayActive(ROW(generating), NOW + CATALOG_GENERATING_MAX_MS + 5_000), false);
});

test('overlay is hidden when generation is not marked, failed, stale or already completed', () => {
  assert.equal(catalogOverlayActive(ROW({ auction_theme: 'Tacos mexicanos' }), NOW), false);
  assert.equal(
    catalogOverlayActive(ROW({ auction_theme: 'Tacos mexicanos', catalog_generating_since: 'basura' }), NOW),
    false,
  );
  assert.equal(
    catalogOverlayActive(
      ROW({ auction_theme: 'Tacos mexicanos', catalog_generating_since: iso(0), catalog: [{ name: 'Goku' }] }),
      NOW,
    ),
    false,
  );
  assert.equal(
    catalogOverlayActive(ROW({ catalog_generating_since: iso(0) }), NOW),
    false,
    'no auction_theme means nothing is being generated',
  );
  assert.equal(catalogOverlayActive(ROW({ ...{ auction_theme: 'Tacos', catalog_generating_since: iso(0) }, game: 'impostor' }), NOW), false);
  assert.equal(
    catalogOverlayActive(ROW({ auction_theme: 'Tacos mexicanos', catalog_generating_since: iso(0) }, { state: 'playing' }), NOW),
    false,
  );
  assert.equal(
    catalogOverlayActive(ROW({ auction_theme: 'Tacos mexicanos', catalog_generating_since: iso(60_000) }), NOW),
    false,
    'a far-future timestamp must not lock the lobby',
  );
});

// ---- mounted lobby screen --------------------------------------------------

function flatten(kids) {
  return kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
}

function makeNode(tag, attrs = {}) {
  const cls = attrs.class ?? '';
  const node = {
    tag,
    className: cls,
    children: [],
    textContent: '',
    hidden: false,
    disabled: false,
    removed: false,
    _attrs: new Map(),
    classList: {
      _set: new Set(String(cls).split(/\s+/).filter(Boolean)),
      add(...tokens) { for (const t of tokens) this._set.add(t); },
      remove(...tokens) { for (const t of tokens) this._set.delete(t); },
      toggle(t, force) {
        const on = force === undefined ? !this._set.has(t) : Boolean(force);
        if (on) this._set.add(t); else this._set.delete(t);
        return on;
      },
      contains(t) { return this._set.has(t); },
    },
    replaceChildren(...kids) { this.children = flatten(kids); },
    append(...kids) { this.children.push(...flatten(kids)); },
    addEventListener() {},
    removeEventListener() {},
    setAttribute(k, v) { this._attrs.set(k, String(v)); if (k === 'class') this.className = v; },
    removeAttribute(k) { this._attrs.delete(k); },
    getAttribute(k) { return this._attrs.has(k) ? this._attrs.get(k) : null; },
    focus() {},
    remove() { this.removed = true; },
  };
  return node;
}

function el(tag, attrs = {}, ...children) {
  const node = makeNode(tag, attrs);
  node.children = flatten(children);
  return node;
}

function makeSupabase() {
  const client = {
    channels: [],
    pollRooms: () => null,
    initialRoom: null,
    initialPlayers: [],
    from(table) {
      const q = { table, select: null };
      const resolve = async () => {
        if (table === 'rooms') {
          if (String(q.select ?? '').includes('state, config')) return { data: client.pollRooms(), error: null };
          return { data: client.initialRoom, error: null };
        }
        if (table === 'players') return { data: client.initialPlayers, error: null };
        return { data: null, error: null };
      };
      const builder = {
        select(cols) { q.select = cols; return builder; },
        eq() { return builder; },
        order() { return builder; },
        maybeSingle() { return resolve(); },
        single() { return resolve(); },
        then(onFulfilled, onRejected) { return resolve().then(onFulfilled, onRejected); },
        update() { return { eq: () => Promise.resolve({ data: null, error: null }) }; },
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
  };
  return client;
}

const m = {
  screens: {},
  goCalls: [],
  overlayNodes: [],
  intervals: [],
  state: {
    playerId: 'p2',
    playerName: 'Alex',
    playerAvatar: null,
    roomCode: 'CODE',
    isHost: false,
    game: 'subasta',
    room: null,
    roomPlayers: [],
    channel: null,
  },
  supabase: makeSupabase(),
  registerScreen(name, render) { m.screens[name] = render; },
  go(name, params = {}) { m.goCalls.push({ name, params }); },
  el,
  musicButton: () => makeNode('button'),
  icons: new Proxy({}, { get() { return () => makeNode('svg'); } }),
  colorFor: () => '#ff5f7e',
  generatingOverlay: (text) => makeNode('div', { class: 'gen-overlay' }, text),
};
globalThis.__subastaLobbyOverlayMocks = m;

const SUPABASE_SRC = `
const g = () => globalThis.__subastaLobbyOverlayMocks;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name);
`;
const UI_SRC = `
const g = () => globalThis.__subastaLobbyOverlayMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function musicButton() { return g().musicButton(); }
`;
const STATE_SRC = `
const g = () => globalThis.__subastaLobbyOverlayMocks;
export const state = g().state;
export function saveSession() {}
export async function leaveRoom() {}
export function isRoomDeleted(payload) {
  return payload?.eventType === 'DELETE' || (!!payload?.old && !payload?.new);
}
export function startRoomHeartbeat() {}
export function startHostWatch() {}
`;
const ICONS_SRC = `
const g = () => globalThis.__subastaLobbyOverlayMocks;
export const icons = new Proxy({}, { get() { return () => g().el('svg'); } });
export const CATEGORY_ICONS = {};
`;
const AVATAR_SRC = `
export const colorFor = () => '#ff5f7e';
export const PLAYER_COLORS = [];
`;
const ROOM_TICKET_SRC = `
const g = () => globalThis.__subastaLobbyOverlayMocks;
export function gameIcon() { return g().el('svg'); }
`;
const OVERLAY_SRC = `
const g = () => globalThis.__subastaLobbyOverlayMocks;
export const generatingOverlay = (text) => g().generatingOverlay(text);
`;
const LIFECYCLE_SRC = `
const g = () => globalThis.__subastaLobbyOverlayMocks;
export function pageInterval(fn, ms) { g().intervals.push({ fn, ms }); return g().intervals.length; }
export function clearPageInterval() {}
export function pageTimeout() { return 0; }
export function clearPageTimeout() {}
export function onPageLeave() { return () => {}; }
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/state.js')) return STATE_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/avatar.js')) return AVATAR_SRC;
  if (url.endsWith('/src/shared/components/room-ticket.js')) return ROOM_TICKET_SRC;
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

const doc = {
  createElement(tag) { return makeNode(tag); },
  querySelector(sel) {
    if (sel !== '.gen-overlay') return null;
    return m.overlayNodes.find((n) => !n.removed) ?? null;
  },
  addEventListener() {},
  removeEventListener() {},
  body: {
    append(...kids) {
      for (const k of kids.flat(Infinity)) {
        if (k && k.classList?.contains('gen-overlay')) m.overlayNodes.push(k);
      }
    },
  },
};
Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
Object.defineProperty(globalThis, 'localStorage', {
  value: { _store: {}, getItem(k) { return this._store[k] ?? null; }, setItem() {}, removeItem() {} },
  configurable: true,
});

await import('../src/shared/screens/lobby.js');

const settle = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
};

function mountLobby() {
  m.state.roomCode = 'CODE';
  m.state.isHost = false;
  return m.screens['lobby']();
}

function roomsHandler() {
  const channel = m.supabase.channels[0];
  return channel.handlers.find((h) => h.filter?.table === 'rooms').cb;
}

beforeEach(() => {
  m.goCalls.length = 0;
  m.overlayNodes.length = 0;
  m.intervals.length = 0;
  m.supabase = makeSupabase();
  m.state.room = null;
  m.state.roomPlayers = [];
  m.state.channel = null;
});

test('a joiner arriving mid-generation sees the overlay, then escapes when generation succeeds or fails', async () => {
  m.supabase.initialRoom = ROW({
    auction_theme: 'Tacos mexicanos',
    catalog_generating_since: new Date().toISOString(),
  });
  mountLobby();
  await settle();
  assert.equal(m.overlayNodes.filter((n) => !n.removed).length, 1, 'fresh generation must show the overlay');

  // The edge function finishes and writes the catalog.
  roomsHandler()({
    eventType: 'UPDATE',
    new: ROW({
      auction_theme: 'Tacos mexicanos',
      catalog_generating_since: new Date().toISOString(),
      catalog: [{ name: 'Goku', note: 'x', tier: 'popular' }],
    }),
  });
  assert.equal(m.overlayNodes.filter((n) => !n.removed).length, 0, 'overlay must clear on success');

  // A second attempt starts and fails: the host clears the marker.
  roomsHandler()({
    eventType: 'UPDATE',
    new: ROW({ auction_theme: 'Tacos mexicanos', catalog_generating_since: new Date().toISOString() }),
  });
  assert.equal(m.overlayNodes.filter((n) => !n.removed).length, 1);
  roomsHandler()({
    eventType: 'UPDATE',
    new: ROW({ auction_theme: 'Tacos mexicanos' }),
  });
  assert.equal(m.overlayNodes.filter((n) => !n.removed).length, 0, 'failed generation must not leave joiners blocked');
});

test('a failed or abandoned generation with no marker never covers the lobby', async () => {
  m.supabase.initialRoom = ROW({ auction_theme: 'Tacos mexicanos' });
  mountLobby();
  await settle();
  assert.equal(m.overlayNodes.filter((n) => !n.removed).length, 0, 'unmarked theme without catalog must not show the overlay');
});

test('a stale generating marker expires and the poll removes the overlay', async () => {
  m.supabase.initialRoom = ROW({
    auction_theme: 'Tacos mexicanos',
    catalog_generating_since: new Date().toISOString(),
  });
  mountLobby();
  await settle();
  assert.equal(m.overlayNodes.filter((n) => !n.removed).length, 1);

  m.supabase.pollRooms = () =>
    ROW({
      auction_theme: 'Tacos mexicanos',
      catalog_generating_since: new Date(Date.now() - 120_000).toISOString(),
    });
  m.intervals[0].fn();
  await settle();
  assert.equal(m.overlayNodes.filter((n) => !n.removed).length, 0, 'stale marker must expire on the client');
});
