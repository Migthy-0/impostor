import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { ALL } from '../src/games/basta/categories.js';

/**
 * Mounts the real Basta online screens (basta-config + basta-game) in Node
 * with a fake DOM, fake Supabase and mocked shared modules. Asserts the host
 * mode picker / dice roll contract (S2, S4) and the in-game letter reveal
 * (S3, no scoring or answer sheet yet).
 */

// ---- minimal fake DOM ------------------------------------------------------

function flatten(kids) {
  return kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
}

function makeNode(tag) {
  let classSet = new Set();
  const node = {
    tag,
    tagName: String(tag).toUpperCase(),
    nodeType: 1,
    children: [],
    parentNode: null,
    _attrs: new Map(),
    _listeners: new Map(),
    style: {},
    value: '',
    disabled: false,
    hidden: false,
    tabIndex: 0,
    id: '',
    dataset: {},
    get textContent() {
      return this.children.map((c) => (c && typeof c === 'object' ? c.textContent : String(c))).join('');
    },
    set textContent(v) {
      this.children = [String(v ?? '')];
    },
    get className() {
      return [...classSet].join(' ');
    },
    set className(v) {
      classSet = new Set(String(v ?? '').split(/\s+/).filter(Boolean));
    },
    classList: {
      add(...tokens) { for (const t of tokens) if (t) classSet.add(t); },
      remove(...tokens) { for (const t of tokens) classSet.delete(t); },
      toggle(token, force) {
        const on = force === undefined ? !classSet.has(token) : Boolean(force);
        if (on) classSet.add(token);
        else classSet.delete(token);
        return on;
      },
      contains(token) { return classSet.has(token); },
    },
    setAttribute(k, v) {
      const key = String(k);
      this._attrs.set(key, String(v));
      if (key === 'class') this.className = v;
      else if (key === 'id') this.id = String(v);
      else if (key === 'hidden') this.hidden = true;
      else if (key === 'disabled') this.disabled = true;
      else if (key === 'tabindex') this.tabIndex = Number(v);
      else if (key.startsWith('data-')) {
        const prop = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[prop] = String(v);
      }
    },
    getAttribute(k) {
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    },
    hasAttribute(k) { return this._attrs.has(k); },
    removeAttribute(k) {
      this._attrs.delete(k);
      if (k === 'hidden') this.hidden = false;
      if (k === 'disabled') this.disabled = false;
    },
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
      const ev = typeof event === 'string' ? { type: event } : event;
      ev.preventDefault ??= () => {};
      for (const fn of [...(this._listeners.get(ev.type) ?? [])]) fn(ev);
    },
    focus() {
      if (globalThis.document) globalThis.document.activeElement = this;
    },
    append(...kids) {
      for (const kid of flatten(kids)) {
        if (typeof kid === 'object') {
          kid.parentNode = this;
          this.children.push(kid);
        } else {
          this.children.push(String(kid));
        }
      }
    },
    prepend(...kids) {
      this.children.unshift(...flatten(kids));
    },
    insertBefore(newNode, ref) {
      const idx = ref == null ? -1 : this.children.indexOf(ref);
      if (idx === -1) this.children.push(newNode);
      else this.children.splice(idx, 0, newNode);
      newNode.parentNode = this;
      return newNode;
    },
    replaceChildren(...kids) {
      this.children = flatten(kids);
      for (const kid of this.children) {
        if (kid && typeof kid === 'object') kid.parentNode = this;
      }
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
      this.parentNode = null;
    },
    contains(other) {
      if (other === this) return true;
      return this.children.some((c) => c && typeof c === 'object' && c.contains?.(other));
    },
    querySelector() { return null; },
  };
  return node;
}

function makeEl(tag, attrs = {}, ...children) {
  const node = makeNode(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2), v);
    } else if (typeof v === 'boolean') {
      if (v) node.setAttribute(k, '');
    } else if (v !== null && v !== undefined) {
      node.setAttribute(k, v);
    }
  }
  node.append(...children);
  return node;
}

function findAll(node, match, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (match(node)) out.push(node);
  for (const c of node.children ?? []) findAll(c, match, out);
  return out;
}

const hasClass = (node, cls) => Boolean(node.classList?.contains?.(cls));
const byClass = (root, cls) => findAll(root, (n) => hasClass(n, cls));
const byRole = (root, role) => findAll(root, (n) => n.getAttribute?.('role') === role);
const buttonWithText = (root, label) =>
  findAll(root, (n) => n.tag === 'button' && textOf(n).includes(label));
const radios = (root) => byRole(root, 'radio');
const radioByMode = (root, mode) =>
  radios(root).find((r) => r.getAttribute('data-mode') === mode);
const click = (node) => {
  assert.ok(node, 'clicked node is missing');
  node.dispatchEvent({ type: 'click' });
};
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node !== 'object') return String(node);
  return (node.children ?? []).map(textOf).join(' ');
}

/** Every user-facing string in the tree: text nodes plus attribute values (aria labels…). */
function renderedStrings(root) {
  const out = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    for (const value of node._attrs?.values?.() ?? []) out.push(String(value));
    for (const child of node.children ?? []) {
      if (typeof child === 'string') out.push(child);
      else walk(child);
    }
  };
  walk(root);
  return out.join(' ');
}

// ---- fake Supabase ---------------------------------------------------------

