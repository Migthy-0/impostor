import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { CARD_WARNING } from '../src/shared/text-privacy.js';

/**
 * Focused Basta play-screen client tests (S1-S4): BASTA mark/unlock with
 * basta_unfinish, locked editing, serialized saves, 15s half-room deadline
 * countdown, both curtain closures and the hide-answers option.
 */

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
    type: '',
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
      else if (key === 'type') this.type = String(v);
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
    blur() { this.dispatchEvent({ type: 'blur' }); },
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
const buttonWithText = (root, label) =>
  findAll(root, (n) => n.tag === 'button' && textOf(n).includes(label));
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

function makeStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    snapshot() { return Object.fromEntries(store); },
    clear() { store.clear(); },
  };
}

function makeSupabase() {
  const client = {
    room: null,
    readError: null,
    rpcCalls: [],
    rpcHandlers: {},
    progress: [],
    channels: [],
    from(table) {
      const clone = (row) => (row
        ? { ...row, config: row.config && typeof row.config === 'object' ? { ...row.config } : row.config }
        : row);
      const resolve = async () => {
        if (table === 'rooms') {
          if (client.readError) return { data: null, error: client.readError };
          return { data: clone(client.room), error: null };
        }
        return { data: null, error: null };
      };
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        order() { return builder; },
        maybeSingle() { return resolve(); },
        single() { return resolve(); },
        then(onFulfilled, onRejected) { return resolve().then(onFulfilled, onRejected); },
      };
      return builder;
    },
    async rpc(name, args) {
      client.rpcCalls.push({ name, args });
      let result;
      if (typeof client.rpcHandlers[name] === 'function') {
        result = await client.rpcHandlers[name](args);
      } else if (name === 'basta_progress') {
        result = { data: client.progress, error: null };
      } else {
        result = { data: null, error: null };
      }
      if (result && !result.error && Array.isArray(client.progress)) {
        const own = client.progress.find((row) => row?.player_id === m.state.playerId);
        if (own && name === 'basta_answer' && args?.p_finished === true) own.finished = true;
        if (own && name === 'basta_unfinish') own.finished = false;
      }
      return result;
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
    notice: null,
  },
  supabase: makeSupabase(),
  el: makeEl,
  musicButton: () => makeEl('button', { class: 'music-btn', type: 'button', 'aria-label': 'Música' }),
  storage: makeStorage(),
};
globalThis.__bastaPlay = m;

