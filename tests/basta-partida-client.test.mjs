import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { CARD_WARNING } from '../src/shared/text-privacy.js';

/**
 * Mounts the real Basta online round screens (basta-play + basta-result) in
 * Node with a fake DOM, fake Supabase and mocked shared modules. Covers the
 * answer sheet, draft/debounced saving, «Terminé», progress, result points
 * table and room routing/cleanup (S3, S4, S6).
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
    blur() {
      this.dispatchEvent({ type: 'blur' });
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

/** Every user-facing string in the tree: text nodes plus attribute values (aria labels, titles…). */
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

function assertNoHost(root) {
  assert.doesNotMatch(renderedStrings(root), /host/i, 'the word host must never reach the UI');
}

// ---- fake localStorage -----------------------------------------------------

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

// ---- fake Supabase ---------------------------------------------------------

function makeSupabase() {
  const client = {
    room: null,
    readError: null,
    rpcCalls: [],
    rpcHandlers: {},
    progress: [],
    scores: [],
    channels: [],
    from(table) {
      const q = { table, select: null, filters: [] };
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
        select(cols) { q.select = cols; return builder; },
        eq(col, val) { q.filters.push([col, val]); return builder; },
        order() { return builder; },
        maybeSingle() { return resolve(); },
        single() { return resolve(); },
        then(onFulfilled, onRejected) {
          return resolve().then(onFulfilled, onRejected);
        },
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
      } else if (name === 'basta_scores') {
        result = { data: client.scores, error: null };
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
    notice: null,
  },
  supabase: makeSupabase(),
  el: makeEl,
  musicButton: () => makeEl('button', { class: 'music-btn', type: 'button', 'aria-label': 'Música' }),
  storage: makeStorage(),
};
globalThis.__bastaPartida = m;

const SUPABASE_SRC = `
const g = () => globalThis.__bastaPartida;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name);
`;
const UI_SRC = `
const g = () => globalThis.__bastaPartida;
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
const g = () => globalThis.__bastaPartida;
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
const g = () => globalThis.__bastaPartida;
export const icons = new Proxy({}, {
  get(_t, prop) { return (cls) => g().el('svg', { class: cls || 'ic', 'data-icon': prop }); },
});
export const CATEGORY_ICONS = {};
`;
const LIFECYCLE_SRC = `
const g = () => globalThis.__bastaPartida;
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
  if (url.endsWith('/src/games/basta/screens/result.css')) return 'export {};';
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
Object.defineProperty(globalThis, 'localStorage', {
  get() { return m.storage; },
  configurable: true,
});

await import('../src/games/basta/screens/play.js');
await import('../src/games/basta/screens/result.js');

async function settle(rounds = 12) {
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
const FIXED_LABELS = ['Nombre', 'Apellido', 'Lugar', 'Flor o fruto', 'Animal', 'Cosa'];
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
const rowByField = (tree, key) =>
  findAll(tree, (n) => n.getAttribute?.('data-field') === key)[0];
const fill = (input, value) => {
  input.value = value;
  input.dispatchEvent({ type: 'input' });
};

function runTimeouts() {
  const pending = m.timeouts.filter((t) => !t.cleared && !t.ran);
  for (const entry of pending) {
    entry.ran = true;
    entry.fn();
  }
}

function channelOf(table) {
  for (const channel of m.supabase.channels) {
    const handler = channel.handlers.find((h) => h.filter?.table === table);
    if (handler) return { channel, handler };
  }
  return null;
}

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
});

// ---- basta-play ------------------------------------------------------------

test('basta-play renders the letter, mode, one labelled input per category and an always-available BASTA', async () => {
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: true },
  ];
  const tree = m.screens['basta-play']();
  await settle();

  assert.equal(tree.getAttribute('data-game'), 'basta');
  assert.ok(hasClass(tree, 'basta-play-screen'), 'root exposes the play screen scope');
  assert.equal(norm(textOf(byClass(tree, 'basta-play-letter')[0])), 'A');
  assert.match(norm(textOf(tree)), /Basta clásico/);

  const inputs = inputsOf(tree);
  assert.equal(inputs.length, 6, 'one input per round category');
  inputs.forEach((input, index) => {
    assert.equal(input.getAttribute('maxlength'), '60');
    const label = byClass(rowByField(tree, FIXED_KEYS[index]), 'basta-cat')[0];
    assert.match(norm(textOf(label)), new RegExp(FIXED_LABELS[index]));
    assert.equal(label.getAttribute('for'), input.id);
  });

  assert.equal(buttonWithText(tree, 'Terminé').length, 0, 'old Terminé button is gone');
  const finish = buttonWithText(tree, 'BASTA')[0];
  assert.ok(finish, 'BASTA button exists');
  assert.equal(finish.disabled, false, 'BASTA is available even with an empty sheet');
  assert.doesNotMatch(norm(textOf(tree)), /Falta \d+ categor/, 'no missing-category gate blocks finishing');
  assert.match(norm(textOf(tree)), /1 de 2 ya terminaron/, 'progress line reports finished players');
  assert.equal(m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer').length, 0);
});

test('basta-play shows a calm live hint when a filled answer does not start with the round letter', async () => {
  m.supabase.room = ROOM();
  const tree = m.screens['basta-play']();
  await settle();

  const input = inputsOf(tree)[0];
  const row = rowByField(tree, 'nombre');
  const hint = byClass(row, 'basta-hint')[0];
  assert.equal(hint.hidden, true, 'empty answer has no hint');

  fill(input, 'perro');
  assert.equal(hint.hidden, false, 'wrong letter shows the calm hint');
  assert.match(norm(textOf(hint)), /Debe empezar con A/);
  assert.doesNotMatch(norm(textOf(tree)), /error/i, 'hint is never an error message');

  fill(input, 'árbol');
  assert.equal(hint.hidden, true, 'accents and lowercase still count as starting with A');
  fill(input, '  avión ');
  assert.equal(hint.hidden, true, 'outer spaces are ignored');
});

test('S1/S2: basta-play requests text, blocks card-like paste/beforeinput and drops card drafts without echo', async () => {
  m.supabase.room = ROOM();
  m.storage.setItem('basta:draft:B4ST:u1', JSON.stringify({
    nombre: '0000 0000 0000 0000',
    apellido: 'Jugador99',
  }));
  const tree = m.screens['basta-play']();
  await settle();
  const inputs = inputsOf(tree);
  for (const input of inputs) {
    assert.equal(input.getAttribute('type'), 'text');
    assert.equal(input.getAttribute('inputmode'), 'text');
    assert.equal(input.getAttribute('autocomplete'), 'off');
  }
  assert.equal(inputs[0].value, '');
  assert.equal(inputs[1].value, 'Jugador99');
  assert.doesNotMatch(renderedStrings(tree), /0000/);

  const input = inputs[0];
  fill(input, 'Migthy-0');
  let prevented = 0;
  for (const type of ['paste', 'beforeinput']) {
    const event = { type, preventDefault() { prevented += 1; } };
    if (type === 'paste') event.clipboardData = { getData: () => '0000-0000-0000-0000' };
    else event.data = '0000-0000-0000-0000';
    input.dispatchEvent(event);
  }
  assert.equal(prevented, 2);
  assert.equal(input.value, 'Migthy-0');
  assert.match(renderedStrings(tree), new RegExp(CARD_WARNING));
  assert.doesNotMatch(renderedStrings(tree), /0000/);

  runTimeouts();
  await settle();
  const saves = m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer');
  const last = saves.at(-1);
  assert.equal(last.args.p_answers.nombre, 'Migthy-0');
  assert.equal(last.args.p_answers.apellido, 'Jugador99');
  assert.doesNotMatch(JSON.stringify(m.storage.snapshot()), /0000/);
  assert.doesNotMatch(JSON.stringify(m.supabase.rpcCalls), /0000/);
});

test('basta-play debounces saves, flushes on blur, keeps a local draft and restores it after reload', async () => {
  m.supabase.room = ROOM();
  const tree = m.screens['basta-play']();
  await settle();

  const inputs = inputsOf(tree);
  fill(inputs[0], 'Ana');
  assert.equal(m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer').length, 0, 'typing waits for the debounce');
  const debounce = m.timeouts.find((t) => !t.cleared && t.ms >= 500);
  assert.ok(debounce, 'debounced save timer is scheduled');
  runTimeouts();
  await settle();

  let saves = m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer');
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0], {
    name: 'basta_answer',
    args: {
      p_code: 'B4ST',
      p_answers: {
        nombre: 'Ana',
        apellido: '',
        lugar: '',
        fruto: '',
        animal: '',
        cosa: '',
      },
      p_finished: false,
    },
  });

  fill(inputs[1], 'Pérez');
  inputs[1].dispatchEvent({ type: 'blur' });
  await settle();
  saves = m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer');
  assert.equal(saves.length, 2, 'blur saves immediately');
  assert.equal(saves[1].args.p_answers.apellido, 'Pérez');
  assert.equal(saves[1].args.p_finished, false);

  const draftKeys = Object.keys(m.storage.snapshot());
  assert.ok(draftKeys.some((k) => k.includes('B4ST') && k.includes('u1')), 'draft key names room + player');
  const savedTree = m.storage.snapshot()[draftKeys[0]];
  assert.match(savedTree, /Ana/);

  // Reload mid-round: a new mount restores this phone's answers.
  resetState();
  m.supabase = makeSupabase();
  m.supabase.room = ROOM();
  const restored = m.screens['basta-play']();
  await settle();
  assert.equal(inputsOf(restored)[0].value, 'Ana');
  assert.equal(inputsOf(restored)[1].value, 'Pérez');
});

test('basta-play BASTA marks without filling every category, locks editing and pressing it again unlocks via basta_unfinish', async () => {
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
  runTimeouts();
  await settle();
  const finish = buttonWithText(tree, 'BASTA')[0];
  assert.equal(finish.disabled, false, 'BASTA works with missing categories');

  click(finish);
  await settle();
  let saves = m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer');
  assert.equal(saves.length, 2, 'the debounced edit plus the mark');
  assert.equal(saves.at(-1).args.p_finished, true);
  assert.equal(saves.at(-1).args.p_answers.nombre, 'Ana');
  assert.equal(buttonWithText(tree, 'BASTA')[0].getAttribute('data-marked'), 'true');
  assert.ok(inputs.every((input) => input.disabled === true), 'editing is locked once marked');
  assert.match(norm(textOf(tree)), /bloquead/i);
  assert.match(norm(textOf(tree)), /1 de 3 ya terminaron/, 'own mark shows in progress');

  // Editing while marked is ignored and never sends p_finished false.
  fill(inputs[0], 'Intento');
  runTimeouts();
  await settle();
  saves = m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer');
  assert.equal(saves.length, 2, 'no autosave while marked');
  assert.equal(inputs[0].value, 'Ana');

  click(buttonWithText(tree, 'BASTA')[0]);
  await settle();
  assert.deepEqual(
    m.supabase.rpcCalls.filter((c) => c.name === 'basta_unfinish'),
    [{ name: 'basta_unfinish', args: { p_code: 'B4ST' } }],
  );
  assert.equal(buttonWithText(tree, 'BASTA')[0].getAttribute('data-marked'), 'false');
  assert.ok(inputs.every((input) => input.disabled === false), 'inputs unlock after basta_unfinish');
  assert.equal(inputs[0].value, 'Ana', 'answers are retained after unlocking');

  fill(inputs[0], 'Andrea');
  runTimeouts();
  await settle();
  saves = m.supabase.rpcCalls.filter((c) => c.name === 'basta_answer');
  assert.equal(saves.at(-1).args.p_finished, false, 'autosaves resume with p_finished false');
  assert.equal(saves.at(-1).args.p_answers.nombre, 'Andrea');
  assert.equal(buttonWithText(tree, 'BASTA')[0].getAttribute('data-marked'), 'false');
});

test('basta-play progress updates live through realtime and polling', async () => {
  m.supabase.room = ROOM();
  m.supabase.progress = [
    { player_id: 'u1', finished: false },
    { player_id: 'u2', finished: true },
    { player_id: 'u3', finished: false },
  ];
  const tree = m.screens['basta-play']();
  await settle();
  assert.match(norm(textOf(tree)), /1 de 3 ya terminaron/);

  const answersSub = channelOf('basta_answers');
  assert.ok(answersSub, 'play subscribes to answer progress changes');
  m.supabase.progress = [
    { player_id: 'u1', finished: true },
    { player_id: 'u2', finished: true },
    { player_id: 'u3', finished: false },
  ];
  answersSub.handler.cb({ eventType: 'UPDATE', new: {} });
  await settle();
  assert.match(norm(textOf(tree)), /2 de 3 ya terminaron/);

  const interval = m.intervals.find((it) => !it.cleared);
  assert.ok(interval, 'poll timer exists');
  m.supabase.progress = [
    { player_id: 'u1', finished: true },
    { player_id: 'u2', finished: false },
    { player_id: 'u3', finished: false },
  ];
  interval.fn();
  await settle();
  assert.match(norm(textOf(tree)), /1 de 3 ya terminaron/, 'poll refreshes the progress line');
});

test('basta-play routes to basta-result when the room flips to result and cleans up timers and channels', async () => {
  m.supabase.room = ROOM();
  const tree = m.screens['basta-play']();
  await settle();
  fill(inputsOf(tree)[0], 'Ana');
  const pendingTimeout = m.timeouts.find((t) => !t.cleared);
  const channel = m.supabase.channels[0];
  const interval = m.intervals.find((it) => !it.cleared);
  assert.ok(pendingTimeout && channel && interval);

  const roomsSub = channelOf('rooms');
  assert.ok(roomsSub, 'play follows the room row');
  roomsSub.handler.cb({
    eventType: 'UPDATE',
    new: ROOM({ state: 'result' }),
  });
  await settle();
  assert.deepEqual(m.goCalls, [], 'curtain plays before routing to result');
  assert.equal(byClass(tree, 'basta-curtain')[0].hidden, false);
  assert.equal(norm(textOf(byClass(tree, 'basta-curtain')[0])), '¡TIEMPO TERMINADO!');
  assert.ok(m.cleared.includes(interval.id), 'poll interval cleaned when the curtain closes');
  assert.ok(m.clearedTimeouts.includes(pendingTimeout.id), 'pending debounce cleaned when the curtain closes');

  runTimeouts();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-result', params: {} }]);
  assert.equal(channel.unsubscribed, true, 'subscription cleaned on routing');
});

test('basta-play save errors stay calm and keep the draft; an ended game routes to result', async () => {
  m.supabase.room = ROOM();
  m.supabase.rpcHandlers.basta_answer = async () => ({
    data: null,
    error: { message: 'duplicate key value violates unique constraint (SQLSTATE 23505)' },
  });
  const tree = m.screens['basta-play']();
  await settle();
  const input = inputsOf(tree)[0];
  fill(input, 'Ana');
  runTimeouts();
  await settle();

  const copy = norm(textOf(tree));
  assert.match(copy, /No se pudo guardar/, 'calm save message shown');
  assert.doesNotMatch(copy, /SQLSTATE|23505|duplicate key/i, 'raw server text never reaches the user');
  assert.equal(input.value, 'Ana', 'typed answer stays on screen');
  const draft = Object.values(m.storage.snapshot()).join(' ');
  assert.match(draft, /Ana/, 'draft is not lost after a failed save');

  m.supabase.room = ROOM({ state: 'result' });
  m.supabase.rpcHandlers.basta_answer = async () => ({
    data: null,
    error: { message: 'La partida ya terminó' },
  });
  fill(inputsOf(tree)[1], 'Pérez');
  runTimeouts();
  await settle();
  assert.equal(byClass(tree, 'basta-curtain')[0].hidden, false);
  runTimeouts();
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-result', params: {} }]);
});

// ---- server clock sync -----------------------------------------------------

function withFakeClock(startAt, run) {
  const realNow = Date.now;
  const clock = { now: startAt };
  Date.now = () => clock.now;
  return Promise.resolve(run(clock)).finally(() => {
    Date.now = realNow;
  });
}

function roomWithDeadline(deadline) {
  return ROOM({
    config: {
      ...ROOM().config,
      basta_deadline: new Date(deadline).toISOString(),
    },
  });
}

test('clock sync: server_now corrects a phone clock that is 1s behind (S1)', async () => {
  await withFakeClock(100_000, async () => {
    // Phone local clock reads 100000; the server clock is 1s ahead (101000).
    // The deadline is 5s ahead on the server clock (106000).
    m.supabase.room = roomWithDeadline(106_000);
    m.supabase.rpcHandlers.basta_progress = async () => ({
      data: [
        {
          player_id: 'u1',
          finished: false,
          server_now: new Date(101_000).toISOString(),
        },
      ],
      error: null,
    });
    const tree = m.screens['basta-play']();
    await settle();

    const timer = byClass(tree, 'basta-play-timer')[0];
    assert.equal(timer.hidden, false);
    assert.match(norm(textOf(timer)), /\b5s\b/, 'shows the server 5s, not the phone 6s');
    assert.equal(timer.getAttribute('aria-label'), 'Tiempo restante: 5 segundos');
  });
});

test('clock sync: estimates the server clock from the request midpoint, not the response end', async () => {
  await withFakeClock(100_000, async (clock) => {
    // 400ms request. The server sample corresponds to midpoint 100200 on the
    // phone clock at server offset +1000 => server_now 101200. The deadline
    // is 4s after the estimated server time at the response (101400).
    m.supabase.room = roomWithDeadline(105_400);
    m.supabase.rpcHandlers.basta_progress = async () => {
      clock.now = 100_400;
      return {
        data: [
          {
            player_id: 'u1',
            finished: false,
            server_now: new Date(101_200).toISOString(),
          },
        ],
        error: null,
      };
    };
    const tree = m.screens['basta-play']();
    await settle();

    const timer = byClass(tree, 'basta-play-timer')[0];
    assert.equal(timer.getAttribute('aria-label'), 'Tiempo restante: 4 segundos');
  });
});

test('clock sync: countdown ticks are scheduled near second boundaries', async () => {
  await withFakeClock(100_000, async (clock) => {
    m.supabase.room = roomWithDeadline(105_300);
    m.supabase.rpcHandlers.basta_progress = async () => ({
      data: [
        {
          player_id: 'u1',
          finished: false,
          server_now: new Date(100_000).toISOString(),
        },
      ],
      error: null,
    });
    const tree = m.screens['basta-play']();
    await settle();
    const timer = byClass(tree, 'basta-play-timer')[0];
    assert.match(norm(textOf(timer)), /\b6s\b/);

    const firstTick = m.timeouts.find((entry) => !entry.cleared && !entry.ran && entry.ms === 300);
    assert.ok(firstTick, 'first tick waits until the 5s boundary (300ms), not a 250ms poll');
    clock.now += 300;
    firstTick.ran = true;
    firstTick.fn();
    assert.match(norm(textOf(timer)), /\b5s\b/, 'display flips on the second boundary');
    const secondTick = m.timeouts.find((entry) => !entry.cleared && !entry.ran && entry.ms === 1000);
    assert.ok(secondTick, 'next tick waits a full second boundary');
  });
});

test('clock sync: progress resamples the server clock, and legacy rows without server_now are compatible', async () => {
  await withFakeClock(100_000, async () => {
    m.supabase.room = roomWithDeadline(106_000);
    let serverNow = new Date(101_000).toISOString();
    let includeServerNow = true;
    m.supabase.rpcHandlers.basta_progress = async () => {
      const row = { player_id: 'u1', finished: false };
      if (includeServerNow) row.server_now = serverNow;
      return { data: [row], error: null };
    };
    const tree = m.screens['basta-play']();
    await settle();
    const timer = byClass(tree, 'basta-play-timer')[0];
    assert.match(norm(textOf(timer)), /\b5s\b/);

    serverNow = new Date(100_000).toISOString();
    channelOf('basta_answers').handler.cb({ eventType: 'UPDATE', new: {} });
    await settle();
    assert.match(norm(textOf(timer)), /\b6s\b/, 'new progress sample updates the offset');

    serverNow = new Date(101_000).toISOString();
    channelOf('basta_answers').handler.cb({ eventType: 'UPDATE', new: {} });
    await settle();
    assert.match(norm(textOf(timer)), /\b5s\b/);

    includeServerNow = false;
    channelOf('basta_answers').handler.cb({ eventType: 'UPDATE', new: {} });
    await settle();
    assert.match(norm(textOf(timer)), /\b5s\b/, 'old server rows without server_now keep the last valid offset');
  });
});

test('clock sync: a server still playing just shy of expiry retries before the 5s poll and never closes early', async () => {
  await withFakeClock(100_000, async (clock) => {
    const deadline = 100_950;
    m.supabase.room = roomWithDeadline(deadline);
    let calls = 0;
    m.supabase.rpcHandlers.basta_progress = async () => {
      calls += 1;
      if (calls <= 2) {
        clock.now += 300;
        return {
          data: [
            {
              player_id: 'u1',
              finished: false,
              server_now: new Date(100_900).toISOString(),
            },
          ],
          error: null,
        };
      }
      m.supabase.room = ROOM({
        state: 'result',
        config: { ...ROOM().config, basta_deadline: new Date(deadline).toISOString() },
      });
      return {
        data: [
          {
            player_id: 'u1',
            finished: false,
            server_now: new Date(100_900).toISOString(),
          },
        ],
        error: null,
      };
    };
    const tree = m.screens['basta-play']();
    await settle();

    const curtain = byClass(tree, 'basta-curtain')[0];
    assert.equal(curtain.hidden, true, 'client estimate alone never shows the curtain');
    assert.equal(calls, 2, 'the still-playing answer triggers one confirmation retry');
    const retry = m.timeouts.find(
      (entry) => !entry.cleared && !entry.ran && entry.ms > 0 && entry.ms < 5000,
    );
    assert.ok(retry, 'a short retry is scheduled instead of waiting for the 5s poll');
    assert.ok(retry.ms <= 1000, `retry happens near expiry (got ${retry.ms}ms)`);

    retry.ran = true;
    retry.fn();
    await settle();
    assert.equal(calls, 3);
    assert.equal(curtain.hidden, false, 'server-confirmed result closes the curtain');
  });
});

// ---- basta-result ----------------------------------------------------------

function resultRoom({
  mode = 'trad',
  letter = 'M',
  categories = ['nombre', 'fruto'],
  state = 'result',
  host_id = 'u1',
  confirmed = false,
} = {}) {
  return ROOM({
    state,
    host_id,
    config: {
      game: 'basta',
      basta_mode: mode,
      basta_letter: letter,
      basta_categories: categories,
      ...(confirmed ? { basta_confirmed: true } : {}),
    },
  });
}

const SCORES_TWO_PLAYERS = [
  { player_id: 'u1', name: 'Ale', category: 'nombre', answer: 'Marta', points: 25 },
  { player_id: 'u1', name: 'Ale', category: 'fruto', answer: 'Manzana', points: 25 },
  { player_id: 'u2', name: 'Pepe', category: 'nombre', answer: 'marta', points: 25 },
  { player_id: 'u2', name: 'Pepe', category: 'fruto', answer: '', points: 0 },
];

test('basta-result renders the stacked table with letter, mode, points, answer captions and totals', async () => {
  m.supabase = makeSupabase();
  m.supabase.room = resultRoom();
  m.supabase.scores = SCORES_TWO_PLAYERS;
  const tree = m.screens['basta-result']();
  await settle();

  assert.equal(tree.getAttribute('data-game'), 'basta');
  assert.ok(hasClass(tree, 'basta-result-screen'), 'root exposes the result screen scope');
  const copy = norm(textOf(tree));
  assert.match(copy, /Fin de la partida/);
  assert.match(copy, /Puntos/);
  assert.match(copy, /Basta clásico/, 'mode name is visible');
  assert.match(copy, /Letra/);
  assert.match(copy, /2 categorías/);
  assert.deepEqual(
    m.supabase.rpcCalls.filter((c) => c.name === 'basta_scores'),
    [{ name: 'basta_scores', args: { p_code: 'B4ST' } }],
  );

  const players = byClass(tree, 'basta-fit-player');
  assert.equal(players.length, 2, 'one column per player');
  const aleHead = players.find((node) => norm(textOf(node)).includes('Ale'));
  const pepeHead = players.find((node) => norm(textOf(node)).includes('Pepe'));
  assert.ok(aleHead && pepeHead);
  assert.match(norm(textOf(aleHead)), /Creador/, 'room creator is labelled in clear Spanish');
  assert.doesNotMatch(norm(textOf(pepeHead)), /Creador/);

  const rows = byClass(tree, 'basta-fit-row');
  assert.equal(rows.length, 2, 'one row per category');
  const nameRow = rows.find((row) => norm(textOf(row)).includes('Nombre'));
  const frutoRow = rows.find((row) => norm(textOf(row)).includes('Flor o fruto'));
  assert.ok(nameRow && frutoRow);
  const nameCells = findAll(nameRow, (n) => n.tag === 'td');
  assert.equal(nameCells.length, 2, 'one cell per player in the row');
  assert.match(norm(textOf(nameCells[0])), /25/);
  assert.match(norm(textOf(nameCells[0])), /Marta/, 'answer is shown as a caption with its points');
  assert.match(norm(textOf(nameCells[1])), /25/);
  assert.match(norm(textOf(nameCells[1])), /marta/);
  const frutoCells = findAll(frutoRow, (n) => n.tag === 'td');
  assert.match(norm(textOf(frutoCells[0])), /Manzana/);
  assert.match(norm(textOf(frutoCells[1])), /0/);
  assert.match(norm(textOf(frutoCells[1])), /—/, 'empty answer shows a calm placeholder');

  const totals = byClass(tree, 'basta-fit-total-row');
  assert.equal(totals.length, 1, 'totals row sits in the table footer');
  const totalCells = findAll(totals[0], (n) => n.tag === 'td');
  assert.equal(totalCells.length, 2);
  assert.match(norm(textOf(totalCells[0])), /50 pts/);
  assert.match(norm(textOf(totalCells[1])), /25 pts/);
  assertNoHost(tree);
});

test('basta-result fits 2 and 5 players without horizontal overflow assumptions', async () => {
  m.supabase = makeSupabase();
  m.supabase.room = resultRoom();
  m.supabase.scores = SCORES_TWO_PLAYERS;
  const twoTree = m.screens['basta-result']();
  await settle();

  const twoBoards = byClass(twoTree, 'basta-fit-board');
  assert.equal(twoBoards.length, 1, 'two players share one board');
  assert.ok(hasClass(twoBoards[0], 'basta-fit-board--single'), 'single board keeps totals pinned');
  assertNoHost(twoTree);

  resetState();
  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  m.supabase.room = resultRoom({ categories: ['nombre', 'fruto'] });
  const fiveScores = [];
  for (let i = 1; i <= 5; i += 1) {
    fiveScores.push({ player_id: `p${i}`, name: `Jug ${i}`, category: 'nombre', answer: `M${i}`, points: 25 });
    fiveScores.push({ player_id: `p${i}`, name: `Jug ${i}`, category: 'fruto', answer: i % 2 ? `Mango` : '', points: i % 2 ? 50 : 0 });
  }
  m.supabase.scores = fiveScores;
  const fiveTree = m.screens['basta-result']();
  await settle();

  const boards = byClass(fiveTree, 'basta-fit-board');
  assert.equal(boards.length, 2, 'more than four players wrap onto another board');
  for (const board of boards) {
    const pheads = byClass(board, 'basta-fit-player');
    assert.ok(pheads.length >= 1 && pheads.length <= 4, 'every board keeps at most four player columns');
  }
  const allCopy = norm(textOf(fiveTree));
  for (let i = 1; i <= 5; i += 1) {
    assert.match(allCopy, new RegExp(`Jug ${i}`), `player ${i} is shown`);
  }
  const totalCells = byClass(fiveTree, 'basta-fit-total-cell');
  assert.equal(totalCells.length, 5, 'each player keeps a total cell');
  const jug1 = totalCells.find((cell) => cell.getAttribute('data-player') === 'p1');
  const jug2 = totalCells.find((cell) => cell.getAttribute('data-player') === 'p2');
  assert.match(norm(textOf(jug1)), /75 pts/);
  assert.match(norm(textOf(jug2)), /25 pts/);
  assertNoHost(fiveTree);

  const css = readFileSync(new URL('../src/games/basta/basta.css', import.meta.url), 'utf8');
  assert.match(css, /\.basta-fit-table\s*\{[^}]*table-layout:\s*fixed/s, 'the fit table uses fixed layout');
  assert.doesNotMatch(css, /overflow-x:\s*auto/, 'the result screen never relies on a horizontal scrollbar');
  assert.doesNotMatch(css, /width:\s*max-content/, 'the result screen never relies on a wide table');
});

test('basta-result host «Jugar otra ronda» calls basta_next_round once, guards double taps and routes to lobby', async () => {
  m.supabase = makeSupabase();
  m.supabase.room = resultRoom({ host_id: 'u1', confirmed: true });
  m.supabase.scores = SCORES_TWO_PLAYERS;
  let resolveRpc = null;
  let rpcAttempt = 0;
  m.supabase.rpcHandlers.basta_next_round = () => {
    rpcAttempt += 1;
    return new Promise((resolve) => { resolveRpc = resolve; });
  };
  const tree = m.screens['basta-result']();
  await settle();

  const roundBtn = buttonWithText(tree, 'Jugar otra ronda')[0];
  assert.ok(roundBtn, 'room creator sees the next-round action');
  click(roundBtn);
  click(roundBtn);
  await settle();

  const calls = m.supabase.rpcCalls.filter((c) => c.name === 'basta_next_round');
  assert.equal(calls.length, 1, 'double tap triggers one RPC call');
  assert.deepEqual(calls[0], { name: 'basta_next_round', args: { p_code: 'B4ST' } });
  assert.equal(rpcAttempt, 1);
  assert.equal(roundBtn.disabled, true, 'button locks while the reset is in flight');
  assert.deepEqual(m.goCalls, [], 'does not route until the reset succeeds');

  resolveRpc({ data: null, error: null });
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
  assertNoHost(tree);
});

test('basta-result guest sees no round button and a calm waiting note', async () => {
  m.state.playerId = 'u2';
  m.state.playerName = 'Pepe';
  m.state.isHost = false;
  m.supabase = makeSupabase();
  m.supabase.room = resultRoom({ host_id: 'u1' });
  m.supabase.scores = SCORES_TWO_PLAYERS;
  const tree = m.screens['basta-result']();
  await settle();

  assert.equal(buttonWithText(tree, 'Jugar otra ronda').length, 0, 'guests cannot start another round');
  const waiting = byClass(tree, 'basta-fit-waiting')[0];
  assert.ok(waiting, 'guest waiting note exists');
  assert.equal(waiting.hidden, false, 'guest waiting note is visible');
  assert.match(norm(textOf(waiting)), /Esperando/);
  assert.match(norm(textOf(waiting)), /Te llevamos a la sala/);
  assert.ok(byClass(tree, 'basta-fit-leave')[0], 'guest still has Salir de la sala');
  assertNoHost(tree);
});

test('basta-result «Salir de la sala» leaves and cleans up subscriptions and timers', async () => {
  m.supabase = makeSupabase();
  m.supabase.room = resultRoom();
  m.supabase.scores = SCORES_TWO_PLAYERS;
  const tree = m.screens['basta-result']();
  await settle();

  const channel = m.supabase.channels[0];
  const interval = m.intervals.find((it) => !it.cleared);
  assert.ok(channel && !channel.unsubscribed);
  assert.ok(interval);
  const roomsSub = channelOf('rooms');
  assert.ok(roomsSub, 'result follows the room row');

  const leave = byClass(tree, 'basta-fit-leave')[0];
  assert.ok(leave, 'dock keeps Salir de la sala');
  click(leave);
  await settle();
  assert.equal(channel.unsubscribed, true, 'subscription cleaned on leaving');
  assert.ok(m.cleared.includes(interval.id), 'poll timer cleaned on leaving');
  assert.equal(m.leaveCalls, 1);
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);
});

test('basta-result maps server errors calmly and never lets the word host reach the UI', async () => {
  m.supabase = makeSupabase();
  m.supabase.room = resultRoom({ host_id: 'u1', confirmed: true });
  m.supabase.scores = SCORES_TWO_PLAYERS;
  const tree = m.screens['basta-result']();
  await settle();
  const roundBtn = buttonWithText(tree, 'Jugar otra ronda')[0];
  assert.ok(roundBtn);

  const cases = [
    {
      error: { message: 'Solo el host puede iniciar otra ronda' },
      calm: /Solo quien creó la sala puede iniciar otra ronda/,
      raw: /solo el host/i,
    },
    {
      error: { message: 'No existe la sala' },
      calm: /La sala ya no existe/,
      raw: /No existe la sala/,
    },
    {
      error: { message: 'permission denied for function basta_next_round (SQLSTATE 42501)' },
      calm: /No se pudo iniciar otra ronda/,
      raw: /permission denied|SQLSTATE|basta_next_round/i,
    },
  ];

  for (const item of cases) {
    m.supabase.rpcHandlers.basta_next_round = async () => ({ data: null, error: item.error });
    click(roundBtn);
    await settle();
    const copy = renderedStrings(tree);
    assert.doesNotMatch(copy, /host/i, 'no host wording in any rendered string');
    assert.doesNotMatch(copy, item.raw, 'raw server text never reaches the user');
    assert.match(norm(textOf(tree)), item.calm, 'calm Spanish message is shown');
    assert.deepEqual(m.goCalls, [], 'a failed reset keeps the player on the result screen');
    assert.equal(roundBtn.disabled, false, 'button is usable again after an error');
  }
  assertNoHost(tree);
});

test('basta-result empty/race state stays calm and fills in when scores arrive', async () => {
  m.supabase = makeSupabase();
  m.supabase.room = resultRoom();
  m.supabase.scores = [];
  const tree = m.screens['basta-result']();
  await settle();

  assert.equal(byClass(tree, 'basta-fit-row').length, 0);
  const copy = norm(textOf(tree));
  assert.match(copy, /puntos/i, 'calm state talks about points');
  assert.doesNotMatch(copy, /error|falló|no se pudo/i, 'an empty table is never an error screen');
  assertNoHost(tree);

  // Race resolves on the next poll without needing a reload.
  m.supabase.scores = [
    { player_id: 'u1', name: 'Ale', category: 'nombre', answer: 'Marta', points: 50 },
  ];
  const interval = m.intervals.find((it) => !it.cleared);
  assert.ok(interval, 'result keeps a poll timer');
  interval.fn();
  await settle();
  assert.equal(byClass(tree, 'basta-fit-row').length, 2, 'scores appear once the race settles (one row per category)');
  assert.match(norm(textOf(tree)), /Marta/);
});

test('basta-result routes a guest to lobby automatically when the room flips back to lobby, and to play if needed', async () => {
  m.state.playerId = 'u2';
  m.state.isHost = false;
  m.supabase = makeSupabase();
  m.supabase.room = resultRoom({ host_id: 'u1' });
  m.supabase.scores = SCORES_TWO_PLAYERS;
  m.screens['basta-result']();
  await settle();
  const roomsSub = channelOf('rooms');
  assert.ok(roomsSub, 'result follows the room row');

  roomsSub.handler.cb({ eventType: 'UPDATE', new: resultRoom({ host_id: 'u1', state: 'lobby' }) });
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);

  resetState();
  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  m.supabase.room = ROOM({ state: 'result' });
  m.screens['basta-result']();
  await settle();
  channelOf('rooms').handler.cb({ eventType: 'UPDATE', new: ROOM({ state: 'playing' }) });
  await settle();
  assert.deepEqual(m.goCalls, [{ name: 'basta-play', params: {} }]);
});

test('basta-result room-gone notice uses clear Spanish without the word host', async () => {
  m.supabase = makeSupabase();
  m.supabase.room = resultRoom();
  m.supabase.scores = SCORES_TWO_PLAYERS;
  m.screens['basta-result']();
  await settle();
  const roomsSub = channelOf('rooms');
  roomsSub.handler.cb({ eventType: 'DELETE', old: { id: 'B4ST' }, new: null });
  await settle();

  assert.match(String(m.state.notice ?? ''), /creó la sala/);
  assert.doesNotMatch(String(m.state.notice ?? ''), /host/i);
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);
});

test('basta-result shows Mixed mode name and letter when the room used it', async () => {
  m.supabase = makeSupabase();
  m.supabase.room = resultRoom({ mode: 'revoltijo', letter: 'Ñ', categories: ['nombre', 'fruto'] });
  m.supabase.scores = SCORES_TWO_PLAYERS;
  const tree = m.screens['basta-result']();
  await settle();
  const copy = norm(textOf(tree));
  assert.match(copy, /Mixed/);
  assert.match(copy, /Letra/);
  assert.match(copy, /Ñ/);
  assertNoHost(tree);
});
