import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Mounts the real Subasta in-game screen (Registro D) in Node with a rich
 * fake DOM, mocked UI/icons/Supabase modules, and asserts what a player sees
 * and does: live price, one-tap save + auto-advance, 5 s undo, disabled rows
 * with visible reasons, blocking message, history, correction sheet live
 * recompute/invalid states/removal, Mi mesa callout, and no room code / IA
 * copy. Rules are also unit-tested in tests/subasta-game-rules.test.mjs.
 */

// ---- DOM stub (supports events, classList.toggle, hidden, focus) ----------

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
    _attrs: new Map(),
    _listeners: new Map(),
    style: {},
    value: '',
    checked: false,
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
      else if (key === 'value' && tag === 'input') this.value = String(v);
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
      ev.target ??= this;
      ev.currentTarget = this;
      ev.preventDefault ??= () => { ev.defaultPrevented = true; };
      for (const fn of [...(this._listeners.get(ev.type) ?? [])]) fn(ev);
      return !ev.defaultPrevented;
    },
    focus() {
      if (globalThis.document) globalThis.document.activeElement = this;
      this.dispatchEvent({ type: 'focus' });
    },
    blur() {
      if (globalThis.document?.activeElement === this) globalThis.document.activeElement = this;
      this.dispatchEvent({ type: 'blur' });
    },
    append(...kids) { this.children.push(...flatten(kids)); },
    prepend(...kids) { this.children.unshift(...flatten(kids)); },
    replaceChildren(...kids) {
      for (const old of this.children) if (old && typeof old === 'object') old.parent = null;
      this.children = flatten(kids);
      for (const kid of this.children) if (kid && typeof kid === 'object') kid.parent = this;
    },
    contains(other) {
      if (other === this) return true;
      return this.children.some((c) => c && typeof c === 'object' && c.contains?.(other));
    },
    remove() {
      if (!this.parent) return;
      this.parent.children = this.parent.children.filter((c) => c !== this);
      this.parent = null;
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
const classes = (node) => String(node?.className ?? '').split(/\s+/).filter(Boolean);
const hasClass = (node, cls) => classes(node).includes(cls);
const byClass = (root, cls) => findAll(root, (n) => hasClass(n, cls));
const firstClass = (root, cls) => byClass(root, cls)[0];
const byId = (root, id) => findAll(root, (n) => n.id === id)[0];
const byAttr = (root, name, value) =>
  findAll(root, (n) => n.getAttribute?.(name) === value);
const click = (node) => {
  assert.ok(node, 'clicked node is missing');
  node.dispatchEvent({ type: 'click' });
};
const text = (node) => node?.textContent ?? '';

// ---- fake Supabase ---------------------------------------------------------

function makeSupabase() {
  const client = {
    room: null,
    roster: [],
    registrations: [],
    roomUpdates: [],
    regUpserts: [],
    regDeletes: 0,
    regDeleteFilters: [],
    regUpsertError: null,
    regDeleteError: null,
    rpcCalls: [],
    rpcError: null,
    rpc(name, args) {
      client.rpcCalls.push({ name, args });
      if (client.rpcError) return Promise.resolve({ data: null, error: client.rpcError });
      if (name === 'subasta_clear_item') {
        client.registrations = client.registrations.filter(
          (row) => !(row.room_code === args?.p_code && row.item_index === args?.p_item_index),
        );
      }
      return Promise.resolve({ data: null, error: null });
    },
    channels: [],
    from(table) {
      const q = { table, select: null, filters: [], orders: [], deleting: false };
      const applyFilters = (rows) => {
        let out = [...(rows ?? [])];
        for (const [col, val] of q.filters) out = out.filter((row) => row?.[col] === val);
        return out;
      };
      const resolve = async () => {
        if (table === 'rooms') return { data: client.room, error: null };
        if (table === 'players') return { data: client.roster, error: null };
        if (table === 'subasta_registrations') return { data: applyFilters(client.registrations), error: null };
        return { data: null, error: null };
      };
      const builder = {
        select(cols) { q.select = cols; return builder; },
        eq(col, val) { q.filters.push([col, val]); return builder; },
        order(col, opts) { q.orders.push([col, opts]); return builder; },
        single() { return resolve(); },
        maybeSingle() { return resolve(); },
        update(patch) {
          if (table === 'rooms') client.roomUpdates.push(patch);
          const done = Promise.resolve({ data: null, error: null });
          return { eq() { return done; }, then: done.then.bind(done) };
        },
        upsert(row) {
          if (table === 'subasta_registrations') {
            if (client.regUpsertError) {
              return Promise.resolve({ data: null, error: client.regUpsertError });
            }
            client.regUpserts.push(row);
            const i = client.registrations.findIndex(
              (r) => r.room_code === row.room_code
                && r.item_index === row.item_index
                && r.player_id === row.player_id,
            );
            if (i >= 0) client.registrations[i] = { ...row };
            else client.registrations.push({ ...row });
          }
          return Promise.resolve({ data: null, error: null });
        },
        delete() {
          q.deleting = true;
          if (table === 'subasta_registrations') {
            client.regDeletes += 1;
            client.regDeleteFilters.push(q.filters);
          }
          return builder;
        },
        then(onF, onR) {
          if (q.deleting && table === 'subasta_registrations') {
            if (client.regDeleteError) {
              return Promise.resolve({ data: null, error: client.regDeleteError }).then(onF, onR);
            }
            client.registrations = client.registrations.filter(
              (row) => !q.filters.every(([col, val]) => row[col] === val),
            );
            return Promise.resolve({ data: null, error: null }).then(onF, onR);
          }
          return resolve().then(onF, onR);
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

// ---- module mocks ----------------------------------------------------------

const m = {
  screens: {},
  goCalls: [],
  el: makeEl,
  topbar: (backTo, label = 'Volver') => {
    const nav = makeEl('nav', { class: 'topbar' });
    nav.append(makeEl('button', { class: 'btn ghost back', onclick: backTo }, makeEl('span', {}, label)));
    return nav;
  },
  supabase: makeSupabase(),
};
globalThis.__gameScreen = m;

const SUPABASE_SRC = `
const g = () => globalThis.__gameScreen;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name);
`;
const UI_SRC = `
const g = () => globalThis.__gameScreen;
export function registerScreen(name, render) { g().screens[name] = render; }
export function go(name, params = {}) { g().goCalls.push({ name, params }); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function topbar(backTo, label = 'Volver', icon) { return g().topbar(backTo, label, icon); }
export function musicButton() { return g().el('button', { class: 'music-btn', type: 'button', 'aria-label': 'Música' }); }
`;
const ICONS_SRC = `
const g = () => globalThis.__gameScreen;
export const icons = new Proxy({}, {
  get(_t, prop) { return (cls) => g().el('svg', { class: cls || 'ic', 'data-icon': prop }); },
});
export const CATEGORY_ICONS = {};
`;
const AVATAR_SRC = `
export const colorFor = () => '#ff5f7e';
export const PLAYER_COLORS = [];
`;
const GAME_ICONS_SRC = `
const g = () => globalThis.__gameScreen;
export const gameIcons = new Proxy({}, {
  get() { return (cls) => g().el('svg', { class: cls || 'ic' }); },
});
`;
const LOTERIA_SRC = `
const g = () => globalThis.__gameScreen;
export const REVEAL_COUNTDOWN_MS = 5000;
export const loteriaCards = (teams, scores, options = {}) => {
  g().loteria = { teams, scores, options };
  const node = g().el('div', { class: 'loteria' });
  if (options.actions) node.append(options.actions);
  return node;
};
`;
const REGISTER_SHEET_SRC = `
export const showRegisterSheet = async () => null;
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/avatar.js')) return AVATAR_SRC;
  if (url.endsWith('/src/games/subasta/game-icons.js')) return GAME_ICONS_SRC;
  if (url.endsWith('/src/games/subasta/components/loteria-cards.js')) return LOTERIA_SRC;
  if (url.endsWith('/src/games/subasta/components/register-sheet.js')) return REGISTER_SHEET_SRC;
  if (url.endsWith('/src/games/subasta/subasta-game.css')) return 'export {};';
  return null;
}

const docListeners = new Map();
Object.defineProperty(globalThis, 'document', {
  value: {
    activeElement: null,
    body: { contains: () => false, append() {} },
    addEventListener(type, fn) {
      const arr = docListeners.get(type) ?? [];
      arr.push(fn);
      docListeners.set(type, arr);
    },
    querySelector() { return null; },
    createElement(tag) { return makeNode(tag); },
    createTextNode(t) { return String(t); },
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
Object.defineProperty(globalThis, 'window', {
  value: { location: { href: '' }, scrollTo() {} },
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

// ---- helpers ---------------------------------------------------------------

const flush = () => new Promise((resolve) => setImmediate(resolve));
async function flushAll(times = 10) {
  for (let i = 0; i < times; i += 1) await flush();
}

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
  document.activeElement = null;
}

function mountDemo({ players, items, theme = 'Personajes de Dragon Ball', demoLots } = {}) {
  resetState();
  return m.screens['subasta-game']({ roomCode: 'DEMO', players, items, theme, demoLots });
}

async function mountRoom({ host = true, room, playerId, roster = [] } = {}) {
  resetState();
  state.roomCode = 'CODE';
  state.isHost = host;
  state.playerId = playerId ?? (host ? 'host' : 'p2');
  state.game = 'subasta';
  m.supabase.room = room;
  m.supabase.roster = roster;
  const screen = m.screens['subasta-game']({});
  await flushAll();
  return screen;
}

const PLAYERS = [
  { id: 'alex', name: 'Alex' },
  { id: 'mari', name: 'Mari' },
  { id: 'chuy', name: 'Chuy' },
  { id: 'pau', name: 'Pau' },
];

const itemsOf = (names) => names.map((name) => ({ name, note: 'nota' }));

/** Demo lots with Pau full (4 lots at $5), Mari with one lot at $15. */
function fullAndBrokeFixture() {
  const items = itemsOf(['A', 'B', 'C', 'D', 'E', 'Goku']);
  const demoLots = items.map((item, index) => ({
    index,
    name: item.name,
    winner_id: null,
    price: 0,
    auto: false,
  }));
  for (let i = 0; i < 4; i += 1) {
    demoLots[i] = { ...demoLots[i], winner_id: 'pau', price: 5 };
  }
  demoLots[4] = { ...demoLots[4], winner_id: 'mari', price: 15 };
  return { items, demoLots };
}

const liveValue = (screen) => text(firstClass(screen, 'live-value'));
const targetRow = (screen, id) =>
  findAll(screen, (n) => hasClass(n, 'target-row') && n.getAttribute('data-player') === id)[0];
const roRow = (screen, id) =>
  findAll(screen, (n) => hasClass(n, 'ro-row') && n.getAttribute('data-player') === id)[0];

beforeEach(() => {
  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  resetState();
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 });
});

afterEach(() => {
  mock.timers.reset();
});

// ---- live lot + theme + turn order + no code/IA ----------------------------

test('the live screen shows a compact theme and lot progress header, the starter in the lot stub and no internal jargon', () => {
  const items = itemsOf(['Goku', 'Vegeta']);
  const screen = mountDemo({ players: PLAYERS.slice(0, 2), items });

  const head = firstClass(screen, 'lote-head');
  assert.ok(head, 'the compact lot header is missing');
  assert.equal(head.getAttribute('aria-labelledby'), 'titulo-lote');
  const h1 = byId(screen, 'titulo-lote');
  assert.ok(h1, 'the screen-reader heading is missing');
  assert.equal(h1.tagName, 'H1');
  assert.equal(h1.className, 'sr-only');
  assert.equal(text(h1), 'Subasta en juego');
  assert.equal(text(firstClass(head, 'lote-tema__lab')), 'Tema');
  assert.equal(text(firstClass(head, 'lote-tema__name')), 'Personajes de Dragon Ball');
  const progress = firstClass(head, 'lote-progress');
  assert.ok(progress, 'the lot progress pill is missing');
  assert.equal(text(firstClass(progress, 'lote-progress__num')), '1');
  assert.equal(text(firstClass(progress, 'lote-progress__label')), 'de 2');
  assert.equal(progress.getAttribute('aria-label'), 'Lote 1 de 2');

  assert.equal(firstClass(screen, 'theme'), undefined, 'the standalone theme card must be gone');
  assert.equal(firstClass(screen, 'kicker'), undefined, 'the red kicker pill must be gone');
  assert.equal(firstClass(screen, 'toques'), undefined, 'the 1-toque strip must be gone');
  assert.equal(firstClass(screen, 'order-bar'), undefined, 'the order chips row must be gone');
  assert.equal(text(firstClass(screen, 'item-name')), 'Goku');
  assert.equal(text(firstClass(screen, 'stub-label')), 'Arranca con');
  assert.equal(text(firstClass(screen, 'stub-name')), 'Alex');
  assert.doesNotMatch(text(screen), /\bRegistro D\b|recomendado/i);

  const priceGroup = byAttr(screen, 'aria-label', 'Precio actual')[0];
  assert.ok(priceGroup, 'the live price group is missing');
  assert.equal(text(firstClass(priceGroup, 'live-value')), '$1');

  assert.equal(firstClass(screen, 'topbar-code'), undefined, 'the room code UI must be gone');
  assert.equal(firstClass(screen, 'register-btn'), undefined, 'the old register button must be gone');
  assert.doesNotMatch(text(screen), /\bIA\b|\bAI\b|inteligencia artificial/i);
});

test('the + / − buttons move the live price within 1 and the richest eligible player', () => {
  const items = itemsOf(['Goku']);
  const screen = mountDemo({ players: PLAYERS.slice(0, 1), items });
  const minus = byAttr(screen, 'aria-label', 'Restar 1 al precio vivo')[0];
  const plus = byAttr(screen, 'aria-label', 'Sumar 1 al precio vivo')[0];
  assert.equal(minus.disabled, true, 'price 1 cannot go lower');
  click(plus);
  assert.equal(liveValue(screen), '$2');
  click(byAttr(screen, 'aria-label', 'Restar 1 al precio vivo')[0]);
  assert.equal(liveValue(screen), '$1');
  for (let i = 0; i < 30; i += 1) {
    const btn = byAttr(screen, 'aria-label', 'Sumar 1 al precio vivo')[0];
    if (!btn.disabled) click(btn);
  }
  assert.equal(liveValue(screen), '$20', 'the live price caps at the available money');
});

// ---- disabled players with visible reasons + blocking message --------------

test('full and broke players are disabled with visible reasons and their Máx $', () => {
  const { items, demoLots } = fullAndBrokeFixture();
  const screen = mountDemo({ players: PLAYERS, items, demoLots });
  assert.equal(text(firstClass(screen, 'item-name')), 'Goku');

  const pau = targetRow(screen, 'pau');
  assert.equal(pau.disabled, true);
  assert.equal(text(firstClass(pau, 'target-state')), 'Lleno: 4 de 4 lugares');
  assert.equal(text(firstClass(pau, 'd-max')), 'Máx $0');
  assert.equal(text(firstClass(pau, 'mr-left')), 'Le queda$0');

  const mari = targetRow(screen, 'mari');
  assert.equal(mari.disabled, false);
  assert.equal(text(firstClass(mari, 'd-max')), 'Máx $5');
  assert.equal(text(firstClass(mari, 'mr-left')), 'Le queda$5');

  // A player with $0 is disabled with the «Sin dinero» reason.
  const brokeItems = itemsOf(['A', 'B']);
  const brokeLots = [
    { index: 0, name: 'A', winner_id: 'mari', price: 20, auto: false },
    { index: 1, name: 'B', winner_id: null, price: 0, auto: false },
  ];
  const brokeScreen = mountDemo({ players: PLAYERS.slice(0, 2), items: brokeItems, demoLots: brokeLots });
  const mariBroke = targetRow(brokeScreen, 'mari');
  assert.equal(mariBroke.disabled, true);
  assert.equal(text(firstClass(mariBroke, 'target-state')), 'Sin dinero');
  assert.equal(text(firstClass(mariBroke, 'd-max')), 'Máx $0');
});

test('tapping a player whose money is below the live price shows the blocking message and does not save', () => {
  const { items, demoLots } = fullAndBrokeFixture();
  const screen = mountDemo({ players: PLAYERS, items, demoLots });
  // Raise the live price to $6 (Mari only has $5 left).
  for (let i = 0; i < 5; i += 1) {
    click(byAttr(screen, 'aria-label', 'Sumar 1 al precio vivo')[0]);
  }
  assert.equal(liveValue(screen), '$6');
  click(targetRow(screen, 'mari'));
  assert.equal(
    text(firstClass(screen, 'live-msg')),
    'Mari tiene máximo $5. Baja el precio para dárselo.',
  );
  assert.equal(text(firstClass(screen, 'item-name')), 'Goku', 'the lot did not advance');
  assert.equal(firstClass(screen, 'toast').hidden, true, 'no save toast was shown');
});

// ---- one tap saves at the live price, advances, 5 s undo -------------------

test('one tap saves the winner at the live price, advances to the next lot and offers a 5 s undo', async () => {
  const items = itemsOf(['Goku', 'Vegeta']);
  const screen = mountDemo({ players: PLAYERS.slice(0, 2), items });
  for (let i = 0; i < 3; i += 1) {
    click(byAttr(screen, 'aria-label', 'Sumar 1 al precio vivo')[0]);
  }
  assert.equal(liveValue(screen), '$4');
  click(targetRow(screen, 'alex'));
  await flushAll(3);

  assert.equal(text(firstClass(screen, 'item-name')), 'Vegeta', 'the lot advanced automatically');
  assert.equal(text(firstClass(screen, 'lote-progress__num')), '2');
  assert.equal(liveValue(screen), '$1', 'the live price resets for the next lot');

  const toast = firstClass(screen, 'toast');
  assert.equal(toast.hidden, false);
  assert.match(text(firstClass(toast, 'toast-text')), /^Goku → Alex por \$4 ·$/);
  const undo = firstClass(toast, 'toast-undo');
  assert.equal(undo.hidden, false);
  assert.equal(text(undo), 'Deshacer');

  // The history records the saved lot with its winner and price.
  const hist = firstClass(screen, 'hist-list');
  assert.match(text(hist), /Goku.*Alex.*\$4/);

  // Undo within 5 s brings the lot back and restores the money.
  click(undo);
  await flushAll(3);
  assert.equal(text(firstClass(screen, 'item-name')), 'Goku');
  assert.equal(text(firstClass(screen, 'lote-progress__num')), '1');
  assert.equal(text(firstClass(targetRow(screen, 'alex'), 'mr-left')), 'Le queda$20');
  assert.equal(firstClass(screen, 'toast').hidden, true);
});

test('the undo toast hides by itself after 5 seconds', async () => {
  const items = itemsOf(['Goku', 'Vegeta']);
  const screen = mountDemo({ players: PLAYERS.slice(0, 2), items });
  click(targetRow(screen, 'alex'));
  await flushAll(3);
  assert.equal(firstClass(screen, 'toast').hidden, false);
  mock.timers.tick(5000);
  await flushAll(3);
  assert.equal(firstClass(screen, 'toast').hidden, true);
  assert.equal(text(firstClass(screen, 'item-name')), 'Vegeta', 'hiding the toast does not undo');
});

// ---- Últimos lotes strip ----------------------------------------------------

test('Últimos lotes shows the last 3 with Corregir and expands to all', () => {
  const items = itemsOf(['A', 'B', 'C', 'D', 'E', 'F']);
  const demoLots = items.map((item, index) => ({
    index,
    name: item.name,
    winner_id: index < 5 ? (index % 2 === 0 ? 'alex' : 'mari') : null,
    price: index < 5 ? 1 : 0,
    auto: false,
  }));
  const screen = mountDemo({ players: PLAYERS.slice(0, 2), items, demoLots });
  const rows = byClass(screen, 'hist-row');
  assert.equal(rows.length, 3, 'only the last 3 lots show by default');
  assert.deepEqual(
    rows.map((r) => text(firstClass(r, 'hist-item'))),
    ['E', 'D', 'C'],
  );
  const toggle = firstClass(screen, 'hist-toggle');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.equal(text(toggle), 'Ver todos (5)');
  assert.equal(byClass(screen, 'hist-fix').length, 3);

  click(toggle);
  assert.equal(byClass(screen, 'hist-row').length, 5);
  assert.equal(text(firstClass(screen, 'hist-toggle')), 'Ver menos');
  assert.equal(firstClass(screen, 'hist-toggle').getAttribute('aria-expanded'), 'true');

  click(firstClass(screen, 'hist-toggle'));
  assert.equal(byClass(screen, 'hist-row').length, 3);
});

test('history empty state explains there are no registered lots yet', () => {
  const screen = mountDemo({ players: PLAYERS.slice(0, 2), items: itemsOf(['Goku']) });
  assert.equal(text(firstClass(screen, 'hist-empty')), 'Todavía no hay lotes anotados.');
  assert.equal(firstClass(screen, 'hist-toggle'), undefined);
});

// ---- correction sheet: live recompute, invalid state, save -----------------

test('Corregir opens the sheet, recomputes money/slots live, blocks invalid states and saves the change', async () => {
  // Alex won 3 lots at $5 (money $5, 3 slots), Mari won lot D at $5.
  const names = ['A', 'B', 'C', 'D', 'E'];
  const items = itemsOf(names);
  const demoLots = items.map((item, index) => ({
    index,
    name: item.name,
    winner_id: index <= 2 ? 'alex' : index === 3 ? 'mari' : null,
    price: index <= 3 ? 5 : 0,
    auto: false,
  }));
  const screen = mountDemo({ players: PLAYERS.slice(0, 2), items, demoLots });
  const fixButtons = byClass(screen, 'hist-fix');
  const fixD = fixButtons.find((b) => b.getAttribute('data-lot') === '3');
  assert.ok(fixD, 'Corregir button for lot D is missing');
  click(fixD);

  const layer = byId(screen, 'fix-layer');
  assert.equal(layer.hidden, false);
  assert.equal(text(firstClass(layer, 'sheet-kicker')), 'Corrección');
  assert.doesNotMatch(text(layer), /\bRegistro D\b|recomendado/i);
  assert.equal(text(byId(screen, 'fix-title')), 'Corregir lote: D');
  assert.equal(text(byId(screen, 'fix-value')), '$5');

  // Switch the winner to Alex at the current $5: valid (4th slot, $0 left).
  const alexChip = findAll(byId(screen, 'fix-chips'), (n) => n.getAttribute?.('data-player') === 'alex')[0];
  assert.equal(alexChip.disabled, false);
  click(alexChip);
  assert.equal(text(byId(screen, 'fix-money')), '$0');
  assert.equal(text(byId(screen, 'fix-slot-count')), '4 de 4');
  assert.equal(byId(screen, 'fix-warn').hidden, true);
  assert.equal(byId(screen, 'fix-save').disabled, false);

  // Raise the price to $6: Alex only has $5 -> invalid note + blocked save.
  click(byId(screen, 'fix-plus'));
  assert.equal(text(byId(screen, 'fix-value')), '$6');
  assert.equal(text(byId(screen, 'fix-money')), '-$1');
  assert.equal(byId(screen, 'fix-money').classList.contains('is-over'), true);
  assert.equal(text(byId(screen, 'fix-warn')), 'Alex tiene máximo $5: baja el precio.');
  assert.equal(byId(screen, 'fix-warn').hidden, false);
  assert.equal(byId(screen, 'fix-save').disabled, true);
  click(byId(screen, 'fix-save'));
  assert.equal(byId(screen, 'fix-layer').hidden, false, 'an invalid change must not close the sheet');

  // Back to $5 and save: sheet closes, history updates, toast «Lote corregido».
  click(byId(screen, 'fix-minus'));
  click(byId(screen, 'fix-save'));
  await flushAll(3);
  assert.equal(byId(screen, 'fix-layer').hidden, true);
  const rowD = byClass(screen, 'hist-row').find((r) => text(firstClass(r, 'hist-item')) === 'D');
  assert.match(text(rowD), /Alex/);
  assert.match(text(rowD), /\$5/);
  assert.equal(text(firstClass(screen, 'toast-text')), 'Lote corregido: D → Alex por $5');
  assert.equal(firstClass(screen, 'toast-undo').hidden, true, 'a correction has no undo');
  // Alex is now full: the target row is disabled with the visible reason.
  const alexRow = targetRow(screen, 'alex');
  assert.equal(alexRow.disabled, true);
  assert.equal(text(firstClass(alexRow, 'target-state')), 'Lleno: 4 de 4 lugares');
});

test('the correction sheet blocks a winner who already has 4 slots and shows «(lleno)»', async () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F'];
  const items = itemsOf(names);
  const demoLots = items.map((item, index) => ({
    index,
    name: item.name,
    winner_id: index <= 3 ? 'alex' : index === 4 ? 'mari' : null,
    price: index <= 4 ? 1 : 0,
    auto: false,
  }));
  const screen = mountDemo({ players: PLAYERS.slice(0, 2), items, demoLots });
  const fixE = byClass(screen, 'hist-fix').find((b) => b.getAttribute('data-lot') === '4');
  click(fixE);
  const alexChip = findAll(byId(screen, 'fix-chips'), (n) => n.getAttribute?.('data-player') === 'alex')[0];
  assert.equal(alexChip.disabled, true);
  assert.equal(text(firstClass(alexChip, 'player-chip-full')), '(lleno)');
  // The currently selected Mari stays valid, so the sheet is not stuck.
  assert.equal(text(byId(screen, 'fix-title')), 'Corregir lote: E');
  assert.equal(byId(screen, 'fix-save').disabled, false);
});

test('Quitar registro asks inline for confirmation, can be cancelled, and returns the lot to pending', async () => {
  const names = ['A', 'B', 'C', 'D', 'E', 'F'];
  const items = itemsOf(names);
  const demoLots = items.map((item, index) => ({
    index,
    name: item.name,
    winner_id: index <= 2 ? 'alex' : index === 3 ? 'mari' : null,
    price: index <= 3 ? 1 : 0,
    auto: false,
  }));
  const screen = mountDemo({ players: PLAYERS.slice(0, 2), items, demoLots });
  // current pending is index 4; remove lot 3 (D) from history.
  const fixD = byClass(screen, 'hist-fix').find((b) => b.getAttribute('data-lot') === '3');
  click(fixD);
  click(byId(screen, 'fix-remove-btn'));
  assert.equal(byId(screen, 'fix-confirm').hidden, false);
  assert.equal(byId(screen, 'fix-remove-btn').hidden, true);
  assert.equal(
    text(byId(screen, 'fix-confirm-text')),
    '¿Quitar el registro de D? El lote vuelve a pendientes.',
  );

  // Cancel keeps the registration and the remove button.
  click(byId(screen, 'fix-cancel'));
  assert.equal(byId(screen, 'fix-confirm').hidden, true);
  assert.equal(byId(screen, 'fix-remove-btn').hidden, false);

  // Confirm removes it: D becomes pending, so the current lot rewinds to D.
  click(byId(screen, 'fix-remove-btn'));
  click(byId(screen, 'fix-confirm-yes'));
  await flushAll(3);
  assert.equal(byId(screen, 'fix-layer').hidden, true);
  assert.equal(text(firstClass(screen, 'item-name')), 'D');
  assert.equal(text(firstClass(screen, 'lote-progress__num')), '4');
  assert.equal(text(firstClass(screen, 'toast-text')), 'Registro quitado: D vuelve a pendientes');
  assert.equal(liveValue(screen), '$1');
  assert.equal(
    byClass(screen, 'hist-row').some((r) => text(firstClass(r, 'hist-item')) === 'D'),
    false,
  );
});

test('a rejected correction upsert keeps the correction sheet open and shows the warning', async () => {
  const room = baseRoomFixture();
  const screen = await mountRoom({ host: true, room, playerId: 'p1' });
  await flushAll(4);
  const fixA = byClass(screen, 'hist-fix').find((b) => b.getAttribute('data-lot') === '0');
  assert.ok(fixA, 'Corregir for lot A is missing');
  click(fixA);
  assert.equal(byId(screen, 'fix-layer').hidden, false);

  m.supabase.regUpsertError = { message: 'row level security' };
  click(byId(screen, 'fix-save'));
  await flushAll(5);

  assert.equal(byId(screen, 'fix-layer').hidden, false, 'the sheet must stay open on failure');
  const warning = byId(screen, 'fix-error');
  assert.ok(warning, 'a warning node inside the sheet is missing');
  assert.equal(warning.hidden, false);
  assert.match(text(warning), /No se pudo guardar/);
});

test('a rejected host removal keeps the correction sheet open and shows the warning', async () => {
  const room = baseRoomFixture();
  const screen = await mountRoom({ host: true, room, playerId: 'p1' });
  await flushAll(4);
  const fixA = byClass(screen, 'hist-fix').find((b) => b.getAttribute('data-lot') === '0');
  assert.ok(fixA, 'Corregir for lot A is missing');
  click(fixA);
  click(byId(screen, 'fix-remove-btn'));
  assert.equal(byId(screen, 'fix-confirm').hidden, false);

  m.supabase.rpcError = { message: 'not the host of this room' };
  click(byId(screen, 'fix-confirm-yes'));
  await flushAll(5);

  assert.equal(byId(screen, 'fix-layer').hidden, false, 'the sheet must stay open on failure');
  const warning = byId(screen, 'fix-error');
  assert.ok(warning, 'a warning node inside the sheet is missing');
  assert.equal(warning.hidden, false);
  assert.match(text(warning), /No se pudo guardar/);
  assert.equal(
    byClass(screen, 'hist-row').some((r) => text(firstClass(r, 'hist-item')) === 'A'),
    true,
    'the lot registration is kept on failure',
  );
});

// ---- Mi mesa state + auto-assign callout -----------------------------------

test('Mi mesa shows the auto-assigned callout «Le tocó / Le costó $0» and every player table when finished', () => {
  const names = Array.from({ length: 16 }, (_, i) => `Item ${i + 1}`);
  const items = itemsOf(names);
  const winners = [
    'alex', 'alex', 'alex', 'alex',
    'mari', 'mari', 'mari', 'mari',
    'pau', 'pau', 'pau', 'pau',
    'chuy', 'chuy', 'chuy', 'chuy',
  ];
  const demoLots = items.map((item, index) => ({
    index,
    name: item.name,
    winner_id: winners[index],
    price: winners[index] === 'chuy' ? 0 : 2,
    auto: winners[index] === 'chuy',
  }));
  const screen = mountDemo({ players: PLAYERS, items, demoLots });
  assert.equal(text(firstClass(screen, 'kicker')), 'Mi mesa');
  assert.equal(text(firstClass(screen, 'heading')), 'Sin subasta');
  assert.equal(text(firstClass(screen, 'stamp-num')), '4/4');
  assert.equal(text(firstClass(screen, 'stamp-label')), 'llenas');

  const card = firstClass(screen, 'auto-card');
  assert.ok(card, 'the auto-assignment callout is missing');
  assert.match(text(card), /Le tocó/);
  assert.match(text(card), /Chuy/);
  assert.match(text(card), /Le costó/);
  assert.match(text(card), /\$0/);

  const rows = byClass(screen, 'mesa-row');
  assert.equal(rows.length, 4);
  const chuyRow = rows.find((r) => text(firstClass(r, 'mr-name')) === 'Chuy');
  assert.match(text(chuyRow), /Gastó \$0/);
  assert.equal(byClass(chuyRow, 'mini--auto').length, 4);
  assert.equal(byClass(chuyRow, 'mini--auto')[0].className.includes('mini--auto'), true);
  assert.match(text(firstClass(chuyRow, 'mr-items')), /\$0/);
});

// ---- room mode: one tap writes subasta_registrations, host mirrors snapshot -

test('room mode writes the registration row, mirrors the new lot into rooms.config and auto-assigns the remainder', async () => {
  const catalog = itemsOf(['A', 'B', 'C']);
  const snap = {
    item_index: 2,
    players: [
      { id: 'host', name: 'Hosta', money: 16, items: itemsOf(['A', 'B', 'C', 'D']).map((it) => ({ name: it.name, cost: 1 })), slots: 4 },
      { id: 'p2', name: 'Beto', money: 20, items: [], slots: 4 },
    ],
    order: [0, 1],
    starter_index: 0,
    lots: [
      { index: 0, name: 'A', winner_id: 'host', price: 1, auto: false },
      { index: 1, name: 'B', winner_id: 'host', price: 1, auto: false },
      { index: 2, name: 'C', winner_id: 'host', price: 1, auto: false },
      { index: 3, name: 'D', winner_id: 'host', price: 1, auto: false },
      { index: 4, name: 'E', winner_id: null, price: 0, auto: false },
    ],
  };
  // 5 catalog items so the last pending lot is auto-assigned after Beto wins E.
  const items = itemsOf(['A', 'B', 'C', 'D', 'E']);
  const room = {
    id: 'CODE',
    state: 'playing',
    config: { game: 'subasta', auction_theme: 'Dragon Ball', catalog: items, game_state: snap },
  };
  const screen = await mountRoom({ host: true, room, roster: [] });
  assert.equal(text(firstClass(screen, 'item-name')), 'E');

  click(targetRow(screen, 'p2'));
  await flushAll(20);

  assert.equal(m.supabase.regUpserts.length, 1);
  const row = m.supabase.regUpserts[0];
  assert.equal(row.room_code, 'CODE');
  assert.equal(row.item_index, 4);
  assert.equal(row.player_id, 'host');
  assert.equal(row.winner_id, 'p2');
  assert.equal(row.price, 1);
  assert.equal(row.confirmed, true);

  const save = m.supabase.roomUpdates.find((p) => p.config);
  assert.ok(save, 'host never saved the mirrored snapshot');
  const savedLots = save.config.game_state.lots;
  assert.equal(savedLots[4].winner_id, 'p2');
  assert.equal(savedLots[4].price, 1);
  assert.equal(save.state, 'result');
  assert.equal(
    save.config.reveal_at,
    '1970-01-01T00:00:05.000Z',
    'finishing the game writes the shared reveal timestamp once',
  );
  assert.ok(m.goCalls.some((c) => c.name === 'subasta-end'));
  // The auto-assigned remainder still exists when there are extra catalog lots.
  assert.deepEqual(
    save.config.game_state.players.find((p) => p.id === 'p2').items,
    [{ name: 'E', cost: 1 }],
  );
});

test('room mode correction updates the registration row and removal deletes it', async () => {
  const items = itemsOf(['A', 'B', 'C', 'D', 'E']);
  const snap = {
    item_index: 4,
    players: [
      { id: 'host', name: 'Hosta', money: 18, items: [], slots: 4 },
      { id: 'p2', name: 'Beto', money: 18, items: [], slots: 4 },
    ],
    order: [0, 1],
    starter_index: 0,
    lots: [
      { index: 0, name: 'A', winner_id: 'host', price: 2, auto: false },
      { index: 1, name: 'B', winner_id: 'p2', price: 2, auto: false },
      { index: 2, name: 'C', winner_id: null, price: 0, auto: false },
      { index: 3, name: 'D', winner_id: null, price: 0, auto: false },
      { index: 4, name: 'E', winner_id: null, price: 0, auto: false },
    ],
  };
  const room = {
    id: 'CODE',
    state: 'playing',
    config: { game: 'subasta', auction_theme: 'Dragon Ball', catalog: items, game_state: snap },
  };
  m.supabase.registrations = [
    { room_code: 'CODE', item_index: 0, player_id: 'host', winner_id: 'host', price: 2, confirmed: true, created_at: '2026-01-01T00:00:00Z' },
    { room_code: 'CODE', item_index: 1, player_id: 'host', winner_id: 'p2', price: 2, confirmed: true, created_at: '2026-01-01T00:00:01Z' },
  ];
  const screen = await mountRoom({ host: true, room, roster: [] });
  await flushAll(6);

  // Correct lot B (index 1): change winner from Beto to Hosta at $3.
  const fixB = byClass(screen, 'hist-fix').find((b) => b.getAttribute('data-lot') === '1');
  assert.ok(fixB, 'Corregir for lot B is missing');
  click(fixB);
  const hostChip = findAll(byId(screen, 'fix-chips'), (n) => n.getAttribute?.('data-player') === 'host')[0];
  click(hostChip);
  click(byId(screen, 'fix-plus'));
  click(byId(screen, 'fix-plus'));
  assert.equal(text(byId(screen, 'fix-value')), '$4');
  // Hosta already has $2 on lot A: $4 total is fine, $5 would exceed... use $4.
  click(byId(screen, 'fix-save'));
  await flushAll(20);

  const lastUpsert = m.supabase.regUpserts.at(-1);
  assert.equal(lastUpsert.item_index, 1);
  assert.equal(lastUpsert.winner_id, 'host');
  assert.equal(lastUpsert.price, 4);
  const correctedSave = [...m.supabase.roomUpdates].reverse().find((p) => p.config);
  assert.equal(correctedSave.config.game_state.lots[1].winner_id, 'host');
  assert.equal(correctedSave.config.game_state.lots[1].price, 4);
  assert.equal(
    correctedSave.config.game_state.players.find((p) => p.id === 'host').money,
    14,
  );

  // Remove lot B: deletes its registration rows and returns the lot to pending.
  const fixB2 = byClass(screen, 'hist-fix').find((b) => b.getAttribute('data-lot') === '1');
  click(fixB2);
  click(byId(screen, 'fix-remove-btn'));
  click(byId(screen, 'fix-confirm-yes'));
  await flushAll(20);
  const clearCall = m.supabase.rpcCalls.find(
    (c) => c.name === 'subasta_clear_item' && c.args?.p_item_index === 1,
  );
  assert.ok(clearCall, 'host removal must clear the item through the scoped RPC');
  assert.deepEqual(clearCall.args, { p_code: 'CODE', p_item_index: 1 });
  assert.equal(
    m.supabase.registrations.some((r) => r.item_index === 1),
    false,
    'removing a lot must delete its registration rows',
  );
  assert.equal(
    m.supabase.registrations.some((r) => r.item_index === 0),
    true,
    'clearing one item must not delete registrations for another item',
  );
  const removedSave = [...m.supabase.roomUpdates].reverse().find((p) => p.config);
  assert.equal(removedSave.config.game_state.lots[1].winner_id, null);
  assert.equal(text(firstClass(screen, 'item-name')), 'B', 'the removed lot becomes the current pending lot');
});

// ---- realtime sync between phones ------------------------------------------

function channelHandler(table) {
  for (const ch of m.supabase.channels) {
    const hit = ch.handlers.find((h) => h.filter?.table === table);
    if (hit) return hit.cb;
  }
  return null;
}

function baseRoomFixture() {
  const items = itemsOf(['A', 'B', 'C', 'D', 'E']);
  return {
    id: 'CODE',
    state: 'playing',
    config: {
      game: 'subasta',
      auction_theme: 'Dragon Ball',
      catalog: items,
      game_state: {
        item_index: 2,
        players: [
          { id: 'p1', name: 'Ana', money: 18, items: [{ name: 'A', cost: 2 }], slots: 4 },
          { id: 'p2', name: 'Beto', money: 18, items: [{ name: 'B', cost: 2 }], slots: 4 },
        ],
        order: [0, 1],
        starter_index: 0,
        lots: [
          { index: 0, name: 'A', winner_id: 'p1', price: 2, auto: false },
          { index: 1, name: 'B', winner_id: 'p2', price: 2, auto: false },
          { index: 2, name: 'C', winner_id: null, price: 0, auto: false },
          { index: 3, name: 'D', winner_id: null, price: 0, auto: false },
          { index: 4, name: 'E', winner_id: null, price: 0, auto: false },
        ],
      },
    },
  };
}

test('a joiner sees a correction and a removal arriving over the rooms realtime channel', async () => {
  const room = baseRoomFixture();
  const screen = await mountRoom({ host: false, room, playerId: 'p2' });
  const handler = channelHandler('rooms');
  assert.ok(handler, 'the joiner subscribed to rooms');

  // Correction from the host: lot B now belongs to Ana at $3.
  const corrected = structuredClone(room);
  corrected.config.game_state.lots[1] = { index: 1, name: 'B', winner_id: 'p1', price: 3, auto: false };
  corrected.config.game_state.players = [
    { id: 'p1', name: 'Ana', money: 15, items: [{ name: 'A', cost: 2 }, { name: 'B', cost: 3 }], slots: 4 },
    { id: 'p2', name: 'Beto', money: 20, items: [], slots: 4 },
  ];
  handler({ eventType: 'UPDATE', new: { ...corrected } });
  assert.match(text(byClass(screen, 'hist-row')[0]), /Ana/);
  assert.match(text(byClass(screen, 'hist-row')[0]), /\$3/);
  assert.equal(text(firstClass(roRow(screen, 'p1'), 'mr-left')), 'Le queda$15');

  // Removal from the host: lot B returns to pending, so the current lot is B.
  const removed = structuredClone(corrected);
  removed.config.game_state.lots[1] = { index: 1, name: 'B', winner_id: null, price: 0, auto: false };
  removed.config.game_state.players = [
    { id: 'p1', name: 'Ana', money: 18, items: [{ name: 'A', cost: 2 }], slots: 4 },
    { id: 'p2', name: 'Beto', money: 20, items: [], slots: 4 },
  ];
  handler({ eventType: 'UPDATE', new: { ...removed } });
  assert.equal(text(firstClass(screen, 'item-name')), 'B');
  assert.equal(
    byClass(screen, 'hist-row').some((r) => text(firstClass(r, 'hist-item')) === 'B'),
    false,
  );
});

test('the host reacts to another phone registration/correction/removal events and mirrors them', async () => {
  const room = baseRoomFixture();
  m.supabase.registrations = [
    { room_code: 'CODE', item_index: 0, player_id: 'p1', winner_id: 'p1', price: 2, confirmed: true, created_at: '2026-01-01T00:00:00Z' },
    { room_code: 'CODE', item_index: 1, player_id: 'p2', winner_id: 'p2', price: 2, confirmed: true, created_at: '2026-01-01T00:00:01Z' },
  ];
  const screen = await mountRoom({ host: true, room, playerId: 'p1' });
  await flushAll();
  const handler = channelHandler('subasta_registrations');
  assert.ok(handler, 'the host subscribed to registrations');

  // Joiner (p2) corrects lot B: newest row from another player wins.
  m.supabase.registrations.push({
    room_code: 'CODE',
    item_index: 1,
    player_id: 'p2',
    winner_id: 'p1',
    price: 3,
    confirmed: true,
    created_at: '2026-01-01T00:00:09Z',
  });
  handler({ eventType: 'INSERT', new: m.supabase.registrations.at(-1) });
  await flushAll(12);
  let lastSave = [...m.supabase.roomUpdates].reverse().find((p) => p.config);
  assert.equal(lastSave.config.game_state.lots[1].winner_id, 'p1');
  assert.equal(lastSave.config.game_state.lots[1].price, 3);
  assert.match(text(byClass(screen, 'hist-row')[0]), /Ana/);

  // Joiner removes lot B: rows for index 1 disappear.
  m.supabase.registrations = m.supabase.registrations.filter((r) => r.item_index !== 1);
  handler({ eventType: 'DELETE', old: { item_index: 1, room_code: 'CODE' } });
  await flushAll(12);
  lastSave = [...m.supabase.roomUpdates].reverse().find((p) => p.config);
  assert.equal(lastSave.config.game_state.lots[1].winner_id, null);
  assert.equal(text(firstClass(screen, 'item-name')), 'B');
});

test('room mode undo deletes the registration row and the host mirrors the lot back to pending', async () => {
  const room = baseRoomFixture();
  const screen = await mountRoom({ host: true, room, playerId: 'p1' });
  await flushAll();
  const before = m.supabase.roomUpdates.length;
  click(targetRow(screen, 'p1'));
  await flushAll(15);
  assert.equal(m.supabase.regUpserts.length, 1);
  assert.equal(
    [...m.supabase.roomUpdates].reverse().find((p) => p.config).config.game_state.lots[2].winner_id,
    'p1',
  );
  assert.equal(text(firstClass(screen, 'item-name')), 'D');

  click(firstClass(firstClass(screen, 'toast'), 'toast-undo'));
  await flushAll(20);
  assert.ok(m.supabase.regDeletes >= 1, 'undo must delete the registration row');
  const undoFilters = m.supabase.regDeleteFilters.at(-1) ?? [];
  assert.ok(undoFilters.some(([col, val]) => col === 'room_code' && val === 'CODE'));
  assert.ok(undoFilters.some(([col, val]) => col === 'item_index' && val === 2));
  assert.ok(
    undoFilters.some(([col, val]) => col === 'player_id' && val === 'p1'),
    'undo must delete only the caller own row',
  );
  assert.equal(
    m.supabase.rpcCalls.filter((c) => c.name === 'subasta_clear_item').length,
    0,
    'normal undo uses own-row DELETE, not the host item-clear RPC',
  );
  const after = [...m.supabase.roomUpdates].reverse().find((p) => p.config);
  assert.equal(after.config.game_state.lots[2].winner_id, null);
  assert.equal(text(firstClass(screen, 'item-name')), 'C');
  assert.ok(m.supabase.roomUpdates.length > before);
});

test('host item-clear clears every phone row for that item through the scoped RPC and preserves invariants', async () => {
  const items = itemsOf(['A', 'B', 'C']);
  const room = {
    id: 'CODE',
    state: 'playing',
    config: {
      game: 'subasta',
      auction_theme: 'Dragon Ball',
      catalog: items,
      game_state: {
        item_index: 2,
        players: [
          { id: 'host', name: 'Hosta', money: 18, items: [{ name: 'A', cost: 2 }], slots: 4 },
          { id: 'p2', name: 'Beto', money: 17, items: [{ name: 'B', cost: 3 }], slots: 4 },
        ],
        order: [0, 1],
        starter_index: 0,
        lots: [
          { index: 0, name: 'A', winner_id: 'host', price: 2, auto: false },
          { index: 1, name: 'B', winner_id: 'p2', price: 3, auto: false },
          { index: 2, name: 'C', winner_id: null, price: 0, auto: false },
        ],
      },
    },
  };
  m.supabase.registrations = [
    { room_code: 'CODE', item_index: 0, player_id: 'host', winner_id: 'host', price: 2, confirmed: true, created_at: '2026-01-01T00:00:00Z' },
    { room_code: 'CODE', item_index: 1, player_id: 'host', winner_id: 'p2', price: 3, confirmed: true, created_at: '2026-01-01T00:00:01Z' },
    { room_code: 'CODE', item_index: 1, player_id: 'p2', winner_id: 'p2', price: 3, confirmed: true, created_at: '2026-01-01T00:00:02Z' },
  ];
  const screen = await mountRoom({ host: true, room, playerId: 'host' });
  await flushAll(8);

  const fixB = byClass(screen, 'hist-fix').find((b) => b.getAttribute('data-lot') === '1');
  click(fixB);
  click(byId(screen, 'fix-remove-btn'));
  click(byId(screen, 'fix-confirm-yes'));
  await flushAll(20);

  const clearCalls = m.supabase.rpcCalls.filter((c) => c.name === 'subasta_clear_item');
  assert.deepEqual(clearCalls, [{ name: 'subasta_clear_item', args: { p_code: 'CODE', p_item_index: 1 } }]);
  assert.equal(m.supabase.regDeletes, 0, 'host item-clear must use the RPC, not a broad table DELETE');
  assert.equal(m.supabase.registrations.some((r) => r.item_index === 1), false);
  assert.equal(m.supabase.registrations.some((r) => r.item_index === 0), true);
  const saved = [...m.supabase.roomUpdates].reverse().find((p) => p.config).config.game_state;
  assert.equal(saved.lots[0].winner_id, 'host');
  assert.equal(saved.lots[0].price, 2);
  assert.equal(saved.lots[1].winner_id, null);
  assert.equal(saved.lots[1].price, 0);
  assert.equal(saved.players.find((p) => p.id === 'host').money, 18);
  assert.equal(saved.players.find((p) => p.id === 'p2').money, 20);
  assert.deepEqual(saved.players.find((p) => p.id === 'p2').items, []);
});

test('a non-host room player gets the read-only live board and never writes registrations', async () => {
  const room = baseRoomFixture();
  m.supabase.registrations = [
    { room_code: 'CODE', item_index: 1, player_id: 'p1', winner_id: 'p2', price: 3, confirmed: true, created_at: '2026-01-01T00:00:01Z' },
  ];
  const screen = await mountRoom({ host: false, room, playerId: 'p2' });
  await flushAll(8);

  // Same board information: header, lot card, players with money and slots,
  // and «Últimos lotes» — but no controls at all.
  assert.equal(text(firstClass(screen, 'item-name')), 'C');
  assert.equal(text(firstClass(screen, 'lote-progress__num')), '3');
  assert.equal(byClass(screen, 'target-row').length, 0, 'no target buttons for a guest');
  assert.equal(byClass(screen, 'inline-step').length, 0, 'no live price stepper for a guest');
  assert.equal(byAttr(screen, 'aria-label', 'Sumar 1 al precio vivo').length, 0);
  assert.equal(byAttr(screen, 'aria-label', 'Restar 1 al precio vivo').length, 0);
  assert.equal(byClass(screen, 'hist-fix').length, 0, 'no Corregir buttons for a guest');
  assert.equal(byId(screen, 'fix-layer'), undefined, 'no correction sheet for a guest');
  assert.doesNotMatch(text(screen), /Corregir|Quitar/);
  assert.equal(
    text(firstClass(screen, 'ro-hint')),
    'Quien creó la sala anota quién se queda cada lote',
  );

  const ana = roRow(screen, 'p1');
  assert.ok(ana, 'the read-only player row is missing');
  assert.equal(text(firstClass(ana, 'mr-name')), 'Ana');
  assert.equal(text(firstClass(ana, 'mr-left')), 'Le queda$18');
  assert.equal(byClass(ana, 'slot').filter((n) => hasClass(n, 'full')).length, 1);
  assert.equal(
    byClass(screen, 'hist-row').some((r) => text(firstClass(r, 'hist-item')) === 'B'),
    true,
    'the read-only history still shows recorded lots',
  );

  // Nothing on a guest phone ever writes registrations, the room or RPCs.
  assert.equal(m.supabase.regUpserts.length, 0);
  assert.equal(m.supabase.regDeletes, 0);
  assert.equal(m.supabase.rpcCalls.length, 0);
  assert.equal(m.supabase.roomUpdates.length, 0);

  // A registration realtime event only refreshes the shared board for a guest.
  const regHandler = channelHandler('subasta_registrations');
  assert.ok(regHandler, 'the guest subscribed to registration changes');
  regHandler({ eventType: 'INSERT', new: { room_code: 'CODE', item_index: 2 } });
  await flushAll(8);
  assert.equal(m.supabase.regUpserts.length, 0, 'a guest never upserts a registration');
  assert.equal(m.supabase.regDeletes, 0, 'a guest never deletes a registration');
});

test('in room mode the host keeps every control and plays as a normal target', async () => {
  const room = baseRoomFixture();
  const screen = await mountRoom({ host: true, room, playerId: 'p1' });
  await flushAll(8);

  const rows = byClass(screen, 'target-row');
  assert.equal(rows.length, 2, 'every player is a target, the host included');
  assert.ok(rows.some((r) => r.getAttribute('data-player') === 'p1'), 'the host is a normal target');
  assert.ok(byClass(screen, 'inline-step').length >= 2, 'the host keeps the live price stepper');
  assert.ok(byClass(screen, 'hist-fix').length > 0, 'the host keeps Corregir');
  assert.ok(byId(screen, 'fix-layer'), 'the host keeps the correction sheet');
  assert.equal(firstClass(screen, 'ro-hint'), undefined, 'the guest hint is not shown to the host');

  click(targetRow(screen, 'p1'));
  await flushAll(20);
  assert.equal(m.supabase.regUpserts.length, 1);
  assert.equal(m.supabase.regUpserts[0].winner_id, 'p1');
});

test('a failed host item-clear keeps the correction sheet open, keeps rows and shows the error', async () => {
  const items = itemsOf(['A', 'B', 'C']);
  const room = {
    id: 'CODE',
    state: 'playing',
    config: {
      game: 'subasta',
      auction_theme: 'Dragon Ball',
      catalog: items,
      game_state: {
        item_index: 2,
        players: [
          { id: 'host', name: 'Hosta', money: 18, items: [{ name: 'A', cost: 2 }], slots: 4 },
          { id: 'p2', name: 'Beto', money: 17, items: [{ name: 'B', cost: 3 }], slots: 4 },
        ],
        order: [0, 1],
        starter_index: 0,
        lots: [
          { index: 0, name: 'A', winner_id: 'host', price: 2, auto: false },
          { index: 1, name: 'B', winner_id: 'p2', price: 3, auto: false },
          { index: 2, name: 'C', winner_id: null, price: 0, auto: false },
        ],
      },
    },
  };
  m.supabase.registrations = [
    { room_code: 'CODE', item_index: 1, player_id: 'host', winner_id: 'p2', price: 3, confirmed: true, created_at: '2026-01-01T00:00:01Z' },
    { room_code: 'CODE', item_index: 1, player_id: 'p2', winner_id: 'p2', price: 3, confirmed: true, created_at: '2026-01-01T00:00:02Z' },
  ];
  const screen = await mountRoom({ host: true, room, playerId: 'host' });
  await flushAll(8);
  m.supabase.rpcError = { message: 'not the host of this room' };

  const fixB = byClass(screen, 'hist-fix').find((b) => b.getAttribute('data-lot') === '1');
  click(fixB);
  click(byId(screen, 'fix-remove-btn'));
  click(byId(screen, 'fix-confirm-yes'));
  await flushAll(20);

  assert.deepEqual(
    m.supabase.rpcCalls.filter((c) => c.name === 'subasta_clear_item'),
    [{ name: 'subasta_clear_item', args: { p_code: 'CODE', p_item_index: 1 } }],
  );
  assert.equal(byId(screen, 'fix-layer').hidden, false, 'failure must keep the correction sheet open');
  const warning = byId(screen, 'fix-error');
  assert.equal(warning.hidden, false);
  assert.match(text(warning), /No se pudo guardar/);
  assert.equal(
    m.supabase.registrations.filter((r) => r.item_index === 1).length,
    2,
    'the registration rows survive a rejected item-clear',
  );
  const configSaves = m.supabase.roomUpdates.filter((p) => p.config);
  assert.equal(configSaves.length, 0, 'a failed clear must not save a removed lot');
  assert.equal(
    byClass(screen, 'hist-row').some((r) => text(firstClass(r, 'hist-item')) === 'B'),
    true,
    'the lot stays recorded in Últimos lotes on failure',
  );
});

test('host startup clears stale registrations through item-clear RPC for each existing item only', async () => {
  const items = itemsOf(['A', 'B', 'C']);
  const room = {
    id: 'CODE',
    state: 'playing',
    config: { game: 'subasta', auction_theme: 'Dragon Ball', catalog: items },
  };
  m.supabase.registrations = [
    { room_code: 'CODE', item_index: 2, player_id: 'p2', winner_id: 'p2', price: 4, confirmed: true, created_at: '2026-01-01T00:00:01Z' },
    { room_code: 'CODE', item_index: 0, player_id: 'p2', winner_id: 'host', price: 2, confirmed: true, created_at: '2026-01-01T00:00:02Z' },
    { room_code: 'OTHER', item_index: 1, player_id: 'p2', winner_id: 'p2', price: 1, confirmed: true, created_at: '2026-01-01T00:00:03Z' },
  ];
  await mountRoom({
    host: true,
    room,
    playerId: 'host',
    roster: [
      { id: 'host', name: 'Hosta' },
      { id: 'p2', name: 'Beto' },
    ],
  });
  await flushAll(30);

  assert.deepEqual(
    m.supabase.rpcCalls
      .filter((c) => c.name === 'subasta_clear_item')
      .map((c) => c.args)
      .sort((a, b) => a.p_item_index - b.p_item_index),
    [
      { p_code: 'CODE', p_item_index: 0 },
      { p_code: 'CODE', p_item_index: 2 },
    ],
  );
  assert.equal(m.supabase.regDeletes, 0, 'startup clear must not use an open table DELETE');
  assert.deepEqual(
    m.supabase.registrations.map((r) => [r.room_code, r.item_index]),
    [['OTHER', 1]],
    'other rooms stay untouched',
  );
});

// ---- host conflict feedback on rejected reconcile candidates --------------

test('the host sees a conflict status when every reconcile candidate is rejected', async () => {
  const items = itemsOf(['A', 'B']);
  const room = {
    id: 'CODE',
    state: 'playing',
    config: {
      game: 'subasta',
      auction_theme: 'Dragon Ball',
      catalog: items,
      game_state: {
        item_index: 1,
        players: [
          { id: 'host', name: 'Hosta', money: 20, items: [], slots: 4 },
          { id: 'p2', name: 'Beto', money: 20, items: [], slots: 4 },
        ],
        order: [0, 1],
        starter_index: 0,
        lots: [
          { index: 0, name: 'A', winner_id: 'host', price: 20, auto: false },
          { index: 1, name: 'B', winner_id: null, price: 0, auto: false },
        ],
      },
    },
  };
  const screen = await mountRoom({ host: true, room, playerId: 'host' });
  await flushAll(6);

  // A guest row that would over-spend the already-broke host (lot A is $20).
  m.supabase.registrations.push({
    room_code: 'CODE',
    item_index: 1,
    player_id: 'p2',
    winner_id: 'host',
    price: 1,
    confirmed: true,
    created_at: '2026-01-01T00:00:01Z',
  });
  const handler = channelHandler('subasta_registrations');
  assert.ok(handler, 'the host subscribed to registrations');
  handler({ eventType: 'INSERT', new: m.supabase.registrations.at(-1) });
  await flushAll(10);

  assert.equal(text(firstClass(screen, 'live-msg')), 'Registro en conflicto descartado: B.');
  assert.equal(firstClass(screen, 'toast').hidden, true, 'no success toast for a rejected candidate');
});

test('the host suppresses the success toast when its own write is rejected in a mixed reconcile', async () => {
  const items = itemsOf(['A', 'B', 'C']);
  const room = {
    id: 'CODE',
    state: 'playing',
    config: {
      game: 'subasta',
      auction_theme: 'Dragon Ball',
      catalog: items,
      game_state: {
        item_index: 1,
        players: [
          { id: 'host', name: 'Hosta', money: 20, items: [], slots: 4 },
          { id: 'p2', name: 'Beto', money: 20, items: [], slots: 4 },
        ],
        order: [0, 1],
        starter_index: 0,
        lots: [
          { index: 0, name: 'A', winner_id: 'p2', price: 1, auto: false },
          { index: 1, name: 'B', winner_id: null, price: 0, auto: false },
          { index: 2, name: 'C', winner_id: null, price: 0, auto: false },
        ],
      },
    },
  };
  const screen = await mountRoom({ host: true, room, playerId: 'host' });
  await flushAll(6);

  // A guest correction the host hasn't mirrored yet: lot A moves to the host
  // for $20, leaving the host broke for its own tap on lot B.
  m.supabase.registrations.push({
    room_code: 'CODE',
    item_index: 0,
    player_id: 'p2',
    winner_id: 'host',
    price: 20,
    confirmed: true,
    created_at: '2026-01-01T00:00:01Z',
  });

  click(targetRow(screen, 'host'));
  await flushAll(20);

  assert.equal(firstClass(screen, 'toast').hidden, true, 'no success toast for a rejected host write');
  assert.match(text(firstClass(screen, 'live-msg')), /No quedó guardado/);
  assert.equal(text(firstClass(screen, 'item-name')), 'B', 'the rejected lot stays pending');
});

test('the Subasta game screen paints decorative auction-house layers that are hidden from assistive tech', () => {
  const items = itemsOf(['Goku', 'Vegeta']);
  const screen = mountDemo({ players: PLAYERS.slice(0, 2), items });

  for (const cls of ['auction-valance', 'auction-stage-frame', 'auction-plinth']) {
    const layer = firstClass(screen, cls);
    assert.ok(layer, `missing decorative background layer ${cls}`);
    assert.equal(layer.getAttribute('aria-hidden'), 'true', `${cls} must be aria-hidden`);
    assert.equal(layer.getAttribute('role'), null, `${cls} must not add a role`);
    assert.equal(layer.hasAttribute('tabindex'), false, `${cls} must not be focusable`);
    assert.equal(text(layer), '', `${cls} must carry no copy`);
    assert.equal(
      findAll(layer, (n) => n.tag === 'button' || n.tag === 'a' || n.tag === 'input').length,
      0,
      `${cls} must not contain interactive controls`,
    );
  }

  const lotStage = firstClass(screen, 'lot-stage');
  assert.ok(lotStage, 'the lot stage wrapper is missing');
  assert.equal(lotStage.contains(firstClass(screen, 'auction-plinth')), true);
  assert.equal(lotStage.contains(firstClass(screen, 'lote')), true);
  assert.equal(text(firstClass(screen, 'item-name')), 'Goku', 'the screen copy is unchanged');
});

test('the host keeps its success toast and shows a conflict status for another rejected candidate', async () => {
  const items = itemsOf(['A', 'B', 'C']);
  const room = {
    id: 'CODE',
    state: 'playing',
    config: {
      game: 'subasta',
      auction_theme: 'Dragon Ball',
      catalog: items,
      game_state: {
        item_index: 1,
        players: [
          { id: 'host', name: 'Hosta', money: 20, items: [], slots: 4 },
          { id: 'p2', name: 'Beto', money: 20, items: [], slots: 4 },
        ],
        order: [0, 1],
        starter_index: 0,
        lots: [
          { index: 0, name: 'A', winner_id: 'host', price: 15, auto: false },
          { index: 1, name: 'B', winner_id: null, price: 0, auto: false },
          { index: 2, name: 'C', winner_id: null, price: 0, auto: false },
        ],
      },
    },
  };
  const screen = await mountRoom({ host: true, room, playerId: 'host' });
  await flushAll(6);

  // An invalid guest candidate for lot C (unknown winner) is rejected while
  // the host's own tap on lot B lands.
  m.supabase.registrations.push({
    room_code: 'CODE',
    item_index: 2,
    player_id: 'p2',
    winner_id: 'ghost',
    price: 5,
    confirmed: true,
    created_at: '2026-01-01T00:00:01Z',
  });

  click(targetRow(screen, 'host'));
  await flushAll(20);

  assert.equal(firstClass(screen, 'toast').hidden, false, 'the host write still shows success');
  assert.match(text(firstClass(firstClass(screen, 'toast'), 'toast-text')), /B → Hosta por \$1/);
  assert.equal(text(firstClass(screen, 'live-msg')), 'Registro en conflicto descartado: C.');
});

test('in-game topbar names «Salir de la sala» for room games and «Juegos» for offline games', async () => {
  const demo = mountDemo({ players: PLAYERS.slice(0, 2), items: itemsOf(['Goku']) });
  const demoBack = firstClass(demo, 'back');
  assert.ok(demoBack, 'offline game topbar back missing');
  assert.equal(text(demoBack).trim(), 'Juegos');
  const demoAria = demoBack.getAttribute('aria-label');
  assert.ok(demoAria === null || demoAria === 'Juegos', 'accessible name must match visible text');
  assert.ok(byAttr(demoBack, 'data-icon', 'arrowLeft').length === 1, 'hub exit uses the back arrow');
  click(demoBack);
  assert.equal(globalThis.window.location.href, '/');

  const room = baseRoomFixture();
  const screen = await mountRoom({ host: true, room, playerId: 'p1' });
  const roomBack = firstClass(screen, 'back');
  assert.ok(roomBack, 'room game topbar back missing');
  assert.equal(text(roomBack).trim(), 'Salir de la sala');
  const roomAria = roomBack.getAttribute('aria-label');
  assert.ok(roomAria === null || roomAria === 'Salir de la sala', 'accessible name must match visible text');
  assert.ok(byAttr(roomBack, 'data-icon', 'leave').length === 1, 'room exit keeps the log-out icon');
});
