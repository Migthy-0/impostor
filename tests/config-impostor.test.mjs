import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { CARD_WARNING } from '../src/shared/text-privacy.js';

/**
 * Mounts the real src/games/impostor/screens/config.js with mocked DOM,
 * Supabase and shared modules. Asserts the cartelera config screen through
 * its rendered UI, its controls and the saved room config payload.
 */

// ---- tiny DOM --------------------------------------------------------------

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
      add(...tokens) {
        for (const t of tokens) if (t) classSet.add(t);
      },
      remove(...tokens) {
        for (const t of tokens) classSet.delete(t);
      },
      toggle(token, force) {
        const on = force === undefined ? !classSet.has(token) : Boolean(force);
        if (on) classSet.add(token);
        else classSet.delete(token);
        return on;
      },
      contains(token) {
        return classSet.has(token);
      },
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
      else if (key === 'for') this.htmlFor = String(v);
      else if (key.startsWith('data-')) {
        const prop = key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        this.dataset[prop] = String(v);
      }
    },
    getAttribute(k) {
      return this._attrs.has(k) ? this._attrs.get(k) : null;
    },
    hasAttribute(k) {
      return this._attrs.has(k);
    },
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
      ev.preventDefault ??= () => {
        ev.defaultPrevented = true;
      };
      for (const fn of [...(this._listeners.get(ev.type) ?? [])]) fn(ev);
      return !ev.defaultPrevented;
    },
    focus() {
      if (globalThis.document) globalThis.document.activeElement = this;
      this.dispatchEvent({ type: 'focus' });
    },
    blur() {
      if (globalThis.document?.activeElement === this) globalThis.document.activeElement = null;
      this.dispatchEvent({ type: 'blur' });
    },
    append(...kids) {
      this.children.push(...flatten(kids));
    },
    prepend(...kids) {
      this.children.unshift(...flatten(kids));
    },
    insertBefore(newNode, ref) {
      const idx = ref == null ? -1 : this.children.indexOf(ref);
      if (idx === -1) this.children.push(newNode);
      else this.children.splice(idx, 0, newNode);
      return newNode;
    },
    replaceChildren(...kids) {
      this.children = flatten(kids);
    },
    contains(other) {
      if (other === this) return true;
      return this.children.some((c) => c && typeof c === 'object' && c.contains?.(other));
    },
    remove() {},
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
      node.setAttribute(k === 'for' ? 'htmlFor' : k, v);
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

function findOne(node, match) {
  return findAll(node, match)[0] ?? null;
}

function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node !== 'object') return String(node);
  if ((node.children ?? []).length === 0) return node.textContent ?? '';
  return node.children.map(textOf).join('');
}