function makeSupabase() {
  const client = {
    room: null,
    readError: null,
    updates: [],
    updateError: null,
    rpcCalls: [],
    rpcError: null,
    rpcGate: null,
    rollLetter: 'A',
    rollQueue: [],
    channels: [],
    from(table) {
      const q = { table, select: null, filters: [] };
      const clone = (row) => (row
        ? { ...row, config: row.config && typeof row.config === 'object' ? { ...row.config } : row.config }
        : row);
      const resolve = async () => {
        if (table === 'rooms') return { data: clone(client.room), error: client.readError };
        return { data: null, error: null };
      };
      const builder = {
        select(cols) { q.select = cols; return builder; },
        eq(col, val) { q.filters.push([col, val]); return builder; },
        order() { return builder; },
        maybeSingle() { return resolve(); },
        single() { return resolve(); },
        update(payload) {
          const entry = { table, payload, filters: [] };
          client.updates.push(entry);
          return {
            eq(col, val) {
              entry.filters.push([col, val]);
              if (client.updateError) return Promise.resolve({ data: null, error: client.updateError });
              if (table === 'rooms' && client.room) {
                client.room = {
                  ...client.room,
                  ...payload,
                  ...(payload?.config && typeof payload.config === 'object'
                    ? { config: { ...payload.config } }
                    : {}),
                };
              }
              return Promise.resolve({ data: null, error: null });
            },
          };
        },
      };
      return builder;
    },
    async rpc(name, args) {
      client.rpcCalls.push({ name, args });
      if (client.rpcGate) await client.rpcGate;
      if (client.rpcError) return { data: null, error: client.rpcError };
      if (name === 'basta_roll') {
        const letter = client.rollQueue.length
          ? client.rollQueue.shift()
          : (client.rollLetter ?? 'A');
        if (client.room) {
          client.room = {
            ...client.room,
            config: {
              ...(client.room.config ?? {}),
              basta_letter: letter,
              basta_rolled_at: '2026-01-01T10:05:00.000Z',
            },
          };
        }
        return { data: letter, error: null };
      }
      if (name === 'basta_start') {
        if (client.room) {
          client.room = {
            ...client.room,
            state: 'playing',
            started_at: '2026-01-01T10:05:00.000Z',
          };
        }
        return { data: null, error: null };
      }
      return { data: null, error: null };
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

// ---- module mocks ----------------------------------------------------------

const m = {
  screens: {},
  goCalls: [],
  leaveCalls: 0,
  heartbeats: 0,
  heartbeatStops: 0,
  watchStops: 0,
  hostWatch: null,
  intervals: [],
  cleared: [],
  timeouts: [],
  clearedTimeouts: [],
  pageLeave: [],
  state: {
    playerId: 'u1',
    playerName: 'Mari',
    playerAvatar: null,
    roomCode: 'B4ST',
    isHost: true,
    game: 'basta',
    room: null,
    roomPlayers: [],
    channel: null,
  },
  supabase: makeSupabase(),
  el: makeEl,
  musicButton: () => makeEl('button', { class: 'music-btn', type: 'button', 'aria-label': 'Música' }),
  makeIcon: (name) => makeEl('svg', { class: 'ic', 'data-icon': name }),
};
globalThis.__bastaOnline = m;

const SUPABASE_SRC = `
const g = () => globalThis.__bastaOnline;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name);
`;
const UI_SRC = `
const g = () => globalThis.__bastaOnline;
export function registerScreen(name, render) { g().screens[name] = render; }
export function go(name, params = {}) { g().goCalls.push({ name, params }); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function musicButton() { return g().musicButton(); }
export function topbar(backTo, label = 'Volver') {
  const nav = g().el('nav', { class: 'topbar' });
  nav.append(g().el('button', { class: 'btn ghost back', type: 'button', onclick: backTo }, g().el('span', {}, label)));
  nav.append(g().musicButton());
  return nav;
}
`;
const STATE_SRC = `
const g = () => globalThis.__bastaOnline;
export const state = g().state;
export function saveSession() {}
export async function leaveRoom() { g().leaveCalls += 1; }
export function isRoomDeleted(payload) {
  return payload?.eventType === 'DELETE' || (!!payload?.old && !payload?.new);
}
export function startRoomHeartbeat() { g().heartbeats += 1; }
export function stopRoomHeartbeat() { g().heartbeatStops += 1; }
export function startHostWatch(code, onGone) { g().hostWatch = onGone; }
export function stopHostWatch() { g().watchStops += 1; }
`;
const ICONS_SRC = `
const g = () => globalThis.__bastaOnline;
export const icons = new Proxy({}, {
  get(_t, prop) { return (cls) => g().el('svg', { class: cls || 'ic', 'data-icon': prop }); },
});
export const CATEGORY_ICONS = {};
`;
const LIFECYCLE_SRC = `
const g = () => globalThis.__bastaOnline;
let seq = 1;
export function pageInterval(fn, ms) {
  const id = seq++;
  g().intervals.push({ id, fn, ms });
  return id;
}
export function clearPageInterval(id) { g().cleared.push(id); }
export function pageTimeout(fn, ms) {
  const id = seq++;
  g().timeouts.push({ id, fn, ms });
  return id;
}
export function clearPageTimeout(id) { g().clearedTimeouts.push(id); }
export function onPageLeave(fn) {
  g().pageLeave.push(fn);
  return () => {};
}
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/state.js')) return STATE_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/lifecycle.js')) return LIFECYCLE_SRC;
  if (url.endsWith('/src/games/basta/basta.css')) return 'export {};';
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
  activeElement: null,
  createElement(tag) { return makeNode(tag); },
  createTextNode(t) { return String(t); },
  querySelector() { return null; },
  addEventListener() {},
  removeEventListener() {},
  body: { append() {}, remove() {} },
};
Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
Object.defineProperty(globalThis, 'window', {
  value: { location: { href: '' }, scrollTo() {}, matchMedia: () => ({ matches: false }) },
  configurable: true,
});

await import('../src/games/basta/screens/config.js');
await import('../src/games/basta/screens/game.js');

async function settle(rounds = 10) {
  for (let i = 0; i < rounds; i += 1) {
    await Promise.resolve();
    await new Promise((resolve) => setImmediate(resolve));
  }
}

function resetState() {
  m.state.playerId = 'u1';
  m.state.playerName = 'Mari';
  m.state.playerAvatar = null;
  m.state.roomCode = 'B4ST';
  m.state.isHost = true;
  m.state.game = 'basta';
  m.state.room = null;
  m.state.roomPlayers = [];
  m.state.channel = null;
}

const ROOM = (overrides = {}) => ({
  id: 'B4ST',
  host_id: 'u1',
  state: 'lobby',
  config: { game: 'basta', basta_mode: 'trad', keep_me: 'yes' },
  started_at: null,
  ...overrides,
});

function roomHandler() {
  const channel = m.supabase.channels.find((ch) =>
    ch.handlers.some((h) => h.filter?.table === 'rooms'));
  assert.ok(channel, 'basta-game subscribes to the room');
  return channel.handlers.find((h) => h.filter?.table === 'rooms').cb;
}

function flushSpin() {
  const delays = [];
  let guard = 0;
  while (m.timeouts.length && guard < 200) {
    const entry = m.timeouts.shift();
    if (m.clearedTimeouts.includes(entry.id)) continue;
    delays.push(entry.ms);
    entry.fn();
    guard += 1;
  }
  return { delays, total: delays.reduce((sum, ms) => sum + ms, 0) };
}

beforeEach(() => {
  window.matchMedia = () => ({ matches: false });
  m.goCalls.length = 0;
  m.leaveCalls = 0;
  m.heartbeats = 0;
  m.heartbeatStops = 0;
  m.watchStops = 0;
  m.hostWatch = null;
  m.intervals.length = 0;
  m.cleared.length = 0;
  m.timeouts.length = 0;
  m.clearedTimeouts.length = 0;
  m.pageLeave.length = 0;
  m.supabase = makeSupabase();
  resetState();
  doc.activeElement = null;
});

// ---- basta-config ----------------------------------------------------------

const FIXED_KEYS = ['nombre', 'apellido', 'lugar', 'fruto', 'animal', 'cosa'];
const FIXED_LABELS = ['Nombre', 'Apellido', 'Lugar', 'Flor o fruto', 'Animal', 'Cosa'];
const MIXED_KEYS = [
  'nombre', 'apellido', 'lugar', 'fruto', 'animal', 'cosa',
  'color', 'ciudad-pais', 'fruta-verdura', 'objeto-casa',
];
const KARATE_KEYS = [...MIXED_KEYS.slice(0, 9), 'karate'];
const LABEL_BY_KEY = new Map(ALL.map((category) => [category.key, category.label]));
const chipNodes = (root) => byClass(root, 'basta-cat-chip');
const chipKeys = (root) => chipNodes(root).map((chip) => chip.getAttribute('data-cat'));
const changeButtons = (root) => byClass(root, 'basta-chip-change');

test('basta-config renders both Basta modes, the letter hint and the single Lanzar dado action', async () => {
  m.supabase.room = ROOM();
  const tree = m.screens['basta-config']();
  await settle();

  assert.equal(tree.getAttribute('data-game'), 'basta');
  assert.ok(hasClass(tree, 'basta-config-screen'), 'root exposes the config screen scope');

  const list = radios(tree);
  assert.equal(list.length, 2, 'both modes render as radios');
  assert.equal(radioByMode(tree, 'trad')?.getAttribute('aria-checked'), 'true');
  assert.equal(radioByMode(tree, 'revoltijo')?.getAttribute('aria-checked'), 'false');
  assert.match(textOf(radioByMode(tree, 'trad')), /Basta clásico/);
  assert.match(textOf(radioByMode(tree, 'trad')), /Las 6 de siempre/);
  assert.match(textOf(radioByMode(tree, 'revoltijo')), /Mixed/);
  assert.match(textOf(radioByMode(tree, 'revoltijo')), /10 categorías al azar de más de 600/);

  const copy = norm(textOf(tree));
  assert.match(copy, /La letra se sortea al empezar la ronda/);
  assert.deepEqual(chipKeys(tree), FIXED_KEYS, 'classic previews the six fixed keys');
  assert.deepEqual(
    chipNodes(tree).map((chip) => norm(textOf(chip))),
    FIXED_LABELS,
    'classic chips use the labels from categories.js',
  );
  assert.equal(buttonWithText(tree, 'Otra muestra').length, 0, 'classic has no redraw sample');

  const roll = buttonWithText(tree, 'Lanzar dado');
  assert.equal(roll.length, 1, 'single primary roll action');
  assert.equal(m.supabase.updates.length, 0, 'mounting reads the saved mode without rewriting config');
  assert.equal(m.supabase.rpcCalls.length, 0, 'mounting never rolls the die');
});

test('basta-config changing the mode merges rooms.config with matching categories without dropping existing keys', async () => {
  m.supabase.room = ROOM({
    config: { game: 'basta', basta_mode: 'trad', keep_me: 'yes', extra: { nested: true } },
  });
  const tree = m.screens['basta-config']();
  await settle();

  click(radioByMode(tree, 'revoltijo'));
  await settle();

  assert.equal(radioByMode(tree, 'trad')?.getAttribute('aria-checked'), 'false');
  assert.equal(radioByMode(tree, 'revoltijo')?.getAttribute('aria-checked'), 'true');

  const last = m.supabase.updates.at(-1);
  assert.ok(last, 'mode change wrote the room config');
  assert.equal(last.table, 'rooms');
  assert.equal(last.filters.length, 1);
  assert.deepEqual(last.filters[0], ['id', 'B4ST']);
  assert.equal(last.payload.config.game, 'basta');
  assert.equal(last.payload.config.basta_mode, 'revoltijo');
  assert.equal(last.payload.config.keep_me, 'yes');
  assert.deepEqual(last.payload.config.extra, { nested: true });
  const drawn = last.payload.config.basta_categories;
  assert.equal(drawn.length, 10, 'Mixed saves a 10-key sample');
  assert.equal(new Set(drawn).size, 10, 'sample keys are distinct');
  assert.deepEqual(chipKeys(tree), drawn, 'the visible sample is the saved one');
  assert.equal(chipNodes(tree).length, 10);
  assert.equal(buttonWithText(tree, 'Otra muestra').length, 1, 'Mixed offers Otra muestra');

  // Switching back to classic writes the six fixed keys.
  click(radioByMode(tree, 'trad'));
  await settle();
  const trad = m.supabase.updates.at(-1);
  assert.deepEqual(trad.payload.config.basta_categories, FIXED_KEYS);
  assert.deepEqual(chipKeys(tree), FIXED_KEYS);
  assert.equal(buttonWithText(tree, 'Otra muestra').length, 0);
});

test('basta-config Mixed keeps the saved shared sample and Otra muestra redraws and saves it merged', async () => {
  m.supabase.room = ROOM({
    config: {
      game: 'basta',
      basta_mode: 'revoltijo',
      keep_me: 'yes',
      basta_categories: MIXED_KEYS,
    },
  });
  const tree = m.screens['basta-config']();
  await settle();

  assert.equal(m.supabase.updates.length, 0, 'a valid saved sample is not rewritten on mount');
  assert.deepEqual(chipKeys(tree), MIXED_KEYS, 'everyone previews the saved sample');
  assert.equal(chipNodes(tree).length, 10);

  click(buttonWithText(tree, 'Otra muestra')[0]);
  await settle();
  const last = m.supabase.updates.at(-1);
  assert.ok(last, 'Otra muestra saves the new sample');
  const next = last.payload.config.basta_categories;
  assert.equal(next.length, 10);
  assert.equal(new Set(next).size, 10);
  assert.notDeepEqual(next, MIXED_KEYS, 'Otra muestra draws a different sample');
  assert.equal(last.payload.config.keep_me, 'yes');
  assert.equal(last.payload.config.game, 'basta');
  assert.equal(last.payload.config.basta_mode, 'revoltijo');
  assert.deepEqual(chipKeys(tree), next, 'chips follow the saved sample');
});

test('basta-config Mixed draws and saves a shared sample when config has none yet', async () => {
  m.supabase.room = ROOM({
    config: { game: 'basta', basta_mode: 'revoltijo', keep_me: 'yes' },
  });
  const tree = m.screens['basta-config']();
  await settle();

  assert.equal(m.supabase.updates.length, 1, 'missing sample is drawn and saved once');
  const saved = m.supabase.updates[0].payload.config;
  assert.equal(saved.basta_mode, 'revoltijo');
  assert.equal(saved.keep_me, 'yes');
  assert.equal(saved.basta_categories.length, 10);
  assert.equal(new Set(saved.basta_categories).size, 10);
  assert.deepEqual(chipKeys(tree), saved.basta_categories);
  assert.equal(buttonWithText(tree, 'Otra muestra').length, 1);
});

test('basta-config Mixed renders one round change control per chip with its aria-label and classic has none', async () => {
  m.supabase.room = ROOM({
    config: { game: 'basta', basta_mode: 'revoltijo', basta_categories: KARATE_KEYS },
  });
  const tree = m.screens['basta-config']();
  await settle();

  const chips = chipNodes(tree);
  assert.equal(chips.length, 10);
  assert.equal(changeButtons(tree).length, 10, 'every Mixed chip carries a change control');
  chips.forEach((chip, index) => {
    const button = byClass(chip, 'basta-chip-change')[0];
    assert.ok(button, `chip ${index} has a change control`);
    assert.equal(button.tag, 'button', 'change control is a focusable button');
    assert.equal(button.getAttribute('type'), 'button');
    const label = LABEL_BY_KEY.get(KARATE_KEYS[index]);
    assert.equal(button.getAttribute('aria-label'), `Cambiar ${label}`);
  });
  assert.match(norm(textOf(tree)), /Mixed/);
  assert.doesNotMatch(renderedStrings(tree), /\bhost\b/i, 'no host wording in the config UI');

  m.supabase = makeSupabase();
  m.supabase.room = ROOM({
    config: { game: 'basta', basta_mode: 'trad', basta_categories: FIXED_KEYS },
  });
  const classic = m.screens['basta-config']();
  await settle();
  assert.equal(changeButtons(classic).length, 0, 'classic keeps no change controls');
});

test('basta-config tapping change on chip 9 (Karate) replaces only that slot, saves merged config and shows the calm confirmation', async () => {
  m.supabase.room = ROOM({
    config: {
      game: 'basta',
      basta_mode: 'revoltijo',
      keep_me: 'yes',
      extra: { nested: true },
      basta_categories: KARATE_KEYS,
    },
  });
  const tree = m.screens['basta-config']();
  await settle();

  assert.equal(m.supabase.updates.length, 0, 'mounting does not rewrite a valid sample');
  assert.deepEqual(chipKeys(tree), KARATE_KEYS);

  click(changeButtons(tree)[9]);
  await settle();

  assert.equal(m.supabase.updates.length, 1, 'one change writes one config update');
  const last = m.supabase.updates.at(-1);
  assert.equal(last.table, 'rooms');
  assert.deepEqual(last.filters, [['id', 'B4ST']]);
  assert.equal(last.payload.config.game, 'basta');
  assert.equal(last.payload.config.basta_mode, 'revoltijo');
  assert.equal(last.payload.config.keep_me, 'yes', 'config is merged, never replaced');
  assert.deepEqual(last.payload.config.extra, { nested: true });

  const next = last.payload.config.basta_categories;
  assert.equal(next.length, 10);
  assert.equal(new Set(next).size, 10, 'the new sample has no duplicate keys');
  for (let i = 0; i < 9; i += 1) {
    assert.equal(next[i], KARATE_KEYS[i], `index ${i} stays byte-identical and in order`);
  }
  assert.notEqual(next[9], 'karate', 'the replaced key is gone');
  assert.equal(KARATE_KEYS.slice(0, 9).includes(next[9]), false, 'never duplicates the other nine');
  assert.ok(LABEL_BY_KEY.has(next[9]), 'replacement comes from the category pool');

  assert.deepEqual(chipKeys(tree), next, 'the visible sample is the saved one');
  const chips = chipNodes(tree);
  assert.equal(chips[9].classList.contains('is-changed'), true, 'the changed chip is highlighted');
  chips.slice(0, 9).forEach((chip, index) => {
    assert.equal(chip.classList.contains('is-changed'), false, `chip ${index} is not highlighted`);
  });

  const status = byClass(tree, 'basta-change-status')[0];
  assert.ok(status, 'calm confirmation line exists');
  const newLabel = LABEL_BY_KEY.get(next[9]);
  assert.equal(norm(textOf(status)), `Cambiaste Karate por ${newLabel}`);
  assert.equal(status.hidden, false);
  assert.doesNotMatch(renderedStrings(tree), /\bhost\b/i, 'no host wording after a change');

  click(buttonWithText(tree, 'Otra muestra')[0]);
  await settle();
  const reshuffled = m.supabase.updates.at(-1).payload.config.basta_categories;
  assert.equal(reshuffled.length, 10);
  assert.equal(new Set(reshuffled).size, 10);
  assert.notDeepEqual(reshuffled, next, 'Otra muestra still redraws all 10');
  assert.deepEqual(chipKeys(tree), reshuffled);
  assert.equal(status.hidden, true, 'Otra muestra clears the confirmation');
  assert.equal(norm(textOf(status)), '');
  assert.equal(chipNodes(tree).some((chip) => chip.classList.contains('is-changed')), false);
  assert.equal(m.supabase.updates.at(-1).payload.config.keep_me, 'yes');
});

test('basta-config change controls guard against double taps while saving and recover afterwards', async () => {
  m.supabase.room = ROOM({
    config: { game: 'basta', basta_mode: 'revoltijo', basta_categories: KARATE_KEYS },
  });
  const tree = m.screens['basta-config']();
  await settle();

  const target = changeButtons(tree)[9];
  click(target);
  const busy = changeButtons(tree)[9];
  assert.equal(busy.disabled, true, 'change controls are disabled while saving');
  assert.equal(busy.getAttribute('aria-busy'), 'true');
  click(target);
  await settle();

  assert.equal(m.supabase.updates.length, 1, 'double tap saves the change only once');
  const saved = m.supabase.updates[0].payload.config.basta_categories;
  assert.equal(saved.length, 10);
  assert.equal(new Set(saved).size, 10);
  for (let i = 0; i < 9; i += 1) assert.equal(saved[i], KARATE_KEYS[i]);
  assert.notEqual(saved[9], 'karate');
  assert.deepEqual(chipKeys(tree), saved);
  assert.equal(changeButtons(tree)[9].disabled, false, 'controls unlock after saving');
  assert.equal(changeButtons(tree)[9].getAttribute('aria-busy'), null);
});

test('basta-config change save error keeps calm Spanish copy and never renders raw server text', async () => {
  m.supabase.room = ROOM({
    config: { game: 'basta', basta_mode: 'revoltijo', basta_categories: KARATE_KEYS },
  });
  m.supabase.updateError = {
    message: 'duplicate key value violates unique constraint "rooms_pkey" (SQLSTATE 23505)',
  };
  const tree = m.screens['basta-config']();
  await settle();

  click(changeButtons(tree)[9]);
  await settle();

  const copy = norm(textOf(tree));
  assert.match(copy, /No se pudo guardar la configuración\. Intenta de nuevo\./);
  assert.doesNotMatch(copy, /duplicate key|SQLSTATE|23505/i, 'technical server text never reaches the UI');
  assert.doesNotMatch(renderedStrings(tree), /\bhost\b/i, 'no host wording on a failed save');
  assert.equal(m.goCalls.length, 0, 'a failed change stays on the config screen');
});

test('basta-config guest never gets change controls and is routed back to the lobby', async () => {
  m.state.isHost = false;
  m.state.playerId = 'u2';
  m.supabase.room = ROOM({
    host_id: 'u1',
    config: { game: 'basta', basta_mode: 'revoltijo', basta_categories: KARATE_KEYS },
  });
  const tree = m.screens['basta-config']();
  assert.equal(changeButtons(tree).length, 0, 'guest never sees change controls');
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

test('basta-config Lanzar dado saves game+mode+categories then calls basta_roll once even on double tap', async () => {
  m.supabase.room = ROOM({
    config: { basta_mode: 'revoltijo', keep_me: 'yes', basta_categories: MIXED_KEYS },
  });
  const tree = m.screens['basta-config']();
  await settle();

  let release;
  m.supabase.rpcGate = new Promise((resolve) => { release = resolve; });
  m.supabase.rollLetter = 'R';

  const roll = buttonWithText(tree, 'Lanzar dado')[0];
  click(roll);
  click(roll);
  await settle();

  assert.equal(m.supabase.rpcCalls.length, 1, 'double tap only rolls once');
  assert.deepEqual(m.supabase.rpcCalls[0], {
    name: 'basta_roll',
    args: { p_code: 'B4ST' },
  });
  assert.match(norm(textOf(roll)), /Lanzando/, 'busy state names the pending roll');

  const saved = m.supabase.updates.at(-1);
  assert.deepEqual(saved.payload.config, {
    game: 'basta',
    basta_mode: 'revoltijo',
    keep_me: 'yes',
    basta_categories: MIXED_KEYS,
  }, 'game, current mode and shared sample are saved merged before rolling');

  release();
  await settle();

  assert.equal(m.supabase.rpcCalls.length, 1, 'still one roll after the RPC settles');
  assert.deepEqual(m.goCalls, [{ name: 'basta-game', params: { animate: true } }]);
  assert.equal(m.supabase.channels[0]?.unsubscribed, true, 'config watcher closes on success');
});

test('basta-config roll error shows calm Spanish copy and never renders raw server text', async () => {
  m.supabase.room = ROOM();
  m.supabase.rpcError = {
    message: 'duplicate key value violates unique constraint "rooms_pkey" (SQLSTATE 23505)',
  };
  const tree = m.screens['basta-config']();
  await settle();

  click(buttonWithText(tree, 'Lanzar dado')[0]);
  await settle();

  assert.equal(m.supabase.rpcCalls.length, 1);
  const copy = norm(textOf(tree));
  assert.match(copy, /No se pudo lanzar el dado\. Intenta de nuevo\./);
  assert.doesNotMatch(copy, /duplicate key|SQLSTATE|23505/i, 'technical server text never reaches the screen');
  assert.equal(m.goCalls.length, 0, 'a failed roll stays on the config screen');
});

test('basta-config maps the server host error to clear Spanish with no host wording', async () => {
  m.supabase.room = ROOM();
  m.supabase.rpcError = { message: 'Solo el host puede lanzar el dado' };
  const tree = m.screens['basta-config']();
  await settle();

  click(buttonWithText(tree, 'Lanzar dado')[0]);
  await settle();

  const copy = norm(textOf(tree));
  assert.match(copy, /Solo quien creó la sala puede lanzar el dado/);
  assert.doesNotMatch(renderedStrings(tree), /\bhost\b/i, 'no host wording reaches the UI');
  assert.equal(m.goCalls.length, 0, 'a failed roll stays on the config screen');
});

test('basta-config routes non-host away and sends playing/result rooms to the right Basta screens', async () => {
  m.state.isHost = false;
  m.supabase.room = ROOM();
  m.screens['basta-config']();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }], 'non-host returns to the lobby calmly');

  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  m.state.isHost = true;
  m.supabase.room = ROOM({ state: 'playing' });
  m.screens['basta-config']();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-play', params: {} }], 'playing room routes to the answer sheet');

  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  m.supabase.room = ROOM({ state: 'result' });
  m.screens['basta-config']();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-result', params: {} }], 'result room routes to the points table');
});

// ---- basta-game ------------------------------------------------------------

test('basta-game renders the rolled letter big and the chosen mode for both modes, with no sheet or score yet', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'A',
      basta_rolled_at: '2026-01-01T10:05:00.000Z',
      basta_categories: FIXED_KEYS,
    },
  });
  const tree = m.screens['basta-game']();
  await settle();

  assert.equal(tree.getAttribute('data-game'), 'basta');
  assert.ok(hasClass(tree, 'basta-game'), 'root exposes the game screen scope');
  const letter = byClass(tree, 'basta-die-letter')[0];
  assert.equal(norm(textOf(letter)), 'A', 'rolled letter is the hero');
  assert.match(norm(textOf(tree)), /Basta clásico/);
  assert.match(norm(textOf(tree)), /La letra es/);
  assert.deepEqual(chipKeys(tree), FIXED_KEYS);

  assert.equal(byClass(tree, 'basta-hoja').length, 0, 'no answer sheet on the letter screen');
  assert.equal(byClass(tree, 'basta-row').length, 0);
  assert.equal(byClass(tree, 'basta-answer').length, 0);
  assert.equal(findAll(tree, (n) => n.tag === 'input' || n.tag === 'textarea').length, 0);
  assert.equal(buttonWithText(tree, 'Otra ronda').length, 0);
  assert.doesNotMatch(norm(textOf(tree)), /puntaje|marcador|\bscore\b/i);

  // Mixed with Ñ from the Spanish alphabet.
  resetState();
  m.supabase = makeSupabase();
  m.supabase.room = ROOM({
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'revoltijo',
      basta_letter: 'Ñ',
      basta_rolled_at: '2026-01-01T10:05:00.000Z',
      basta_categories: MIXED_KEYS,
    },
  });
  const tree2 = m.screens['basta-game']();
  await settle();
  assert.equal(norm(textOf(byClass(tree2, 'basta-die-letter')[0])), 'Ñ');
  assert.match(norm(textOf(tree2)), /Mixed/);
  assert.deepEqual(chipKeys(tree2), MIXED_KEYS);
  assert.equal(byClass(tree2, 'basta-hoja').length, 0);
  assert.equal(findAll(tree2, (n) => n.tag === 'input' || n.tag === 'textarea').length, 0);
});

test('basta-game shows the round categories as read-only chips with label fallback for unknown keys', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'revoltijo',
      basta_letter: 'M',
      basta_rolled_at: '2026-01-01T10:05:00.000Z',
      basta_categories: ['nombre', 'color', 'categoria-inventada'],
    },
  });
  const tree = m.screens['basta-game']();
  await settle();

  const chips = chipNodes(tree);
  assert.equal(chips.length, 3);
  assert.deepEqual(chips.map((chip) => norm(textOf(chip))), [
    'Nombre',
    'Color',
    'categoria-inventada',
  ], 'known labels come from categories.js and unknown keys fall back to the key');
  assert.equal(findAll(tree, (n) => n.tag === 'input' || n.tag === 'textarea').length, 0, 'chips are read-only');
});

test('basta-game first roll animates when entered with { animate: true } even with an older timestamp', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'A',
      basta_rolled_at: '2026-01-01T10:05:00.000Z',
      basta_categories: FIXED_KEYS,
    },
  });
  const tree = m.screens['basta-game']({ animate: true });
  await settle();

  const ticket = byClass(tree, 'basta-die-ticket')[0];
  assert.equal(ticket.getAttribute('data-state'), 'rolling', 'first roll animates from the config handoff');
  assert.ok(m.timeouts.length > 0, 'spin ticks are scheduled');
  flushSpin();
  assert.equal(ticket.getAttribute('data-state'), 'ready');
  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), 'A');
});

test('basta-game first roll animates when being mounted with a fresh basta_rolled_at', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'B',
      basta_rolled_at: new Date().toISOString(),
      basta_categories: FIXED_KEYS,
    },
  });
  const tree = m.screens['basta-game']();
  await settle();

  const ticket = byClass(tree, 'basta-die-ticket')[0];
  assert.equal(ticket.getAttribute('data-state'), 'rolling', 'a fresh roll animates on mount');
  assert.ok(m.timeouts.length > 0);
  flushSpin();
  assert.equal(ticket.getAttribute('data-state'), 'ready');
  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), 'B');
});

test('basta-game shows waiting and follows the room live while in lobby', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: { game: 'basta', basta_mode: 'revoltijo', basta_letter: 'A', basta_rolled_at: '2026-01-01T10:00:00.000Z' },
  });
  const tree = m.screens['basta-game']();
  await settle();
  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), 'A');

  const channel = m.supabase.channels.find((ch) =>
    ch.handlers.some((h) => h.filter?.table === 'rooms'));
  assert.ok(channel, 'basta-game subscribes to the room');
  const handler = channel.handlers.find((h) => h.filter?.table === 'rooms').cb;

  handler({
    eventType: 'UPDATE',
    new: ROOM({
      state: 'lobby',
      config: { game: 'basta', basta_mode: 'revoltijo', basta_letter: 'M', basta_rolled_at: '2026-01-01T10:05:00.000Z' },
    }),
  });

  assert.equal(byClass(tree, 'basta-die-ticket')[0].getAttribute('data-state'), 'rolling');
  assert.ok(m.timeouts.length > 0, 'live letter starts the rolling animation');
  flushSpin();

  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), 'M');
  assert.equal(byClass(tree, 'basta-game-waiting')[0]?.hidden, true, 'waiting notice hides once the letter lands');
  assert.match(norm(textOf(tree)), /Mixed/);
});

test('basta-game host in lobby can re-roll safely and then start the round into basta-play', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: { game: 'basta', basta_mode: 'trad', basta_letter: 'A', basta_categories: FIXED_KEYS },
  });
  const tree = m.screens['basta-game']();
  await settle();

  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), 'A');
  const reroll = buttonWithText(tree, 'Tirar de nuevo');
  const start = buttonWithText(tree, 'Iniciar partida');
  assert.equal(reroll.length, 1, 'host in lobby sees Tirar de nuevo');
  assert.equal(start.length, 1, 'host in lobby sees Iniciar partida');
  assert.doesNotMatch(renderedStrings(tree), /\bhost\b/i, 'no host wording in the lobby UI');
  assert.ok(
    findAll(tree, (n) => n.getAttribute?.('aria-label') === 'Acciones de quien creó la sala').length === 1,
    'creator actions use a clear host-free aria label',
  );

  // Re-roll: busy guard / double-tap safe, calls basta_roll again and stays in lobby.
  let release;
  m.supabase.rpcGate = new Promise((resolve) => { release = resolve; });
  m.supabase.rollQueue = ['C'];
  click(reroll[0]);
  click(reroll[0]);
  await settle();
  assert.equal(m.supabase.rpcCalls.length, 1, 'double tap only re-rolls once');
  assert.deepEqual(m.supabase.rpcCalls[0], { name: 'basta_roll', args: { p_code: 'B4ST' } });
  assert.match(norm(textOf(reroll[0])), /Tirando/, 're-roll shows a busy state');
  assert.equal(reroll[0].disabled, true);
  release();
  await settle();

  assert.equal(m.supabase.rpcCalls.length, 1);
  assert.equal(byClass(tree, 'basta-die-ticket')[0].getAttribute('data-state'), 'rolling', 're-roll animates the die');
  assert.ok(m.timeouts.length > 0, 're-roll schedules the rolling ticks');
  flushSpin();
  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), 'C', 'new rolled letter renders big');
  assert.equal(buttonWithText(tree, 'Tirar de nuevo').length, 1, 'host can re-roll again while still in lobby');
  assert.equal(buttonWithText(tree, 'Iniciar partida').length, 1);

  // Start: calls basta_start and routes to the answer sheet.
  click(buttonWithText(tree, 'Iniciar partida')[0]);
  await settle();
  assert.equal(m.supabase.rpcCalls.length, 2);
  assert.deepEqual(m.supabase.rpcCalls[1], { name: 'basta_start', args: { p_code: 'B4ST' } });
  assert.deepEqual(m.goCalls, [{ name: 'basta-play', params: {} }]);
  assert.equal(m.supabase.channels[0]?.unsubscribed, true, 'game watcher closes on start');
});

test('basta-game non-host in lobby sees the letter and a calm waiting state with no host buttons', async () => {
  m.state.isHost = false;
  m.state.playerId = 'u2';
  m.supabase.room = ROOM({
    host_id: 'u1',
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'revoltijo',
      basta_letter: 'Ñ',
      basta_rolled_at: '2026-01-01T10:05:00.000Z',
      basta_categories: MIXED_KEYS,
    },
  });
  const tree = m.screens['basta-game']();
  await settle();

  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), 'Ñ');
  assert.match(norm(textOf(tree)), /Mixed/);
  const waiting = byClass(tree, 'basta-game-waiting')[0];
  assert.equal(waiting.hidden, false);
  assert.match(norm(textOf(waiting)), /Esperando…/);
  assert.equal(buttonWithText(tree, 'Tirar de nuevo').length, 0, 'non-host has no re-roll button');
  assert.equal(buttonWithText(tree, 'Iniciar partida').length, 0, 'non-host has no start button');
  assert.doesNotMatch(renderedStrings(tree), /\bhost\b/i, 'no host wording reaches the guest');
});

test('basta-game maps server host errors on re-roll and start to clear Spanish', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: { game: 'basta', basta_mode: 'trad', basta_letter: 'A', basta_categories: FIXED_KEYS },
  });
  const tree = m.screens['basta-game']();
  await settle();

  m.supabase.rpcError = { message: 'Solo el host puede lanzar el dado' };
  click(buttonWithText(tree, 'Tirar de nuevo')[0]);
  await settle();
  assert.match(norm(textOf(tree)), /Solo quien creó la sala puede lanzar el dado/);
  assert.doesNotMatch(renderedStrings(tree), /\bhost\b/i, 'no host wording on a failed re-roll');

  m.supabase.rpcError = { message: 'Solo el host puede iniciar la partida' };
  click(buttonWithText(tree, 'Iniciar partida')[0]);
  await settle();
  assert.match(norm(textOf(tree)), /Solo quien creó la sala puede iniciar la partida/);
  assert.doesNotMatch(renderedStrings(tree), /\bhost\b/i, 'no host wording on a failed start');
  assert.deepEqual(m.goCalls, [], 'both failures keep the player on the letter screen');
});

test('basta-game routes playing rooms to basta-play and result rooms to basta-result once', async () => {
  m.supabase.room = ROOM({
    state: 'playing',
    config: { game: 'basta', basta_mode: 'trad', basta_letter: 'A', basta_categories: FIXED_KEYS },
  });
  m.screens['basta-game']();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-play', params: {} }], 'playing room leaves the letter screen');

  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  m.supabase.room = ROOM({
    state: 'result',
    config: { game: 'basta', basta_mode: 'trad', basta_letter: 'A', basta_categories: FIXED_KEYS },
  });
  m.screens['basta-game']();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-result', params: {} }], 'result room leaves the letter screen');

  // A live flip from lobby to playing routes exactly once.
  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  m.supabase.room = ROOM({
    state: 'lobby',
    config: { game: 'basta', basta_mode: 'trad', basta_letter: 'A', basta_categories: FIXED_KEYS },
  });
  m.screens['basta-game']();
  await settle();
  const update = roomHandler();
  update({
    eventType: 'UPDATE',
    new: ROOM({ state: 'playing', config: { game: 'basta', basta_mode: 'trad', basta_letter: 'A', basta_categories: FIXED_KEYS } }),
  });
  update({
    eventType: 'UPDATE',
    new: ROOM({ state: 'playing', config: { game: 'basta', basta_mode: 'trad', basta_letter: 'A', basta_categories: FIXED_KEYS } }),
  });
  assert.deepEqual(m.goCalls, [{ name: 'basta-play', params: {} }], 'no double navigation loops');
});

test('basta-game re-roll error shows calm Spanish copy and never renders raw server text', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: { game: 'basta', basta_mode: 'trad', basta_letter: 'A', basta_categories: FIXED_KEYS },
  });
  m.supabase.rpcError = {
    message: 'duplicate key value violates unique constraint "rooms_pkey" (SQLSTATE 23505)',
  };
  const tree = m.screens['basta-game']();
  await settle();

  click(buttonWithText(tree, 'Tirar de nuevo')[0]);
  await settle();

  const copy = norm(textOf(tree));
  assert.match(copy, /No se pudo lanzar el dado\. Intenta de nuevo\./);
  assert.doesNotMatch(copy, /duplicate key|SQLSTATE|23505/i);
  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), 'A', 'a failed re-roll keeps the previous letter');
  assert.equal(buttonWithText(tree, 'Tirar de nuevo').length, 1, 'host can try again');
});

test('basta-game rolling a new letter animates through the alphabet and settles on the real letter', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'A',
      basta_rolled_at: '2026-01-01T10:00:00.000Z',
      basta_categories: FIXED_KEYS,
    },
  });
  const tree = m.screens['basta-game']();
  await settle();
  assert.equal(m.timeouts.length, 0, 'old letter mounts settled');

  roomHandler()({
    eventType: 'UPDATE',
    new: ROOM({
      state: 'lobby',
      config: { game: 'basta', basta_mode: 'trad', basta_letter: 'M', basta_rolled_at: '2026-01-01T10:05:00.000Z', basta_categories: FIXED_KEYS },
    }),
  });

  const ticket = byClass(tree, 'basta-die-ticket')[0];
  const letter = byClass(tree, 'basta-die-letter')[0];
  assert.equal(ticket.getAttribute('data-state'), 'rolling', 'starts the rolling state');
  assert.match(norm(textOf(byClass(tree, 'basta-die-caption')[0])), /Girando/);
  const first = norm(textOf(letter));
  assert.match(first, /^[A-ZÑ]$/, 'rolling shows alphabet letters');
  assert.notEqual(first, 'M', 'does not land before the spin finishes');
  const beat = m.timeouts.shift();
  assert.ok(beat, 'pre-roll beat is scheduled before cycling');
  assert.ok(beat.ms >= 350 && beat.ms <= 450, `pre-roll beat is short (got ${beat.ms}ms)`);
  beat.fn();
  assert.ok(m.timeouts.length > 0, 'rolling schedules decelerating ticks after the beat');

  const { delays, total } = flushSpin();
  assert.ok(delays.length > 1, 'cycles through several letters');
  assert.ok(delays[0] < delays.at(-1), 'ticks decelerate (ease-out)');
  assert.ok(total >= 1200 && total <= 1800, `spin lasts ~1.2-1.8s (got ${total}ms)`);
  assert.equal(ticket.getAttribute('data-state'), 'ready', 'settles on the real letter');
  assert.equal(norm(textOf(letter)), 'M');
  assert.equal(m.timeouts.length, 0, 'no looping timer after landing');
  assert.match(norm(textOf(tree)), /Basta clásico/);
});

test('basta-game shows the pre-roll beat before cycling and lands on the real letter', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'A',
      basta_rolled_at: '2026-01-01T10:00:00.000Z',
      basta_categories: FIXED_KEYS,
    },
  });
  const tree = m.screens['basta-game']();
  await settle();
  const ticket = byClass(tree, 'basta-die-ticket')[0];
  const letter = byClass(tree, 'basta-die-letter')[0];
  const caption = byClass(tree, 'basta-die-caption')[0];
  assert.equal(ticket.getAttribute('data-state'), 'ready');
  assert.equal(norm(textOf(letter)), 'A');

  roomHandler()({
    eventType: 'UPDATE',
    new: ROOM({
      state: 'lobby',
      config: {
        game: 'basta',
        basta_mode: 'trad',
        basta_letter: 'M',
        basta_rolled_at: '2026-01-01T10:07:00.000Z',
        basta_categories: FIXED_KEYS,
      },
    }),
  });

  // Pre-roll beat: die shakes with the rolling clarity styling, no letter cycling yet.
  assert.equal(ticket.getAttribute('data-state'), 'rolling');
  assert.match(norm(textOf(caption)), /Girando la letra/);
  assert.equal(norm(textOf(letter)), 'A', 'pre-roll keeps the previous letter calm');
  assert.equal(
    letter.classList.contains('is-tick-a') || letter.classList.contains('is-tick-b'),
    false,
    'pre-roll does not jump/cycle letters yet',
  );
  assert.equal(m.timeouts.length, 1, 'only the pre-roll beat is pending before cycling');
  const beat = m.timeouts.shift();
  assert.ok(beat.ms >= 350 && beat.ms <= 450, `pre-roll beat is short (got ${beat.ms}ms)`);

  beat.fn();
  assert.ok(m.timeouts.length > 0, 'cycling starts only after the beat');
  const { delays, total } = flushSpin();
  assert.ok(delays.length > 1, 'cycles through several letters');
  assert.ok(delays.every((ms, i) => i === 0 || delays[i - 1] <= ms), 'ticks decelerate (ease-out)');
  assert.ok(total >= 1200 && total <= 1800, `spin lasts ~1.2-1.8s (got ${total}ms)`);
  assert.equal(ticket.getAttribute('data-state'), 'ready');
  assert.equal(norm(textOf(letter)), 'M');
  assert.equal(m.timeouts.length, 0, 'no timer left after landing');
});

test('basta-game a basta_rolled_at change animates again and ends on the new letter', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: { game: 'basta', basta_mode: 'revoltijo', basta_letter: 'A', basta_rolled_at: '2026-01-01T10:00:00.000Z' },
  });
  const tree = m.screens['basta-game']();
  await settle();
  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), 'A');
  assert.equal(m.timeouts.length, 0, 'already-rolled mount does not spin');

  const update = roomHandler();
  update({
    eventType: 'UPDATE',
    new: ROOM({
      state: 'lobby',
      config: { game: 'basta', basta_mode: 'revoltijo', basta_letter: 'C', basta_rolled_at: '2026-01-01T10:01:00.000Z' },
    }),
  });
  assert.equal(byClass(tree, 'basta-die-ticket')[0].getAttribute('data-state'), 'rolling');
  flushSpin();
  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), 'C');
  assert.equal(byClass(tree, 'basta-die-ticket')[0].getAttribute('data-state'), 'ready');

  update({
    eventType: 'UPDATE',
    new: ROOM({
      state: 'lobby',
      config: { game: 'basta', basta_mode: 'revoltijo', basta_letter: 'C', basta_rolled_at: '2026-01-01T10:02:00.000Z' },
    }),
  });
  assert.equal(
    byClass(tree, 'basta-die-ticket')[0].getAttribute('data-state'),
    'rolling',
    'same letter with a new roll timestamp spins again',
  );
  flushSpin();
  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), 'C');
});

test('basta-game old rolled_at mounts settled and reduced motion lands immediately without a timer', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'Ñ',
      basta_rolled_at: '2026-01-01T10:05:00.000Z',
      basta_categories: FIXED_KEYS,
    },
  });
  const tree = m.screens['basta-game']();
  await settle();
  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), 'Ñ');
  assert.equal(byClass(tree, 'basta-die-ticket')[0].getAttribute('data-state'), 'ready');
  assert.equal(m.timeouts.length, 0, 'late join / reload with an old letter does not spin');

  resetState();
  m.supabase = makeSupabase();
  m.timeouts.length = 0;
  m.clearedTimeouts.length = 0;
  window.matchMedia = (query) => ({ matches: query.includes('prefers-reduced-motion: reduce') });
  m.supabase.room = ROOM({
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'R',
      basta_rolled_at: new Date().toISOString(),
      basta_categories: FIXED_KEYS,
    },
  });
  const tree2 = m.screens['basta-game']({ animate: true });
  await settle();
  assert.equal(
    norm(textOf(byClass(tree2, 'basta-die-letter')[0])),
    'R',
    'reduced motion shows the final letter immediately',
  );
  assert.equal(byClass(tree2, 'basta-die-ticket')[0].getAttribute('data-state'), 'ready');
  assert.equal(m.timeouts.length, 0, 'reduced motion starts no pre-roll beat or cycling timer');
});

test('basta-game leaving mid-spin clears the animation timers', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'A',
      basta_rolled_at: '2026-01-01T10:00:00.000Z',
      basta_categories: FIXED_KEYS,
    },
  });
  const tree = m.screens['basta-game']();
  await settle();
  roomHandler()({
    eventType: 'UPDATE',
    new: ROOM({
      state: 'lobby',
      config: { game: 'basta', basta_mode: 'trad', basta_letter: 'S', basta_rolled_at: '2026-01-01T10:07:00.000Z' },
    }),
  });
  assert.equal(byClass(tree, 'basta-die-ticket')[0].getAttribute('data-state'), 'rolling');
  const beat = m.timeouts.shift();
  assert.ok(beat, 'pre-roll beat pending');
  beat.fn();
  const spinTimer = m.timeouts.at(-1);
  assert.ok(spinTimer, 'animation timer pending');
  const letterBefore = norm(textOf(byClass(tree, 'basta-die-letter')[0]));

  click(buttonWithText(tree, 'Salir de la sala')[0]);
  await settle();

  assert.ok(m.clearedTimeouts.includes(spinTimer.id), 'spin timer cleared on leaving');
  spinTimer.fn();
  assert.equal(norm(textOf(byClass(tree, 'basta-die-letter')[0])), letterBefore, 'stale tick is ignored');
});

test('basta-game leaving during the pre-roll beat clears the beat timer with no later letter change', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'A',
      basta_rolled_at: '2026-01-01T10:00:00.000Z',
      basta_categories: FIXED_KEYS,
    },
  });
  const tree = m.screens['basta-game']();
  await settle();
  roomHandler()({
    eventType: 'UPDATE',
    new: ROOM({
      state: 'lobby',
      config: {
        game: 'basta',
        basta_mode: 'trad',
        basta_letter: 'M',
        basta_rolled_at: '2026-01-01T10:07:00.000Z',
        basta_categories: FIXED_KEYS,
      },
    }),
  });
  const ticket = byClass(tree, 'basta-die-ticket')[0];
  const letter = byClass(tree, 'basta-die-letter')[0];
  assert.equal(ticket.getAttribute('data-state'), 'rolling');
  assert.equal(norm(textOf(letter)), 'A');
  assert.equal(m.timeouts.length, 1, 'only the pre-roll beat is pending');
  const beat = m.timeouts[0];

  click(buttonWithText(tree, 'Salir de la sala')[0]);
  await settle();

  assert.ok(m.clearedTimeouts.includes(beat.id), 'pre-roll beat timer cleared on leaving');
  assert.equal(m.timeouts.length, 1, 'leaving during the beat schedules no spin ticks');
  beat.fn();
  assert.equal(norm(textOf(letter)), 'A', 'stale beat callback never changes the letter');
  assert.equal(m.timeouts.length, 1, 'stale beat callback schedules no later ticks');
});

test('basta-game leaving the screen (back action and page leave) clears timers and subscriptions', async () => {
  m.supabase.room = ROOM({
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'A',
      basta_rolled_at: '2026-01-01T10:00:00.000Z',
      basta_categories: FIXED_KEYS,
    },
  });
  const tree = m.screens['basta-game']();
  await settle();

  const channel = m.supabase.channels[0];
  assert.ok(channel && !channel.unsubscribed, 'room subscription started');
  assert.ok(m.intervals.length >= 1, 'poll fallback timer started');
  const timerId = m.intervals[0].id;

  const back = buttonWithText(tree, 'Salir de la sala')[0];
  assert.ok(back, 'room exit action exists in the topbar');
  click(back);
  await settle();

  assert.equal(channel.unsubscribed, true, 'subscription cleaned on leaving');
  assert.ok(m.cleared.includes(timerId), 'poll timer cleaned on leaving');
  assert.equal(m.leaveCalls, 1, 'leaving the room removes the player');
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);

  // Page leave (Astro before-swap) also tears down a mounted game screen.
  m.goCalls.length = 0;
  m.intervals.length = 0;
  m.cleared.length = 0;
  m.pageLeave.length = 0;
  m.supabase = makeSupabase();
  m.supabase.room = ROOM({
    state: 'lobby',
    config: { game: 'basta', basta_mode: 'trad', basta_letter: 'B', basta_categories: FIXED_KEYS },
  });
  m.screens['basta-game']();
  await settle();
  const secondChannel = m.supabase.channels[0];
  const secondTimer = m.intervals[0].id;
  const callbacks = [...m.pageLeave];
  assert.ok(callbacks.length > 0, 'game screen registers a page-leave cleanup');
  for (const fn of callbacks) fn();
  assert.equal(secondChannel.unsubscribed, true, 'page leave unsubscribes');
  assert.ok(m.cleared.includes(secondTimer), 'page leave clears the poll timer');
});