const SUPABASE_SRC = `
const g = () => globalThis.__bastaPlay;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name);
`;
const UI_SRC = `
const g = () => globalThis.__bastaPlay;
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
const g = () => globalThis.__bastaPlay;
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
const g = () => globalThis.__bastaPlay;
export const icons = new Proxy({}, {
  get(_t, prop) { return (cls) => g().el('svg', { class: cls || 'ic', 'data-icon': prop }); },
});
export const CATEGORY_ICONS = {};
`;
const LIFECYCLE_SRC = `
const g = () => globalThis.__bastaPlay;
let seq = 1;
export function pageInterval(fn, ms) {
  const id = seq++;
  const entry = { id, fn, ms, cleared: false };
  g().intervals.push(entry);
  return id;
}
export function clearPageInterval(id) {
  g().cleared.push(id);
  const entry = g().intervals.find((it) => it.id === id);
  if (entry) entry.cleared = true;
}
export function pageTimeout(fn, ms) {
  const id = seq++;
  const entry = { id, fn, ms, cleared: false, ran: false };
  g().timeouts.push(entry);
  return id;
}
export function clearPageTimeout(id) {
  g().clearedTimeouts.push(id);
  const entry = g().timeouts.find((it) => it.id === id);
  if (entry) entry.cleared = true;
}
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
  if (url.endsWith('/src/games/basta/screens/play.css')) return 'export {};';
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
const baseWindow = {
  location: { href: '' },
  scrollTo() {},
  matchMedia: () => ({ matches: false }),
};
Object.defineProperty(globalThis, 'window', { value: baseWindow, configurable: true });
Object.defineProperty(globalThis, 'localStorage', {
  get() { return m.storage; },
  configurable: true,
});
let vibrateCalls = [];
Object.defineProperty(globalThis, 'navigator', {
  value: {
    vibrate(pattern) {
      vibrateCalls.push(pattern);
      return true;
    },
  },
  configurable: true,
});

await import('../src/games/basta/screens/play.js');

async function settle(rounds = 14) {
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
  m.state.notice = null;
}

const FIXED_KEYS = ['nombre', 'apellido', 'lugar', 'fruto', 'animal', 'cosa'];
const ROOM = (overrides = {}) => ({
  id: 'B4ST',
  host_id: 'u1',
  state: 'playing',
  config: {
    game: 'basta',
    basta_mode: 'trad',
    basta_letter: 'A',
    basta_categories: FIXED_KEYS,
    basta_rolled_at: '2026-01-01T10:00:00.000Z',
  },
  started_at: '2026-01-01T10:05:00.000Z',
  ...overrides,
});

const inputsOf = (tree) => findAll(tree, (n) => n.tag === 'input');
const fill = (input, value) => {
  input.value = value;
  input.dispatchEvent({ type: 'input' });
};
const runPendingTimeouts = () => {
  for (const entry of m.timeouts.filter((t) => !t.cleared && !t.ran)) {
    entry.ran = true;
    entry.fn();
  }
};
const channelOf = (table) => {
  for (const channel of m.supabase.channels) {
    const handler = channel.handlers.find((h) => h.filter?.table === table);
    if (handler) return { channel, handler };
  }
  return null;
};
const isCurtain = (n) => hasClass(n, 'basta-curtain');
const curtainOf = (tree) => byClass(tree, 'basta-curtain')[0];

beforeEach(() => {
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
  m.storage.clear();
  resetState();
  doc.activeElement = null;
  baseWindow.matchMedia = () => ({ matches: false });
  vibrateCalls = [];
});

test('S1: BASTA replaces Terminé, is available with empty answers, marks p_finished true and locks inputs', async () => {
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: false },
  ];
  const tree = m.screens['basta-play']();
  await settle();

  assert.equal(buttonWithText(tree, 'Terminé').length, 0, 'old Terminé button is gone');
  const basta = buttonWithText(tree, 'BASTA')[0];
  assert.ok(basta, 'BASTA button exists');
  assert.equal(basta.disabled, false, 'empty or incomplete sheet can still finish');
  assert.doesNotMatch(norm(textOf(tree)), /Falta \d+ categor/, 'no category gate blocks finishing');

  click(basta);
  await settle();
  const saves = m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer');
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0].args, {
    p_code: 'B4ST',
    p_answers: {
      nombre: '',
      apellido: '',
      lugar: '',
      fruto: '',
      animal: '',
      cosa: '',
    },
    p_finished: true,
  });
  assert.equal(buttonWithText(tree, 'BASTA')[0].getAttribute('data-marked'), 'true');
  assert.match(norm(textOf(tree)), /bloquead|Toca BASTA/i);
  assert.ok(inputsOf(tree).every((input) => input.disabled === true), 'all inputs lock after BASTA');
  assert.equal(
    m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer' && c.args.p_finished === false).length,
    0,
    'marking never sends a rejected false autosave',
  );
});

test('S1: pressing BASTA again calls basta_unfinish, keeps answers and re-enables editing', async () => {
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: false },
    { player_id: 'u3', finished: false },
  ];
  const tree = m.screens['basta-play']();
  await settle();

  const inputs = inputsOf(tree);
  fill(inputs[0], 'Ana');
  runPendingTimeouts();
  await settle();
  click(buttonWithText(tree, 'BASTA')[0]);
  await settle();
  assert.equal(buttonWithText(tree, 'BASTA')[0].getAttribute('data-marked'), 'true');
  assert.equal(inputs[0].disabled, true);

  // Editing while marked is ignored and never autosaves p_finished=false.
  fill(inputs[0], 'Intento');
  runPendingTimeouts();
  await settle();
  assert.equal(
    m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer' && c.args.p_finished === false).length,
    1,
    'only the save before marking was sent',
  );

  click(buttonWithText(tree, 'BASTA')[0]);
  await settle();
  const unfinishes = m.supabase.rpcCalls.filter((c) => c.name === 'basta_unfinish');
  assert.deepEqual(unfinishes, [{ name: 'basta_unfinish', args: { p_code: 'B4ST' } }]);
  assert.equal(buttonWithText(tree, 'BASTA')[0].getAttribute('data-marked'), 'false');
  assert.equal(inputs[0].disabled, false, 'inputs unlock after basta_unfinish');
  assert.equal(inputs[0].value, 'Ana', 'answers are retained after unlocking');
  assert.match(norm(textOf(tree)), /Puedes seguir editando/);

  fill(inputs[0], 'Andrea');
  runPendingTimeouts();
  await settle();
  const edits = m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer');
  assert.equal(edits.at(-1).args.p_finished, false, 'autosaves resume with p_finished false');
  assert.equal(edits.at(-1).args.p_answers.nombre, 'Andrea');
});

test('S1: saves are serialized across debounce, mark and unlock (no overlapping RPCs)', async () => {
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: false },
    { player_id: 'u3', finished: false },
  ];
  let active = 0;
  let maxActive = 0;
  const pending = [];
  m.supabase.rpcHandlers.basta_answer = () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    return new Promise((resolve) => {
      pending.push(() => {
        active -= 1;
        resolve({ data: null, error: null });
      });
    });
  };
  m.supabase.rpcHandlers.basta_unfinish = () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    return new Promise((resolve) => {
      pending.push(() => {
        active -= 1;
        resolve({ data: null, error: null });
      });
    });
  };
  const tree = m.screens['basta-play']();
  await settle();

  fill(inputsOf(tree)[0], 'Ana');
  runPendingTimeouts();
  click(buttonWithText(tree, 'BASTA')[0]);
  await settle();
  assert.equal(m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer').length, 1);
  assert.equal(pending.length, 1, 'mark waits for the in-flight autosave');
  pending.shift()();
  await settle();
  assert.equal(m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer').length, 2);
  assert.equal(pending.length, 1, 'mark starts only after the autosave finishes');
  pending.shift()();
  await settle();
  assert.equal(buttonWithText(tree, 'BASTA')[0].getAttribute('data-marked'), 'true');

  click(buttonWithText(tree, 'BASTA')[0]);
  await settle();
  assert.equal(m.supabase.rpcCalls.filter((c) => c.name === 'basta_unfinish').length, 1);
  assert.equal(pending.length, 1, 'unlock waits in the same queue');
  pending.shift()();
  await settle();
  assert.equal(maxActive, 1, 'never more than one save RPC in flight');
});

test('S1: reload restores the marked lock from basta_progress, keeps the draft and can unlock', async () => {
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: true },
    { player_id: 'u2', finished: true },
    { player_id: 'u3', finished: false },
  ];
  m.storage.setItem('basta:draft:B4ST:u1', JSON.stringify({ nombre: 'Ana' }));
  const tree = m.screens['basta-play']();
  await settle();

  assert.equal(buttonWithText(tree, 'BASTA')[0].getAttribute('data-marked'), 'true');
  assert.equal(inputsOf(tree)[0].value, 'Ana', 'draft answer is restored');
  assert.equal(inputsOf(tree)[0].disabled, true, 'reload cannot bypass the BASTA lock');
  assert.equal(m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer').length, 0);

  click(buttonWithText(tree, 'BASTA')[0]);
  await settle();
  assert.equal(m.supabase.rpcCalls.filter((c) => c.name === 'basta_unfinish').length, 1);
  assert.equal(inputsOf(tree)[0].disabled, false);
  assert.equal(inputsOf(tree)[0].value, 'Ana');
});

test('S2: odd rooms show the server 15s deadline at ceil(N/2) finished players', async () => {
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: false },
    { player_id: 'u3', finished: false },
  ];
  m.supabase.rpcHandlers.basta_progress = async () => {
    const finished = m.supabase.progress.filter((r) => r.finished).length;
    if (finished >= Math.ceil(m.supabase.progress.length / 2)
      && !m.supabase.room.config.basta_deadline) {
      m.supabase.room = ROOM({
        config: {
          ...m.supabase.room.config,
          basta_deadline: new Date(Date.now() + 15000).toISOString(),
        },
      });
    }
    return { data: m.supabase.progress, error: null };
  };
  const tree = m.screens['basta-play']();
  await settle();
  const timer = byClass(tree, 'basta-play-timer')[0];
  assert.ok(timer, 'timer element exists');
  assert.equal(timer.hidden, true, 'timer waits for half the room');

  m.supabase.progress = [
    { player_id: 'u1', finished: true },
    { player_id: 'u2', finished: true },
    { player_id: 'u3', finished: false },
  ];
  channelOf('basta_answers').handler.cb({ eventType: 'UPDATE', new: {} });
  await settle();
  assert.equal(timer.hidden, false, '2 of 3 (ceil 1.5) shows the server countdown');
  assert.match(norm(textOf(timer)), /1[45]s/);
  assert.match(timer.getAttribute('aria-label'), /Tiempo restante: 1[45] segundos/);
});

test('S2: config basta_deadline drives the reload countdown and marks the last 5s urgent', async () => {
  const soon = new Date(Date.now() + 4000).toISOString();
  m.supabase.room = ROOM({
    config: {
      ...ROOM().config,
      basta_deadline: soon,
    },
  });
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: true },
  ];
  const tree = m.screens['basta-play']();
  await settle();
  const timer = byClass(tree, 'basta-play-timer')[0];
  assert.equal(timer.hidden, false);
  assert.match(norm(textOf(timer)), /[345]s/);
  assert.equal(hasClass(timer, 'urgent'), true, 'last 5 seconds are urgent');
  assert.equal(timer.getAttribute('data-urgent'), 'true');
  assert.equal(byClass(tree, 'basta-play-letter')[0].textContent, 'A');
});

test('S3: hide answers masks the inputs and toggles back without losing answers', async () => {
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: false },
  ];
  const tree = m.screens['basta-play']();
  await settle();
  fill(inputsOf(tree)[0], 'Ana');

  const toggle = buttonWithText(tree, 'Ocultar respuestas')[0];
  assert.ok(toggle, 'hide answers option exists');
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  click(toggle);
  assert.equal(inputsOf(tree)[0].type, 'password', 'answers are masked');
  assert.equal(inputsOf(tree)[0].value, 'Ana', 'answer value is preserved');
  assert.equal(byClass(tree, 'basta-play-sheet')[0].getAttribute('data-answers-hidden'), 'true');
  assert.ok(buttonWithText(tree, 'Mostrar respuestas')[0]);

  click(buttonWithText(tree, 'Mostrar respuestas')[0]);
  assert.equal(inputsOf(tree)[0].type, 'text');
  assert.equal(inputsOf(tree)[0].value, 'Ana');
  assert.ok(buttonWithText(tree, 'Ocultar respuestas')[0]);
});

test('S4: realistic deadline expiry calls basta_progress to close the room before the curtain (no other clients)', async () => {
  m.supabase.room = ROOM({
    config: {
      ...ROOM().config,
      basta_deadline: new Date(Date.now() - 1000).toISOString(),
    },
  });
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: true },
  ];
  m.supabase.rpcHandlers.basta_progress = async () => {
    // Only basta_progress transitions playing -> result when the deadline expires.
    m.supabase.room = { ...m.supabase.room, state: 'result' };
    return { data: m.supabase.progress, error: null };
  };
  const tree = m.screens['basta-play']();
  await settle();

  assert.ok(
    m.supabase.rpcCalls.some((c) => c.name === 'basta_progress'),
    'expiry asks the server RPC to close the room',
  );
  assert.equal(m.supabase.room.state, 'result', 'server transitioned the room before routing');
  const curtain = curtainOf(tree);
  assert.ok(curtain, 'curtain exists');
  assert.equal(curtain.hidden, false, 'confirmed expiry shows the curtain');
  assert.equal(norm(textOf(curtain)), '¡TIEMPO TERMINADO!');
  assert.ok(inputsOf(tree).every((input) => input.disabled === true), 'editing is locked on expiry');
  assert.equal(buttonWithText(tree, 'BASTA')[0].disabled, true);
  assert.ok(vibrateCalls.length >= 1, 'vibration fired where supported');
  assert.deepEqual(m.goCalls, [], 'curtain plays before routing');

  // Room state changes cannot bypass the curtain already closing.
  channelOf('rooms').handler.cb({
    eventType: 'UPDATE',
    new: ROOM({ state: 'lobby' }),
  });
  await settle();
  assert.deepEqual(m.goCalls, [], 'no route bypass while the curtain is closing');

  runPendingTimeouts();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-result', params: {} }]);
});

test('S2/S4: expiry recovers via polling when the server is still playing, clock-skewed or errors', async () => {
  const past = new Date(Date.now() - 1000).toISOString();
  const future = new Date(Date.now() + 12000).toISOString();
  m.supabase.room = ROOM({
    config: { ...ROOM().config, basta_deadline: past },
  });
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: false },
  ];
  let attempts = 0;
  m.supabase.rpcHandlers.basta_progress = async () => {
    attempts += 1;
    if (attempts === 1) return { data: null, error: { message: 'Failed to fetch' } };
    if (attempts === 2) {
      // Server still playing: fresh authoritative deadline is actually future.
      m.supabase.room = ROOM({
        config: { ...ROOM().config, basta_deadline: future },
      });
      return { data: m.supabase.progress, error: null };
    }
    m.supabase.room = { ...m.supabase.room, state: 'result' };
    return { data: m.supabase.progress, error: null };
  };
  const tree = m.screens['basta-play']();
  await settle();

  assert.equal(curtainOf(tree).hidden, true, 'an error keeps the player playing');
  assert.deepEqual(m.goCalls, [], 'an error never routes to result');
  const poll = m.intervals.find((it) => it.ms === 5000 && !it.cleared);
  assert.ok(poll, 'polling stays alive to retry expiry');

  poll.fn();
  await settle();
  assert.equal(curtainOf(tree).hidden, true, 'clock skew / still playing never shows the curtain');
  assert.deepEqual(m.goCalls, [], 'still playing never routes');
  const timer = byClass(tree, 'basta-play-timer')[0];
  assert.equal(timer.hidden, false, 'fresh server deadline resumes the counter');
  assert.match(norm(textOf(timer)), /1[12]s/);
  assert.ok(m.intervals.some((it) => it.ms === 5000 && !it.cleared), 'polling stays alive');

  poll.fn();
  await settle();
  assert.equal(curtainOf(tree).hidden, false, 'a later poll confirms the result and shows the curtain');
  runPendingTimeouts();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-result', params: {} }]);
});

test('S1/S2/S4: restores authoritative rows and never infers all-finished or countdown from locally patched rows', async () => {
  m.supabase.room = ROOM();
  const progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: true },
  ];
  m.supabase.progress = progress;
  m.supabase.rpcHandlers.basta_answer = async ({ p_finished }) => {
    if (p_finished) progress[1].finished = false; // other player unmarked meanwhile
    return { data: null, error: null };
  };
  const tree = m.screens['basta-play']();
  await settle();

  assert.equal(
    byClass(tree, 'basta-play-timer')[0].hidden,
    true,
    'no countdown is inferred from progress rows without a server deadline',
  );
  click(buttonWithText(tree, 'BASTA')[0]);
  await settle();
  assert.equal(curtainOf(tree).hidden, true, 'fresh rows show the other player unmarked, not all finished');
  assert.deepEqual(m.goCalls, []);
  assert.match(norm(textOf(tree)), /1 de 2 ya terminaron/);
  assert.equal(byClass(tree, 'basta-play-timer')[0].hidden, true);
});

test('S4: all players finished closes immediately with the same curtain and routes to result', async () => {
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: true },
    { player_id: 'u2', finished: true },
  ];
  const tree = m.screens['basta-play']();
  await settle();

  const curtain = curtainOf(tree);
  assert.equal(curtain.hidden, false, 'all finished closes the round immediately');
  assert.equal(norm(textOf(curtain)), '¡TIEMPO TERMINADO!');
  assert.ok(vibrateCalls.length >= 1);
  assert.deepEqual(m.goCalls, [], 'curtain plays before result');
  runPendingTimeouts();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-result', params: {} }]);
});

test('S4: room flipping to result also shows the curtain before routing', async () => {
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: false },
    { player_id: 'u3', finished: false },
  ];
  const tree = m.screens['basta-play']();
  await settle();
  assert.equal(curtainOf(tree).hidden, true, 'curtain starts hidden');

  channelOf('rooms').handler.cb({
    eventType: 'UPDATE',
    new: ROOM({ state: 'result' }),
  });
  await settle();
  assert.equal(curtainOf(tree).hidden, false);
  assert.equal(norm(textOf(curtainOf(tree))), '¡TIEMPO TERMINADO!');
  assert.deepEqual(m.goCalls, []);
  runPendingTimeouts();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-result', params: {} }]);
});

test('S1/S4: server deadline errors close via basta_progress, and a blocked-mark rejection locks edits', async () => {
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: false },
    { player_id: 'u3', finished: false },
  ];
  m.supabase.rpcHandlers.basta_answer = async () => ({
    data: null,
    error: { message: 'El tiempo de la ronda terminó' },
  });
  m.supabase.rpcHandlers.basta_progress = async () => {
    m.supabase.room = { ...m.supabase.room, state: 'result' };
    return { data: m.supabase.progress, error: null };
  };
  const tree = m.screens['basta-play']();
  await settle();
  fill(inputsOf(tree)[0], 'Ana');
  runPendingTimeouts();
  await settle();
  assert.ok(m.supabase.rpcCalls.some((c) => c.name === 'basta_progress'));
  assert.equal(curtainOf(tree).hidden, false, 'expired server deadline shows the curtain after confirmation');
  runPendingTimeouts();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-result', params: {} }]);

  resetState();
  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: false },
    { player_id: 'u3', finished: false },
  ];
  m.supabase.rpcHandlers.basta_answer = async () => ({
    data: null,
    error: { message: 'Ya marcaste basta: la hoja está bloqueada' },
  });
  m.timeouts.length = 0;
  m.clearedTimeouts.length = 0;
  const lockedTree = m.screens['basta-play']();
  await settle();
  fill(inputsOf(lockedTree)[0], 'Ana');
  runPendingTimeouts();
  await settle();
  assert.equal(buttonWithText(lockedTree, 'BASTA')[0].getAttribute('data-marked'), 'true');
  assert.ok(inputsOf(lockedTree).every((input) => input.disabled === true));
});

test('S4: reduced motion holds the static title legibly before routing', async () => {
  baseWindow.matchMedia = (query) => ({ matches: query.includes('prefers-reduced-motion: reduce') });
  m.supabase.room = ROOM({ state: 'result' });
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: false },
  ];
  const tree = m.screens['basta-play']();
  await settle();

  assert.equal(curtainOf(tree).hidden, false);
  assert.equal(norm(textOf(curtainOf(tree))), '¡TIEMPO TERMINADO!');
  assert.equal(m.timeouts.length, 1, 'reduced motion holds the static title with one timer');
  assert.equal(m.timeouts[0].ms, 1500, 'the hold lasts the full curtain duration');
  assert.deepEqual(m.goCalls, [], 'the title stays on screen before routing');
  runPendingTimeouts();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-result', params: {} }]);
});

test('S4: leaving while the curtain is closing cancels timers, channel and pending route', async () => {
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: false },
  ];
  const tree = m.screens['basta-play']();
  await settle();
  const channel = m.supabase.channels[0];
  const poll = m.intervals[0];

  channelOf('rooms').handler.cb({
    eventType: 'UPDATE',
    new: ROOM({ state: 'result' }),
  });
  await settle();
  assert.equal(curtainOf(tree).hidden, false);
  const curtainTimer = m.timeouts.find((t) => !t.cleared && t.ms >= 1000);
  assert.ok(curtainTimer, 'curtain animation timer scheduled');
  assert.ok(m.cleared.includes(poll.id), 'poll timer stopped while curtain closes');

  click(buttonWithText(tree, 'Salir de la sala')[0]);
  await settle();
  assert.ok(m.clearedTimeouts.includes(curtainTimer.id), 'curtain timer cleared on leaving');
  assert.equal(channel.unsubscribed, true);
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }], 'curtain timer cannot route after leaving');
  curtainTimer.fn();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }], 'stale curtain callback is ignored');
});

test('S1/S2: answer inputs request plain text and block card-like values before drafts or saves', async () => {
  const card = '0000 0000 0000 0000';
  const digits = '000000000000';
  m.supabase.room = ROOM();
  const tree = m.screens['basta-play']();
  await settle();
  const inputs = inputsOf(tree);
  for (const input of inputs) {
    assert.equal(input.getAttribute('type'), 'text');
    assert.equal(input.getAttribute('inputmode'), 'text');
    assert.equal(input.getAttribute('autocomplete'), 'off');
  }

  fill(inputs[0], 'Ale123');
  runPendingTimeouts();
  await settle();
  let saves = m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer');
  assert.equal(saves.at(-1).args.p_answers.nombre, 'Ale123');

  let prevented = false;
  inputs[0].dispatchEvent({
    type: 'paste',
    clipboardData: { getData: () => card },
    preventDefault() { prevented = true; },
  });
  assert.equal(prevented, true, 'card-like paste is prevented before insertion');
  assert.equal(inputs[0].value, 'Ale123');
  assert.match(norm(textOf(tree)), new RegExp(CARD_WARNING));
  assert.doesNotMatch(norm(textOf(tree)), /0000/);

  fill(inputs[0], card);
  assert.equal(inputs[0].value, 'Ale123', 'valid prior answer survives a rejected card value');
  fill(inputs[0], digits);
  assert.equal(inputs[0].value, 'Ale123', '12-digit truncated card shape is also rejected');

  fill(inputs[1], 'Jugador99');
  fill(inputs[2], 'Migthy-0');
  fill(inputs[3], card);
  assert.equal(inputs[3].value, '', 'empty field stays empty after a card-like value');
  runPendingTimeouts();
  await settle();

  inputs[0].value = card;
  inputs[0].dispatchEvent({ type: 'blur' });
  assert.equal(inputs[0].value, 'Ale123', 'blur reverts card-like autofill');

  inputs[1].value = card;
  click(buttonWithText(tree, 'BASTA')[0]);
  await settle();
  assert.equal(inputs[1].value, 'Jugador99', 'finish reverts card-like autofill');
  const draftText = Object.values(m.storage.snapshot()).join(' ');
  const rpcText = JSON.stringify(m.supabase.rpcCalls);
  assert.doesNotMatch(draftText, /0000/);
  assert.doesNotMatch(rpcText, /0000/);
  saves = m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer');
  assert.equal(saves.at(-1).args.p_answers.nombre, 'Ale123');
  assert.equal(saves.at(-1).args.p_answers.apellido, 'Jugador99');
  assert.equal(saves.at(-1).args.p_answers.lugar, 'Migthy-0');
  assert.equal(saves.at(-1).args.p_answers.fruto, '');
});

test('S2: restored drafts drop card-like answers while keeping valid ones', async () => {
  const card = '0000 0000 0000 0000';
  m.supabase.room = ROOM();
  m.storage.setItem('basta:draft:B4ST:u1', JSON.stringify({
    nombre: card,
    apellido: 'Pérez',
    lugar: '000000000000',
    fruto: 'Fruta',
  }));
  const tree = m.screens['basta-play']();
  await settle();
  const inputs = inputsOf(tree);
  assert.equal(inputs[0].value, '', 'card-like draft is not restored');
  assert.equal(inputs[1].value, 'Pérez', 'valid draft stays');
  assert.equal(inputs[2].value, '', 'truncated card draft is not restored');
  assert.equal(inputs[3].value, 'Fruta');
  assert.doesNotMatch(norm(textOf(tree)), /0000/);
  assert.equal(JSON.parse(m.storage.getItem('basta:draft:B4ST:u1')).nombre, card, 'reading a draft does not rewrite storage');

  click(buttonWithText(tree, 'BASTA')[0]);
  await settle();
  const saves = m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer');
  assert.deepEqual(saves.at(-1).args.p_answers, {
    nombre: '',
    apellido: 'Pérez',
    lugar: '',
    fruto: 'Fruta',
    animal: '',
    cosa: '',
  });
});

test('CSS and curtain assets define metallic reduced-motion-safe styles', () => {
  const playCss = readFileSync(
    new URL('../src/games/basta/screens/play.css', import.meta.url),
    'utf8',
  );
  const curtainSrc = readFileSync(
    new URL('../src/games/basta/screens/curtain.js', import.meta.url),
    'utf8',
  );
  assert.match(playCss, /\.basta-curtain\s*\{/);
  assert.match(playCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(playCss, /\.basta-play-timer\.urgent/);
  assert.match(curtainSrc, /¡TIEMPO TERMINADO!/);
  assert.match(curtainSrc, /vibrate/i, 'curtain vibration is wired where supported');
  assert.match(curtainSrc, /AudioContext/, 'curtain metallic sound is wired where supported');
});