function norm(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

function allCopy(root) {
  const chunks = [];
  const walk = (node) => {
    if (!node) return;
    if (typeof node !== 'object') {
      chunks.push(String(node));
      return;
    }
    if (node.textContent) chunks.push(node.textContent);
    for (const attr of ['aria-label', 'placeholder', 'title']) {
      const v = node.getAttribute?.(attr);
      if (v) chunks.push(v);
    }
    for (const c of node.children ?? []) walk(c);
  };
  walk(root);
  return chunks;
}

// ---- module mocks ----------------------------------------------------------

const SUPABASE_SRC = `
const g = () => globalThis.__cfgMocks;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name);
`;

const UI_SRC = `
const g = () => globalThis.__cfgMocks;
export function registerScreen(name, render) { g().screens[name] = render; }
export function go(name, params = {}) { g().goCalls.push({ name, params }); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function topbar(backTo, label = 'Volver') {
  return g().el('nav', { class: 'topbar' },
    g().el('button', { class: 'btn ghost back', onclick: backTo }, g().el('span', {}, label)),
    g().el('button', { class: 'music-btn', type: 'button', 'aria-label': 'Música' }),
  );
}
export function musicButton() { return g().el('button', { class: 'music-btn' }); }
`;

const STATE_SRC = `
const g = () => globalThis.__cfgMocks;
export const state = g().state;
export const leaveRoom = async () => { g().leaveCalls += 1; };
export const startRoomHeartbeat = () => { g().heartbeats += 1; };
`;

const ICONS_SRC = `
const g = () => globalThis.__cfgMocks;
const make = (cls) => g().el('svg', { class: cls || 'ic' });
export const icons = new Proxy({}, { get() { return (cls) => make(cls); } });
export const CATEGORY_ICONS = {};
`;

const AVATAR_SRC = `
const g = () => globalThis.__cfgMocks;
export const colorFor = () => '#ff5f7e';
export const avatarBadge = (player, { el }) => el('span', { class: 'player-avatar' });
`;

const LIFECYCLE_SRC = `
export function onPageLeave() { return () => {}; }
`;

const CONFIG_ICONS_SRC = `
const g = () => globalThis.__cfgMocks;
export function diffIcon(level, cls = 'ic-inline') {
  return g().el('svg', { class: cls, 'data-icon': level });
}
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/state.js')) return STATE_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/avatars.js')) return AVATAR_SRC;
  if (url.endsWith('/src/shared/lifecycle.js')) return LIFECYCLE_SRC;
  if (url.endsWith('/src/games/impostor/config-icons.js')) return CONFIG_ICONS_SRC;
  if (url.endsWith('/src/games/impostor/config.css')) return 'export {};';
  return null;
}

// ---- fake supabase ---------------------------------------------------------

function makeSupabase() {
  const client = {
    channels: [],
    roomUpdates: [],
    invokeCalls: [],
    initialRoom: { host_id: 'host', state: 'lobby', config: { game: 'impostor' } },
    initialPlayers: [],
    updateError: null,
    updateGate: null,
    invokeResult: { data: { ok: true, round: { started_at: '2026-01-01T10:00:00.000Z' } }, error: null },
    from(table) {
      const q = { table, select: null, filters: [], orders: [] };
      const resolveQuery = async () => {
        if (table === 'rooms') return { data: client.initialRoom, error: null };
        if (table === 'players') return { data: client.initialPlayers, error: null };
        return { data: null, error: null };
      };
      const builder = {
        select(cols) { q.select = cols; return builder; },
        eq(col, val) { q.filters.push(['eq', col, val]); return builder; },
        order(col, opts) { q.orders.push([col, opts]); return builder; },
        single() { return resolveQuery(); },
        maybeSingle() { return resolveQuery(); },
        update(payload) {
          client.roomUpdates.push({ table, payload });
          const done = client.updateGate
            ? client.updateGate.then(() => ({ data: null, error: client.updateError }))
            : Promise.resolve({ data: null, error: client.updateError });
          return { eq: () => done };
        },
        delete() { return { eq: async () => ({ data: null, error: null }) }; },
        then(onFulfilled, onRejected) { return resolveQuery().then(onFulfilled, onRejected); },
      };
      return builder;
    },
    functions: {
      async invoke(name, opts) {
        client.invokeCalls.push({ name, opts });
        return typeof client.invokeResult === 'function'
          ? client.invokeResult(name, opts)
          : client.invokeResult;
      },
    },
    channel(name) {
      const ch = {
        name,
        handlers: [],
        subscribed: false,
        unsubscribed: false,
        on(type, filter, cb) {
          ch.handlers.push({ type, filter, cb });
          return ch;
        },
        subscribe() {
          ch.subscribed = true;
          return ch;
        },
        unsubscribe() {
          ch.unsubscribed = true;
          return ch;
        },
      };
      client.channels.push(ch);
      return ch;
    },
  };
  return client;
}

// ---- shared mock state -----------------------------------------------------

const m = {
  screens: {},
  goCalls: [],
  leaveCalls: 0,
  heartbeats: 0,
  el: makeEl,
  state: {
    roomCode: null,
    isHost: true,
    room: null,
    roomPlayers: [],
    playerId: null,
    playerName: null,
    playerAvatar: null,
    game: 'impostor',
    channel: null,
  },
  supabase: makeSupabase(),
};
globalThis.__cfgMocks = m;

const storage = {
  _store: {},
  getItem(key) { return this._store[key] ?? null; },
  setItem(key, value) { this._store[key] = String(value); },
  removeItem(key) { delete this._store[key]; },
};

Object.defineProperty(globalThis, 'document', {
  value: {
    activeElement: null,
    createElement(tag) { return makeNode(tag); },
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    body: { append() {} },
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
Object.defineProperty(globalThis, 'localStorage', {
  value: storage,
  configurable: true,
});
Object.defineProperty(globalThis, 'window', {
  value: { scrollTo() {} },
  configurable: true,
});

registerHooks({
  load(url, context, nextLoad) {
    const source = pickMock(url);
    if (source != null) return { format: 'module', shortCircuit: true, source };
    return nextLoad(url, context);
  },
});

await import('../src/games/impostor/screens/config.js');

// ---- helpers ---------------------------------------------------------------

const flush = async (turns = 4) => {
  for (let i = 0; i < turns; i += 1) await new Promise((r) => setImmediate(r));
};

const PLAYERS = [
  { id: 'p1', name: 'Mari', avatar: 'cat' },
  { id: 'p2', name: 'Pau', avatar: 'pizza' },
  { id: 'p3', name: 'Chuy', avatar: null },
  { id: 'p4', name: 'Ale', avatar: 'skull' },
];

function reset() {
  m.goCalls.length = 0;
  m.leaveCalls = 0;
  m.heartbeats = 0;
  storage._store = {};
  for (const key of Object.keys(m.screens)) if (key !== 'config') delete m.screens[key];
  m.supabase = makeSupabase();
  globalThis.document.activeElement = null;
  Object.assign(m.state, {
    roomCode: 'ABCD',
    isHost: true,
    room: { id: 'ABCD', host_id: 'p1', state: 'lobby', config: { game: 'impostor' } },
    roomPlayers: [],
    playerId: 'p1',
    playerName: 'Mari',
    playerAvatar: 'cat',
    game: 'impostor',
    channel: null,
  });
}

async function mount({ players = PLAYERS, roomConfig = { game: 'impostor' } } = {}) {
  m.supabase.initialPlayers = players;
  m.supabase.initialRoom = { host_id: players[0]?.id ?? 'host', state: 'lobby', config: roomConfig };
  const root = m.screens['config']();
  await flush();
  return root;
}

const byId = (root, id) => findOne(root, (n) => n.id === id);
const byClass = (root, cls) => findAll(root, (n) => n.classList?.contains(cls));
const byAria = (root, label) => findOne(root, (n) => n.getAttribute?.('aria-label') === label);
const byRole = (root, role) => findAll(root, (n) => n.getAttribute?.('role') === role);

function setInput(input, value, event = 'input') {
  input.value = value;
  input.dispatchEvent({ type: event });
}

beforeEach(() => {
  reset();
});

// ---- screen structure & copy ------------------------------------------------

test('config screen renders the cartelera layout with the exact copy and no dead code UI', async () => {
  const root = await mount();

  assert.equal(root.getAttribute('data-game'), 'impostor', 'config exposes the Impostor theme hook');
  assert.equal(findAll(root, (n) => n.classList?.contains('orn')).length, 1, 'gold ornament divider missing');
  assert.doesNotMatch(norm(allCopy(root).join(' ')), /\bhost\b/i, 'config must not state the host role');

  const copy = allCopy(root).join('\n');
  assert.doesNotMatch(copy, /\bIA\b|\bAI\b|inteligencia artificial/i, 'visible IA copy is forbidden');
  assert.doesNotMatch(copy, /sala pública|preguntar a la ia|categoría de la palabra/i);
  assert.doesNotMatch(copy, /comparte (este|el) código|copiar código|código de la sala/i);
  assert.equal(findOne(root, (n) => String(n.className ?? '').includes('room-code')), null);

  const head = byClass(root, 'head')[0];
  assert.deepEqual(
    head.children.map((c) => c.className),
    ['kicker', 'heading', 'orn', 'live-count', 'head-sub'],
  );
  assert.equal(norm(textOf(byClass(root, 'kicker')[0])), 'Ajustes de la partida');
  assert.equal(norm(textOf(byId(root, 'titulo-config'))), 'Configuración');
  assert.equal(
    norm(textOf(byClass(root, 'head-sub')[0])),
    'Elige palabra e impostores antes de repartir.',
  );
  assert.match(norm(textOf(byId(root, 'players-stamp'))), /4 en sala/);

  const topbar = findOne(root, (n) => n.classList?.contains('topbar'));
  assert.equal(norm(textOf(findOne(topbar, (n) => n.classList?.contains('topbar-title')))), 'Impostor');
  const topbarBack = findOne(topbar, (n) => n.classList?.contains('back'));
  assert.equal(norm(textOf(topbarBack)), 'Volver', 'host config returns to the lobby, not out of the room');

  const titles = byClass(root, 't-title').map((n) => norm(textOf(n)));
  assert.deepEqual(titles, [
    'Palabras de la ronda',
    'Impostores',
    'En la sala',
  ]);

  const label = findOne(root, (n) => n.classList?.contains('prompt-label'));
  assert.equal(norm(textOf(label)), '¿De qué quieres las palabras?');
  assert.equal(label.getAttribute('for'), 'prompt-input');
  const prompt = byId(root, 'prompt-input');
  assert.equal(prompt.getAttribute('placeholder'), 'Personajes de Dragon Ball');
  assert.equal(prompt.value, '');
  assert.equal(prompt.getAttribute('aria-describedby'), 'prompt-error');
  const err = byId(root, 'prompt-error');
  assert.equal(err.getAttribute('role'), 'alert');
  assert.equal(err.hidden, true);
  assert.equal(norm(textOf(err)), 'Escribe al menos 3 letras.');

  const radios = byRole(root, 'radio');
  assert.equal(radios.length, 3);
  assert.deepEqual(radios.map((r) => r.getAttribute('aria-label')), ['Fácil', 'Medio', 'Difícil']);
  assert.deepEqual(radios.map((r) => r.getAttribute('aria-checked')), ['true', 'false', 'false']);
  assert.deepEqual(radios.map((r) => r.tabIndex), [0, -1, -1]);
  assert.deepEqual(radios.map((r) => r.getAttribute('data-level')), ['easy', 'medium', 'hard']);
  assert.equal(byRole(root, 'radiogroup').length, 1);
  assert.equal(norm(textOf(byId(root, 'diff-caption'))), 'Fácil');
  assert.equal(radios[0].getAttribute('aria-labelledby'), null);
  assert.ok(findOne(radios[0], (n) => n.getAttribute?.('data-icon') === 'easy'));

  assert.equal(byId(root, 'vote-input'), null, 'vote time control must be gone');
  assert.equal(findOne(root, (n) => n.classList?.contains('switch-row')), null, 'reveal-on-eliminate switch must be gone');
  assert.doesNotMatch(copy, /votar|voto|expulsar|revelar impostor/i);

  const rows = findAll(byId(root, 'player-list'), (n) => n.tag === 'li');
  assert.equal(rows.length, 4);
  assert.match(norm(textOf(rows[0])), /Mari/);
  assert.match(norm(textOf(rows[0])), /tú/);

  assert.equal(norm(textOf(byId(root, 'start-label'))), 'Iniciar partida');
  assert.equal(byId(root, 'start-btn').getAttribute('aria-disabled'), 'true');
  assert.equal(
    norm(textOf(byId(root, 'start-hint'))),
    'Escribe de qué quieres las palabras para empezar',
  );
  assert.doesNotMatch(copy, /Guardar y volver/, 'the dead save-and-return copy is gone');
  assert.equal(
    findAll(root, (n) => n.tag === 'button' && norm(textOf(n)).includes('Iniciar partida')).length,
    1,
    'the config primary action is Iniciar partida',
  );
});

test('prompt is a text topic field and blocks card-like numbers before pasting, saving or starting', async () => {
  const root = await mount();
  const prompt = byId(root, 'prompt-input');
  const err = byId(root, 'prompt-error');
  assert.equal(prompt.getAttribute('type'), 'text');
  assert.equal(prompt.getAttribute('inputmode'), 'text');
  assert.equal(prompt.getAttribute('autocomplete'), 'off');

  let prevented = 0;
  prompt.dispatchEvent({
    type: 'paste',
    clipboardData: { getData: () => '4111 1111 1111 1111' },
    preventDefault() { prevented += 1; this.defaultPrevented = true; },
  });
  assert.equal(prevented, 1, 'card-like paste must be cancelled before truncation');
  assert.equal(prompt.value, '');
  assert.equal(err.hidden, false);
  assert.equal(norm(textOf(err)), CARD_WARNING);

  setInput(prompt, '4111-1111-1111-1111');
  assert.equal(norm(textOf(err)), CARD_WARNING);
  assert.equal(byId(root, 'start-btn').getAttribute('aria-disabled'), 'true');
  byId(root, 'start-btn').dispatchEvent({ type: 'click' });
  await flush(6);
  assert.equal(m.supabase.roomUpdates.length, 0, 'card-like theme must never reach room storage');
  assert.equal(m.supabase.invokeCalls.length, 0, 'card-like theme must never start a round');
  assert.equal(globalThis.localStorage.getItem('impostor:last-theme'), null);

  const topbar = findOne(root, (n) => n.classList?.contains('topbar'));
  findOne(topbar, (n) => n.classList?.contains('back')).dispatchEvent({ type: 'click' });
  await flush(8);
  assert.equal(m.supabase.roomUpdates.length, 0, 'Volver must not save a blocked theme');
  assert.equal(globalThis.localStorage.getItem('impostor:last-theme'), null);

  reset();
  const safe = await mount();
  const safePrompt = byId(safe, 'prompt-input');
  setInput(safePrompt, 'Ale123 Jugador99 Migthy-0');
  assert.equal(byId(safe, 'prompt-error').hidden, true);
  assert.equal(byId(safe, 'start-btn').getAttribute('aria-disabled'), null);
});

test('prompt shows the 3-letter error, stays hidden when valid, and clears the blocker', async () => {
  const root = await mount();
  const prompt = byId(root, 'prompt-input');
  const err = byId(root, 'prompt-error');
  const start = byId(root, 'start-btn');
  const hint = byId(root, 'start-hint');

  assert.equal(err.hidden, true);
  assert.equal(prompt.getAttribute('aria-invalid'), null);

  setInput(prompt, 'ab');
  assert.equal(err.hidden, false);
  assert.equal(prompt.getAttribute('aria-invalid'), 'true');
  assert.equal(norm(textOf(err)), 'Escribe al menos 3 letras.');
  assert.equal(start.getAttribute('aria-disabled'), 'true');
  assert.equal(norm(textOf(hint)), 'Escribe de qué quieres las palabras para empezar');

  setInput(prompt, 'abc');
  assert.equal(err.hidden, true);
  assert.equal(prompt.getAttribute('aria-invalid'), 'false');
  assert.equal(start.getAttribute('aria-disabled'), null);
  assert.equal(norm(textOf(hint)), '');

  setInput(prompt, '   ');
  assert.equal(err.hidden, false);
  assert.equal(start.getAttribute('aria-disabled'), 'true');
});

test('empty prompt on blur / start shows the error copy', async () => {
  const root = await mount();
  const prompt = byId(root, 'prompt-input');
  const err = byId(root, 'prompt-error');
  prompt.focus();
  prompt.blur();
  assert.equal(err.hidden, false);
  assert.equal(norm(textOf(err)), 'Escribe al menos 3 letras.');

  reset();
  const root2 = await mount();
  const btn = byId(root2, 'start-btn');
  // Even if a disabled-button click event reaches the handler, it must not deal.
  btn.dispatchEvent({ type: 'click' });
  await flush();
  assert.equal(byId(root2, 'prompt-error').hidden, false);
  assert.equal(m.supabase.invokeCalls.length, 0);
  assert.equal(m.goCalls.length, 0);
});

// ---- difficulty radiogroup --------------------------------------------------

test('difficulty radiogroup selects with click and arrow/Home/End keys (roving tabindex)', async () => {
  const root = await mount();
  const group = byRole(root, 'radiogroup')[0];
  const radios = byRole(root, 'radio');
  const easy = radios[0];
  const medium = radios[1];
  const hard = radios[2];
  const caption = byId(root, 'diff-caption');

  easy.focus();
  assert.equal(globalThis.document.activeElement, easy);

  let ev = { type: 'keydown', key: 'ArrowRight' };
  group.dispatchEvent(ev);
  assert.equal(ev.defaultPrevented, true);
  assert.equal(medium.getAttribute('aria-checked'), 'true');
  assert.equal(easy.getAttribute('aria-checked'), 'false');
  assert.equal(medium.tabIndex, 0);
  assert.equal(easy.tabIndex, -1);
  assert.equal(norm(textOf(caption)), 'Medio');
  assert.equal(globalThis.document.activeElement, medium);

  group.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(hard.getAttribute('aria-checked'), 'true');
  assert.equal(norm(textOf(caption)), 'Difícil');
  assert.equal(globalThis.document.activeElement, hard);

  group.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(easy.getAttribute('aria-checked'), 'true');
  assert.equal(norm(textOf(caption)), 'Fácil');

  group.dispatchEvent({ type: 'keydown', key: 'ArrowLeft' });
  assert.equal(hard.getAttribute('aria-checked'), 'true');

  group.dispatchEvent({ type: 'keydown', key: 'Home' });
  assert.equal(easy.getAttribute('aria-checked'), 'true');

  group.dispatchEvent({ type: 'keydown', key: 'End' });
  assert.equal(hard.getAttribute('aria-checked'), 'true');

  medium.dispatchEvent({ type: 'click' });
  assert.equal(medium.getAttribute('aria-checked'), 'true');
  assert.equal(norm(textOf(caption)), 'Medio');
  assert.equal(norm(textOf(byId(root, 'status-msg'))), 'Dificultad seleccionada: Medio.');
});

// ---- impostors stepper + warning + reveal -----------------------------------

test('impostors stepper warns past the ceiling and restores when lowered', async () => {
  const root = await mount({ players: PLAYERS.slice(0, 5).concat({ id: 'p5', name: 'Dany' }) });
  const gauge = byId(root, 'imp-gauge');
  const plus = byAria(root, 'Más impostores');
  const minus = byAria(root, 'Menos impostores');
  const warn = byId(root, 'imp-warn');
  const warnText = byId(root, 'imp-warn-text');
  const ticket = byId(root, 'imp-ticket');
  const hint = byId(root, 'start-hint');
  const start = byId(root, 'start-btn');
  const prompt = byId(root, 'prompt-input');
  setInput(prompt, 'Animales');

  assert.equal(norm(textOf(gauge)), '1');
  assert.equal(norm(textOf(byId(root, 'imp-stub-num'))), '1');
  assert.equal(norm(textOf(byId(root, 'imp-stub-small'))), '/5');
  assert.equal(norm(textOf(byId(root, 'imp-stub-label'))), 'impostor');
  assert.equal(warn.hidden, true);
  assert.equal(start.getAttribute('aria-disabled'), null);

  plus.dispatchEvent({ type: 'click' });
  assert.equal(norm(textOf(gauge)), '2');
  assert.equal(norm(textOf(byId(root, 'imp-stub-label'))), 'impostores');
  assert.equal(warn.hidden, true);
  assert.equal(start.getAttribute('aria-disabled'), null);

  plus.dispatchEvent({ type: 'click' });
  assert.equal(norm(textOf(gauge)), '3');
  assert.equal(warn.hidden, false);
  assert.equal(norm(textOf(warnText)), 'Con 5 jugadores caben hasta 2');
  assert.equal(gauge.classList.contains('danger'), true);
  assert.equal(ticket.classList.contains('is-danger'), true);
  assert.equal(start.getAttribute('aria-disabled'), 'true');
  assert.equal(norm(textOf(hint)), 'Demasiados impostores para la experiencia de juego');

  minus.dispatchEvent({ type: 'click' });
  assert.equal(norm(textOf(gauge)), '2');
  assert.equal(warn.hidden, true);
  assert.equal(gauge.classList.contains('danger'), false);
  assert.equal(ticket.classList.contains('is-danger'), false);
  assert.equal(start.getAttribute('aria-disabled'), null);
  assert.equal(norm(textOf(hint)), '');
});

test('3 players with 2 impostors shows the exact artboard warning and blocker', async () => {
  const root = await mount({ players: PLAYERS.slice(0, 3) });
  setInput(byId(root, 'prompt-input'), 'Animales de la selva');
  byAria(root, 'Más impostores').dispatchEvent({ type: 'click' });
  assert.equal(norm(textOf(byId(root, 'imp-warn-text'))), 'Con 3 jugadores caben hasta 1');
  assert.equal(byId(root, 'imp-warn').hidden, false);
  assert.equal(byId(root, 'imp-ticket').classList.contains('is-danger'), true);
  assert.equal(byId(root, 'start-btn').getAttribute('aria-disabled'), 'true');
  assert.equal(
    norm(textOf(byId(root, 'start-hint'))),
    'Demasiados impostores para la experiencia de juego',
  );
  assert.equal(byId(root, 'imp-stub-small').textContent || norm(textOf(byId(root, 'imp-stub-small'))), '/3');
});

// ---- players, blockers & start payload --------------------------------------

test('config primary starts the round directly, saving the config and recent words first', async () => {
  const root = await mount({
    players: PLAYERS,
    roomConfig: { game: 'impostor', recent_words: ['Goku', 'Vegeta'] },
  });
  setInput(byId(root, 'prompt-input'), '  Personajes de Dragon Ball  ');
  byRole(root, 'radio')[1].dispatchEvent({ type: 'click' }); // medium

  let releaseUpdate;
  m.supabase.updateGate = new Promise((resolve) => {
    releaseUpdate = resolve;
  });

  const startBtn = byId(root, 'start-btn');
  startBtn.dispatchEvent({ type: 'click' });
  await flush();

  assert.equal(norm(textOf(byId(root, 'start-label'))), 'Repartiendo…');
  assert.equal(startBtn.getAttribute('aria-disabled'), 'true');
  assert.equal(norm(textOf(byId(root, 'start-hint'))), '');
  assert.equal(norm(textOf(byId(root, 'status-msg'))), 'Guardando configuración…');

  releaseUpdate();
  await flush(8);

  const save = m.supabase.roomUpdates.find((u) => u.table === 'rooms');
  assert.ok(save, 'rooms.update was not called');
  assert.deepEqual(save.payload.config, {
    recent_words: ['Goku', 'Vegeta'],
    category: 'custom',
    impostors: 1,
    custom_category: 'Personajes de Dragon Ball',
    custom_level: 'medium',
  });
  assert.deepEqual(m.supabase.invokeCalls, [
    { name: 'start-round', opts: { body: { room_code: 'ABCD' } } },
  ], 'the config primary starts the round with the same start-round flow');
  assert.deepEqual(m.goCalls, [
    { name: 'countdown', params: { startedAt: '2026-01-01T10:00:00.000Z' } },
  ]);
  assert.equal(m.supabase.channels[0].unsubscribed, true);
  assert.equal(globalThis.localStorage.getItem('impostor:last-theme'), 'Personajes de Dragon Ball');
});

test('config primary stays aria-disabled below the minimum players with the same hint as the lobby', async () => {
  let root = await mount({ players: PLAYERS.slice(0, 2) });
  setInput(byId(root, 'prompt-input'), 'Personajes de Dragon Ball');
  const startBtn = byId(root, 'start-btn');
  assert.equal(startBtn.getAttribute('aria-disabled'), 'true');
  assert.equal(norm(textOf(byId(root, 'start-hint'))), 'Falta 1 jugador para empezar');
  startBtn.dispatchEvent({ type: 'click' });
  await flush(6);
  assert.equal(m.supabase.roomUpdates.length, 0, 'a blocked primary never writes or starts');
  assert.equal(m.supabase.invokeCalls.length, 0);
  assert.equal(m.goCalls.length, 0);

  reset();
  root = await mount({ players: PLAYERS.slice(0, 1) });
  setInput(byId(root, 'prompt-input'), 'Animales');
  assert.equal(byId(root, 'start-btn').getAttribute('aria-disabled'), 'true');
  assert.equal(norm(textOf(byId(root, 'start-hint'))), 'Faltan 2 jugadores para empezar');
  byId(root, 'start-btn').dispatchEvent({ type: 'click' });
  await flush(6);
  assert.equal(m.supabase.invokeCalls.length, 0);
  assert.equal(m.goCalls.length, 0);
});

test('config start-round failure shows the friendly Spanish hint, restores Iniciar partida and stays on config', async () => {
  const root = await mount();
  setInput(byId(root, 'prompt-input'), 'Personajes de Dragon Ball');
  m.supabase.invokeResult = {
    data: null,
    error: { message: 'La IA no respondió (error 500). Intenta de nuevo o elige una categoría de la lista.' },
  };
  const startBtn = byId(root, 'start-btn');
  startBtn.dispatchEvent({ type: 'click' });
  await flush(8);
  const hint = norm(textOf(byId(root, 'start-hint')));
  assert.match(hint, /No se pudo generar la palabra|No se pudo repartir/);
  assert.doesNotMatch(hint, /\bIA\b|\bAI\b|inteligencia artificial/i);
  assert.equal(norm(textOf(byId(root, 'start-label'))), 'Iniciar partida');
  assert.equal(startBtn.getAttribute('aria-disabled'), null, 'a failed start lets the host try again');
  assert.equal(m.goCalls.length, 0, 'a failed start never leaves the config screen');
  assert.equal(m.supabase.channels[0].unsubscribed, false);
});

test('config save error before starting shows the error, restores Iniciar partida and never invokes start-round', async () => {
  const root = await mount();
  setInput(byId(root, 'prompt-input'), 'Personajes de Dragon Ball');
  m.supabase.updateError = { message: 'boom' };
  byId(root, 'start-btn').dispatchEvent({ type: 'click' });
  await flush(8);
  assert.equal(norm(textOf(byId(root, 'start-hint'))), 'No se pudo guardar la configuración');
  assert.equal(norm(textOf(byId(root, 'start-label'))), 'Iniciar partida');
  assert.equal(byId(root, 'start-btn').getAttribute('aria-disabled'), null);
  assert.equal(m.supabase.invokeCalls.length, 0);
  assert.equal(m.goCalls.length, 0);
  assert.equal(m.supabase.channels[0].unsubscribed, false);
});

test('config Volver keeps edits saved, remembers the theme and returns to the lobby', async () => {
  const root = await mount({
    players: PLAYERS.slice(0, 5),
    roomConfig: { game: 'impostor', recent_words: ['Goku'] },
  });
  setInput(byId(root, 'prompt-input'), 'Animales de la selva');
  byRole(root, 'radio')[2].dispatchEvent({ type: 'click' }); // hard
  byAria(root, 'Más impostores').dispatchEvent({ type: 'click' }); // 2 impostors, 5 players

  const topbar = findOne(root, (n) => n.classList?.contains('topbar'));
  const back = findOne(topbar, (n) => n.classList?.contains('back'));
  back.dispatchEvent({ type: 'click' });
  await flush(8);

  const save = m.supabase.roomUpdates.find((u) => u.table === 'rooms');
  assert.ok(save, 'Volver must save the edited config');
  assert.deepEqual(save.payload.config, {
    recent_words: ['Goku'],
    category: 'custom',
    impostors: 2,
    custom_category: 'Animales de la selva',
    custom_level: 'hard',
  });
  assert.equal(m.supabase.invokeCalls.length, 0, 'Volver never starts a round');
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
  assert.equal(m.supabase.channels[0].unsubscribed, true);
  assert.equal(globalThis.localStorage.getItem('impostor:last-theme'), 'Animales de la selva');
});

test('config Volver with an invalid prompt skips saving instead of breaking the room config', async () => {
  const root = await mount({ roomConfig: { game: 'impostor', custom_category: 'Animales', category: 'custom' } });
  setInput(byId(root, 'prompt-input'), 'ab');
  const topbar = findOne(root, (n) => n.classList?.contains('topbar'));
  findOne(topbar, (n) => n.classList?.contains('back')).dispatchEvent({ type: 'click' });
  await flush(8);
  assert.equal(m.supabase.roomUpdates.length, 0, 'an invalid theme must never replace the saved config');
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

test('saved custom prompt and settings restore on mount', async () => {
  const root = await mount({
    roomConfig: {
      game: 'impostor',
      category: 'custom',
      custom_category: 'Animales de la selva',
      custom_level: 'hard',
      impostors: 2,
    },
    players: PLAYERS.slice(0, 5),
  });
  assert.equal(byId(root, 'prompt-input').value, 'Animales de la selva');
  assert.equal(norm(textOf(byId(root, 'diff-caption'))), 'Difícil');
  assert.equal(byRole(root, 'radio')[2].getAttribute('aria-checked'), 'true');
  assert.equal(norm(textOf(byId(root, 'imp-gauge'))), '2');
});

// ---- quick theme chips ------------------------------------------------------

test('quick theme chips render under the prompt with 3-5 party themes and start unselected', async () => {
  const root = await mount();
  const group = byRole(root, 'group').find((g) => g.getAttribute('aria-label') === 'Ejemplos de tema');
  assert.ok(group, 'quick theme chip group missing');

  const promptField = byClass(root, 'prompt-field')[0];
  assert.ok(findAll(promptField, (n) => n === group).length === 1, 'chips live under the prompt input');

  const chips = byClass(root, 'chip');
  assert.ok(chips.length >= 3 && chips.length <= 5, `expected 3-5 quick themes, got ${chips.length}`);
  assert.equal(chips.length, 5);
  const labels = chips.map((chip) => norm(textOf(chip)));
  assert.deepEqual(labels, [
    'Personajes de Dragon Ball',
    'Animales',
    'Comida mexicana',
    'Superhéroes',
    'Películas de Disney',
  ]);
  assert.deepEqual(
    chips.map((chip) => chip.getAttribute('data-tema')),
    labels,
    'each chip carries the theme it fills',
  );
  assert.ok(chips.every((chip) => chip.tag === 'button' && chip.getAttribute('type') === 'button'));
  assert.ok(chips.every((chip) => chip.getAttribute('aria-pressed') === 'false'));
  assert.equal(byId(root, 'prompt-input').getAttribute('placeholder'), 'Personajes de Dragon Ball');
});

test('tapping a quick theme fills the input, marks it selected with aria-pressed, and typing manually clears it', async () => {
  const root = await mount();
  const input = byId(root, 'prompt-input');
  const err = byId(root, 'prompt-error');
  const start = byId(root, 'start-btn');
  const chips = byClass(root, 'chip');

  // Validation behavior stays intact before the chip tap.
  setInput(input, 'ab');
  assert.equal(err.hidden, false);

  chips[1].dispatchEvent({ type: 'click' });
  assert.equal(input.value, 'Animales');
  assert.equal(err.hidden, true, 'a valid chip clears the 3-letter error');
  assert.equal(input.getAttribute('aria-invalid'), 'false');
  assert.equal(start.getAttribute('aria-disabled'), null, 'a chip makes the start payload valid without touching the flow');
  assert.equal(chips[1].getAttribute('aria-pressed'), 'true');
  assert.ok(chips.every((chip, i) => chip.getAttribute('aria-pressed') === (i === 1 ? 'true' : 'false')));
  assert.equal(globalThis.document.activeElement, input);
  assert.equal(m.supabase.invokeCalls.length, 0, 'tapping a chip only fills the field');
  assert.equal(m.goCalls.length, 0);

  // Tapping another chip moves the selection.
  chips[3].dispatchEvent({ type: 'click' });
  assert.equal(input.value, 'Superhéroes');
  assert.equal(chips[1].getAttribute('aria-pressed'), 'false');
  assert.equal(chips[3].getAttribute('aria-pressed'), 'true');

  // Typing manually clears the selected chip; length and validation stay untouched.
  assert.equal(input.getAttribute('maxlength'), '40');
  setInput(input, 'Animales de la selva');
  assert.ok(chips.every((chip) => chip.getAttribute('aria-pressed') === 'false'));
  assert.equal(input.value, 'Animales de la selva');
});
