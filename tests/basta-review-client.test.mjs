// Basta result review UI (S5, S6): host-only score quick buttons (50/25/0),
// corrected indicator, empty answers locked at zero, host confirmation before
// next round, and live guest refresh without rebuilding the table.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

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
      if (typeof client.rpcHandlers[name] === 'function') {
        return client.rpcHandlers[name](args);
      }
      if (name === 'basta_scores') return { data: client.scores ?? [], error: null };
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
    notice: null,
  },
  supabase: makeSupabase(),
  el: makeEl,
  musicButton: () => makeEl('button', { class: 'music-btn', type: 'button', 'aria-label': 'Música' }),
  storage: makeStorage(),
};
globalThis.__bastaReview = m;

const SUPABASE_SRC = `
const g = () => globalThis.__bastaReview;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name);
`;
const UI_SRC = `
const g = () => globalThis.__bastaReview;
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
const g = () => globalThis.__bastaReview;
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
const g = () => globalThis.__bastaReview;
export const icons = new Proxy({}, {
  get(_t, prop) { return (cls) => g().el('svg', { class: cls || 'ic', 'data-icon': prop }); },
});
export const CATEGORY_ICONS = {};
`;
const LIFECYCLE_SRC = `
const g = () => globalThis.__bastaReview;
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
function resultRoom({
  mode = 'trad',
  letter = 'M',
  categories = ['nombre', 'fruto'],
  host_id = 'u1',
  confirmed = false,
} = {}) {
  return {
    id: 'B4ST',
    host_id,
    state: 'result',
    config: {
      game: 'basta',
      basta_mode: mode,
      basta_letter: letter,
      basta_categories: categories,
      ...(confirmed ? { basta_confirmed: true } : {}),
    },
    started_at: '2026-01-01T10:05:00.000Z',
  };
}

const SCORES = () => [
  { player_id: 'u1', name: 'Ale', category: 'nombre', answer: 'Marta', points: 25, corrected: false },
  { player_id: 'u1', name: 'Ale', category: 'fruto', answer: 'Mango', points: 50, corrected: true },
  { player_id: 'u2', name: 'Pepe', category: 'nombre', answer: 'marta', points: 25, corrected: false },
  { player_id: 'u2', name: 'Pepe', category: 'fruto', answer: '', points: 0, corrected: false },
];

const cellOf = (tree, playerId, category) =>
  findAll(
    tree,
    (n) => n.tag === 'td'
      && n.getAttribute?.('data-player') === playerId
      && n.getAttribute?.('data-cat') === category,
  )[0];
const scoreButtons = (cell) => byClass(cell, 'basta-fit-score-btn');
const scoreButton = (cell, value) =>
  scoreButtons(cell).find((b) => b.getAttribute('data-points') === String(value));
const totalOf = (tree, playerId) =>
  byClass(tree, 'basta-fit-total-cell').find((c) => c.getAttribute('data-player') === playerId);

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

// ---- S5: host score review + S6: corrected / empty locked ----------------

test('basta-result host sees 50/25/0 quick buttons with the selected value, correction indicator and empty answers locked at zero', async () => {
  m.supabase.room = resultRoom();
  const scores = SCORES();
  scores[3].points = 25; // even if the server sent points for a blank, the UI locks it at zero
  m.supabase.scores = scores;
  const tree = m.screens['basta-result']();
  await settle();

  const nombreCell = cellOf(tree, 'u1', 'nombre');
  const buttons = scoreButtons(nombreCell);
  assert.deepEqual(
    buttons.map((b) => b.getAttribute('data-points')).sort(),
    ['0', '25', '50'],
    'host gets one quick button per accepted point value',
  );
  assert.equal(scoreButton(nombreCell, 25).getAttribute('aria-pressed'), 'true');
  assert.equal(scoreButton(nombreCell, 50).getAttribute('aria-pressed'), 'false');
  assert.equal(scoreButton(nombreCell, 0).getAttribute('aria-pressed'), 'false');

  const correctedCell = cellOf(tree, 'u1', 'fruto');
  assert.ok(byClass(correctedCell, 'basta-fit-corrected')[0], 'corrected score shows an indicator');
  assert.match(norm(textOf(correctedCell)), /Corregido/);
  assert.equal(correctedCell.getAttribute('data-corrected'), 'true');
  assert.equal(cellOf(tree, 'u1', 'nombre').getAttribute('data-corrected'), 'false');

  const blankCell = cellOf(tree, 'u2', 'fruto');
  assert.equal(scoreButtons(blankCell).length, 0, 'empty answers have no editable controls');
  assert.ok(hasClass(blankCell, 'is-locked'), 'empty answer is visibly locked');
  assert.match(norm(textOf(blankCell)), /^0/);
  assert.equal(norm(textOf(totalOf(tree, 'u2'))), '25 pts', 'blank points never count in the total');
  assertNoHost(tree);
});

test('basta-result host quick button calls basta_set_score once, updates totals live and keeps the same board without flicker', async () => {
  m.supabase.room = resultRoom();
  m.supabase.scores = SCORES();
  let release;
  let calls = 0;
  m.supabase.rpcHandlers.basta_set_score = async ({ p_code, p_player, p_category, p_points }) => {
    calls += 1;
    assert.equal(p_code, 'B4ST');
    assert.equal(p_player, 'u1');
    assert.equal(p_category, 'nombre');
    assert.equal(p_points, 50);
    await new Promise((resolve) => { release = resolve; });
    const row = m.supabase.scores.find((r) =>
      r.player_id === p_player && r.category === p_category);
    row.points = p_points;
    row.corrected = true;
    return { data: null, error: null };
  };
  const tree = m.screens['basta-result']();
  await settle();

  const boardBefore = byClass(tree, 'basta-fit-board')[0];
  const cellBefore = cellOf(tree, 'u1', 'nombre');
  const btn = scoreButton(cellBefore, 50);
  click(btn);
  click(btn);
  await settle();

  const callsSet = m.supabase.rpcCalls.filter((c) => c.name === 'basta_set_score');
  assert.equal(callsSet.length, 1, 'double tap sends one RPC');
  assert.equal(calls, 1);
  assert.deepEqual(callsSet[0], {
    name: 'basta_set_score',
    args: { p_code: 'B4ST', p_player: 'u1', p_category: 'nombre', p_points: 50 },
  });
  assert.equal(scoreButton(cellOf(tree, 'u1', 'nombre'), 50).disabled, true, 'buttons locked while saving');

  release();
  await settle();

  const cellAfter = cellOf(tree, 'u1', 'nombre');
  assert.equal(cellAfter, cellBefore, 'cell DOM is reused instead of rebuilt');
  assert.equal(byClass(tree, 'basta-fit-board')[0], boardBefore, 'board DOM is stable');
  assert.equal(byClass(tree, 'basta-result-empty')[0].hidden, true, 'no loading state replaces the table');
  assert.equal(scoreButton(cellAfter, 50).getAttribute('aria-pressed'), 'true');
  assert.match(norm(textOf(cellAfter)), /50/);
  assert.match(norm(textOf(cellAfter)), /Corregido/);
  assert.equal(cellAfter.getAttribute('data-corrected'), 'true');
  assert.equal(norm(textOf(totalOf(tree, 'u1'))), '100 pts', 'live total includes the corrected points');
  assert.equal(scoreButton(cellAfter, 50).disabled, false, 'buttons unlock after saving');
  assertNoHost(tree);
});

test('basta-result host score error is calm Spanish, keeps the previous score and never shows raw server text', async () => {
  m.supabase.room = resultRoom();
  m.supabase.scores = SCORES();
  m.supabase.rpcHandlers.basta_set_score = async () => ({
    data: null,
    error: { message: 'permission denied for function basta_set_score (SQLSTATE 42501)' },
  });
  const tree = m.screens['basta-result']();
  await settle();

  const cell = cellOf(tree, 'u2', 'nombre');
  click(scoreButton(cell, 0));
  await settle();

  const copy = renderedStrings(tree);
  assert.match(norm(textOf(tree)), /No se pudo cambiar el punto/);
  assert.doesNotMatch(copy, /permission denied|SQLSTATE|basta_set_score/i);
  assertNoHost(tree);
  assert.match(norm(textOf(cellOf(tree, 'u2', 'nombre'))), /25/, 'previous score stays');
  assert.equal(scoreButton(cellOf(tree, 'u2', 'nombre'), 0).disabled, false, 'buttons recover');
});

test('basta-result confirm stays disabled and guarded while a score write and its refresh are in flight', async () => {
  m.supabase.room = resultRoom();
  m.supabase.scores = SCORES();
  let releaseScore;
  let releaseRefresh;
  let scoreCalls = 0;
  let scoresCalls = 0;
  m.supabase.rpcHandlers.basta_scores = async () => {
    scoresCalls += 1;
    if (scoresCalls > 1) {
      await new Promise((resolve) => { releaseRefresh = resolve; });
    }
    return { data: m.supabase.scores, error: null };
  };
  m.supabase.rpcHandlers.basta_set_score = async ({ p_player, p_category, p_points }) => {
    scoreCalls += 1;
    await new Promise((resolve) => { releaseScore = resolve; });
    const row = m.supabase.scores.find((r) =>
      r.player_id === p_player && r.category === p_category);
    row.points = p_points;
    row.corrected = true;
    return { data: null, error: null };
  };
  m.supabase.rpcHandlers.basta_confirm_scores = async () => {
    m.supabase.room = {
      ...m.supabase.room,
      config: { ...(m.supabase.room.config ?? {}), basta_confirmed: true },
    };
    return { data: null, error: null };
  };
  const tree = m.screens['basta-result']();
  await settle();

  const confirmBtn = buttonWithText(tree, 'Confirmar resultados')[0];
  const cell = cellOf(tree, 'u1', 'nombre');
  assert.equal(confirmBtn.disabled, false, 'confirm starts available before editing');

  click(scoreButton(cell, 50));
  await settle();
  assert.equal(scoreCalls, 1, 'score write is in flight');
  assert.equal(confirmBtn.disabled, true, 'confirm is disabled while a score write is pending');
  click(confirmBtn);
  await settle();
  assert.equal(
    m.supabase.rpcCalls.filter((c) => c.name === 'basta_confirm_scores').length,
    0,
    'clicking confirm during a score write cannot send the RPC',
  );

  releaseScore();
  await settle();
  assert.equal(confirmBtn.disabled, true, 'confirm waits for the score refresh too');
  assert.equal(scoreButton(cellOf(tree, 'u1', 'nombre'), 25).getAttribute('aria-pressed'), 'true');
  assert.equal(norm(textOf(totalOf(tree, 'u1'))), '75 pts', 'totals wait for the refreshed scores');

  releaseRefresh();
  await settle();
  const refreshedCell = cellOf(tree, 'u1', 'nombre');
  assert.equal(scoreButton(refreshedCell, 50).getAttribute('aria-pressed'), 'true');
  assert.match(norm(textOf(refreshedCell)), /Corregido/);
  assert.equal(norm(textOf(totalOf(tree, 'u1'))), '100 pts', 'selected score and totals refreshed');
  assert.equal(confirmBtn.disabled, false, 'confirm only becomes available after the refresh');

  click(confirmBtn);
  await settle();
  assert.equal(
    m.supabase.rpcCalls.filter((c) => c.name === 'basta_confirm_scores').length,
    1,
    'confirm works once the score write and refresh settled',
  );
});

test('basta-result score controls stay disabled and guarded while confirmation is in flight', async () => {
  m.supabase.room = resultRoom();
  m.supabase.scores = SCORES();
  let releaseConfirm;
  m.supabase.rpcHandlers.basta_confirm_scores = async () => {
    await new Promise((resolve) => { releaseConfirm = resolve; });
    m.supabase.room = {
      ...m.supabase.room,
      config: { ...(m.supabase.room.config ?? {}), basta_confirmed: true },
    };
    return { data: null, error: null };
  };
  const tree = m.screens['basta-result']();
  await settle();

  const cell = cellOf(tree, 'u1', 'nombre');
  click(buttonWithText(tree, 'Confirmar resultados')[0]);
  await settle();

  assert.equal(
    scoreButton(cellOf(tree, 'u1', 'nombre'), 50).disabled,
    true,
    'score buttons lock while confirmation is in flight',
  );
  click(scoreButton(cellOf(tree, 'u1', 'nombre'), 0));
  await settle();
  assert.equal(
    m.supabase.rpcCalls.filter((c) => c.name === 'basta_set_score').length,
    0,
    'a score click during confirmation cannot send the RPC',
  );

  releaseConfirm();
  await settle();
  assert.match(norm(textOf(tree)), /Resultados confirmados/);
  assert.equal(
    scoreButton(cellOf(tree, 'u1', 'nombre'), 50).disabled,
    true,
    'confirmed results stay locked',
  );
  assert.equal(m.supabase.rpcCalls.filter((c) => c.name === 'basta_set_score').length, 0);
  assertNoHost(tree);
});

// ---- S6: host confirmation before next round ------------------------------

test('basta-result host next round stays disabled until confirming results, and confirming locks scores and enables next round', async () => {
  m.supabase.room = resultRoom();
  m.supabase.scores = SCORES();
  let releaseConfirm;
  let confirmCalls = 0;
  m.supabase.rpcHandlers.basta_confirm_scores = async ({ p_code }) => {
    confirmCalls += 1;
    assert.equal(p_code, 'B4ST');
    await new Promise((resolve) => { releaseConfirm = resolve; });
    if (m.supabase.room) {
      m.supabase.room = {
        ...m.supabase.room,
        config: { ...(m.supabase.room.config ?? {}), basta_confirmed: true },
      };
    }
    return { data: null, error: null };
  };
  const tree = m.screens['basta-result']();
  await settle();

  const nextBtn = buttonWithText(tree, 'Jugar otra ronda')[0];
  const confirmBtn = buttonWithText(tree, 'Confirmar resultados')[0];
  assert.ok(nextBtn, 'host still sees the next-round action');
  assert.ok(confirmBtn, 'host sees the confirm action first');
  assert.equal(nextBtn.disabled, true, 'next round is blocked before confirmation');
  assert.equal(confirmBtn.disabled, false);
  assert.equal(scoreButton(cellOf(tree, 'u1', 'nombre'), 50).disabled, false, 'scores stay editable before confirming');

  click(nextBtn);
  await settle();
  assert.equal(m.supabase.rpcCalls.filter((c) => c.name === 'basta_next_round').length, 0, 'no next round before confirmation');

  click(confirmBtn);
  click(confirmBtn);
  await settle();
  const confirms = m.supabase.rpcCalls.filter((c) => c.name === 'basta_confirm_scores');
  assert.equal(confirms.length, 1, 'double tap confirms once');
  assert.deepEqual(confirms[0], { name: 'basta_confirm_scores', args: { p_code: 'B4ST' } });
  assert.equal(confirmCalls, 1);
  assert.match(norm(textOf(confirmBtn)), /Confirmando/);
  assert.equal(confirmBtn.disabled, true);

  releaseConfirm();
  await settle();

  assert.match(norm(textOf(tree)), /Resultados confirmados/);
  assert.equal(confirmBtn.hidden, true, 'confirm action leaves once confirmed');
  assert.equal(scoreButton(cellOf(tree, 'u1', 'nombre'), 50).disabled, true, 'confirmed scores are locked');
  assert.equal(scoreButton(cellOf(tree, 'u1', 'nombre'), 25).disabled, true);
  assert.equal(nextBtn.disabled, false, 'next round unlocks after confirmation');
  assertNoHost(tree);

  m.supabase.rpcHandlers.basta_next_round = async () => ({ data: null, error: null });
  click(nextBtn);
  await settle();
  const nexts = m.supabase.rpcCalls.filter((c) => c.name === 'basta_next_round');
  assert.equal(nexts.length, 1);
  assert.deepEqual(nexts[0], { name: 'basta_next_round', args: { p_code: 'B4ST' } });
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

test('basta-result confirm error is calm, never exposes raw text and keeps next round locked', async () => {
  m.supabase.room = resultRoom();
  m.supabase.scores = SCORES();
  m.supabase.rpcHandlers.basta_confirm_scores = async () => ({
    data: null,
    error: { message: 'Solo el host puede confirmar los resultados' },
  });
  const tree = m.screens['basta-result']();
  await settle();

  const confirmBtn = buttonWithText(tree, 'Confirmar resultados')[0];
  click(confirmBtn);
  await settle();

  const copy = renderedStrings(tree);
  assert.match(norm(textOf(tree)), /Solo quien creó la sala puede confirmar los resultados/);
  assert.doesNotMatch(copy, /Solo el host/i);
  assertNoHost(tree);
  assert.equal(buttonWithText(tree, 'Jugar otra ronda')[0].disabled, true);
  assert.equal(confirmBtn.disabled, false, 'host can retry');
});

test('basta-result next-round server confirmation error maps to calm Spanish', async () => {
  m.supabase.room = resultRoom({ confirmed: true });
  m.supabase.scores = SCORES();
  m.supabase.rpcHandlers.basta_next_round = async () => ({
    data: null,
    error: { message: 'Primero confirma los resultados' },
  });
  const tree = m.screens['basta-result']();
  await settle();

  const nextBtn = buttonWithText(tree, 'Jugar otra ronda')[0];
  assert.equal(nextBtn.disabled, false);
  click(nextBtn);
  await settle();

  const copy = renderedStrings(tree);
  assert.match(norm(textOf(tree)), /Primero confirma los resultados/);
  assert.doesNotMatch(copy, /Primero confirma los resultados.*SQLSTATE|basta_next_round/i);
  assertNoHost(tree);
  assert.deepEqual(m.goCalls, []);
  assert.equal(nextBtn.disabled, false);
});

// ---- guest live refresh, no host controls --------------------------------

test('basta-result guest has no score/confirm controls and refreshes live on room updates and polls without flicker', async () => {
  m.state.playerId = 'u2';
  m.state.playerName = 'Pepe';
  m.state.isHost = false;
  m.supabase.room = resultRoom({ host_id: 'u1' });
  m.supabase.scores = SCORES();
  const tree = m.screens['basta-result']();
  await settle();

  assert.equal(byClass(tree, 'basta-fit-score-controls').length, 0, 'guest sees no score buttons');
  assert.equal(byClass(tree, 'basta-fit-score-btn').length, 0, 'guest sees no score buttons');
  assert.equal(buttonWithText(tree, 'Confirmar resultados').length, 0, 'guest cannot confirm');
  assert.equal(buttonWithText(tree, 'Jugar otra ronda').length, 0, 'guest cannot start next round');
  assert.ok(byClass(tree, 'basta-fit-waiting')[0], 'guest keeps the calm waiting note');
  assert.equal(byClass(tree, 'basta-fit-corrected').length, 1, 'guest also sees correction indicators');
  assertNoHost(tree);

  const boardBefore = byClass(tree, 'basta-fit-board')[0];
  const pepeNombreBefore = cellOf(tree, 'u2', 'nombre');
  const roomsSub = channelOf('rooms');
  assert.ok(roomsSub, 'result follows room changes');

  // A room update triggers a score refresh (guest live refresh).
  m.supabase.scores = SCORES().map((row) =>
    row.player_id === 'u2' && row.category === 'nombre'
      ? { ...row, points: 50, corrected: true }
      : row);
  roomsSub.handler.cb({ eventType: 'UPDATE', new: resultRoom({ host_id: 'u1' }) });
  await settle();

  assert.equal(byClass(tree, 'basta-fit-board')[0], boardBefore, 'board DOM is reused on live refresh');
  assert.equal(cellOf(tree, 'u2', 'nombre'), pepeNombreBefore, 'cell DOM is reused on live refresh');
  assert.equal(byClass(tree, 'basta-result-empty')[0].hidden, true, 'no empty/loading flash');
  assert.equal(norm(textOf(totalOf(tree, 'u2'))), '50 pts', 'guest totals update live');
  assert.match(norm(textOf(cellOf(tree, 'u2', 'nombre'))), /Corregido/);

  // Poll fallback also refreshes scores for guests.
  m.supabase.scores = SCORES().map((row) =>
    row.player_id === 'u2' && row.category === 'nombre'
      ? { ...row, points: 0, corrected: true }
      : row);
  const interval = m.intervals.find((it) => !it.cleared);
  assert.ok(interval, 'result keeps the poll fallback');
  interval.fn();
  await settle();
  assert.equal(byClass(tree, 'basta-fit-board')[0], boardBefore, 'poll refresh keeps the same board');
  assert.equal(norm(textOf(totalOf(tree, 'u2'))), '0 pts', 'poll updates guest totals live');

  // Confirmation status is visible to guests too.
  roomsSub.handler.cb({
    eventType: 'UPDATE',
    new: resultRoom({ host_id: 'u1', confirmed: true }),
  });
  await settle();
  assert.match(norm(textOf(tree)), /Resultados confirmados/);
  assert.equal(byClass(tree, 'basta-fit-score-btn').length, 0, 'guest still has no buttons');
  assertNoHost(tree);
});
