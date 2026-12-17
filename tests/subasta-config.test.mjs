import { test, beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { CARD_WARNING } from '../src/shared/text-privacy.js';

/**
 * Mounts the real src/games/subasta/screens/subasta-config.js with a tiny
 * fake DOM, fake Supabase and mocked shared modules. Asserts the cartelera
 * Subasta config screen through its rendered UI, states and saved payloads.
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
    removed: false,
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
      if (globalThis.__subastaConfigMocks) {
        globalThis.__subastaConfigMocks.appended.push(...flatten(kids));
      }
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
    remove() {
      this.removed = true;
    },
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

function findOne(node, match) {
  return findAll(node, match)[0] ?? null;
}

function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node !== 'object') return String(node);
  if (node.tagName === 'BR') return ' ';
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
const g = () => globalThis.__subastaConfigMocks;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name);
`;

const UI_SRC = `
const g = () => globalThis.__subastaConfigMocks;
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
const g = () => globalThis.__subastaConfigMocks;
export const state = g().state;
export function isRoomDeleted(payload) {
  return payload?.eventType === 'DELETE' || (!!payload?.old && !payload?.new);
}
export function startRoomHeartbeat(code) { g().heartbeatStarts.push(code); }
`;

const ICONS_SRC = `
const g = () => globalThis.__subastaConfigMocks;
const make = (cls) => g().el('svg', { class: cls || 'ic' });
export const icons = new Proxy({}, { get() { return (cls) => make(cls); } });
export const CATEGORY_ICONS = {};
`;

const OVERLAY_SRC = `
const g = () => globalThis.__subastaConfigMocks;
export function generatingOverlay(text = 'Creando el catálogo…') {
  const node = g().el('div', { class: 'gen-overlay', role: 'status', 'aria-live': 'polite' }, text);
  g().overlays.push(node);
  return node;
}
`;

const CONFIG_ICONS_SRC = `
const g = () => globalThis.__subastaConfigMocks;
export function helpIcon(cls = 'ic') {
  return g().el('svg', { class: cls, 'data-icon': 'help' });
}
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/state.js')) return STATE_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/components/generating-overlay.js')) return OVERLAY_SRC;
  if (url.endsWith('/src/games/subasta/config-icons.js')) return CONFIG_ICONS_SRC;
  if (url.endsWith('/src/games/subasta/subasta-config.css')) return 'export {};';
  return null;
}

// ---- fake supabase ---------------------------------------------------------

function makeSupabase() {
  const client = {
    channels: [],
    roomUpdates: [],
    roomReads: [],
    invokeCalls: [],
    initialRoom: { host_id: 'host', state: 'lobby', config: { game: 'subasta', recent_catalog: ['Goku'] } },
    readError: null,
    updateError: null,
    updateGate: null,
    invokeResult: { data: { ok: true, count: 18 }, error: null },
    from(table) {
      const q = { table, select: null, filters: [] };
      const resolveQuery = async () => {
        if (table === 'rooms') return { data: client.initialRoom, error: client.readError };
        return { data: null, error: null };
      };
      const builder = {
        select(cols) {
          q.select = cols;
          if (table === 'rooms') client.roomReads.push(cols);
          return builder;
        },
        eq(col, val) {
          q.filters.push(['eq', col, val]);
          return builder;
        },
        maybeSingle() {
          return resolveQuery();
        },
        single() {
          return resolveQuery();
        },
        update(payload) {
          client.roomUpdates.push({ table, payload });
          if (table === 'rooms' && client.initialRoom) {
            client.initialRoom = { ...client.initialRoom, ...payload };
          }
          const done = client.updateGate
            ? client.updateGate.then(() => ({ data: null, error: client.updateError }))
            : Promise.resolve({ data: null, error: client.updateError });
          return { eq: () => done };
        },
        delete() {
          return { eq: async () => ({ data: null, error: null }) };
        },
        then(onFulfilled, onRejected) {
          return resolveQuery().then(onFulfilled, onRejected);
        },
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
  appended: [],
  overlays: [],
  heartbeatStarts: [],
  el: makeEl,
  state: {
    roomCode: null,
    isHost: true,
    room: null,
    roomPlayers: [],
    playerId: null,
    playerName: null,
    playerAvatar: null,
    game: 'subasta',
    channel: null,
    notice: null,
  },
  supabase: makeSupabase(),
};
globalThis.__subastaConfigMocks = m;

Object.defineProperty(globalThis, 'document', {
  value: {
    activeElement: null,
    createElement(tag) {
      return makeNode(tag);
    },
    addEventListener() {},
    removeEventListener() {},
    querySelector() {
      return null;
    },
    body: {
      append(...kids) {
        m.appended.push(...flatten(kids));
      },
    },
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => null, setItem() {}, removeItem() {} },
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

await import('../src/games/subasta/screens/subasta-config.js');

// ---- helpers ---------------------------------------------------------------

const flush = async (turns = 6) => {
  for (let i = 0; i < turns; i += 1) await new Promise((r) => setImmediate(r));
};

const PLAYERS = [
  { id: 'p1', name: 'Mari', avatar: 'star' },
  { id: 'p2', name: 'Chuy', avatar: 'pizza' },
  { id: 'p3', name: 'Pau', avatar: 'ghost' },
  { id: 'p4', name: 'Alex', avatar: null },
];

function reset() {
  m.goCalls.length = 0;
  m.appended.length = 0;
  m.overlays.length = 0;
  m.heartbeatStarts.length = 0;
  for (const key of Object.keys(m.screens)) if (key !== 'subasta-config') delete m.screens[key];
  m.supabase = makeSupabase();
  globalThis.document.activeElement = null;
  Object.assign(m.state, {
    roomCode: 'ABCD',
    isHost: true,
    room: { id: 'ABCD', host_id: 'p1', state: 'lobby', config: { game: 'subasta' } },
    roomPlayers: PLAYERS,
    playerId: 'p1',
    playerName: 'Mari',
    playerAvatar: 'star',
    game: 'subasta',
    channel: null,
    notice: null,
  });
}

async function mount({ players = PLAYERS } = {}) {
  m.state.roomPlayers = players;
  const root = m.screens['subasta-config']();
  await flush();
  return root;
}

const byId = (root, id) => findOne(root, (n) => n.id === id);
const byClass = (root, cls) => findAll(root, (n) => n.classList?.contains(cls));
const byAria = (root, label) => findOne(root, (n) => n.getAttribute?.('aria-label') === label);
const byAriaHidden = (root) => findAll(root, (n) => n.getAttribute?.('aria-hidden') === 'true');

function setInput(input, value, event = 'input') {
  input.value = value;
  input.dispatchEvent({ type: event });
}

beforeEach(() => {
  reset();
});

// ---- screen structure & copy ------------------------------------------------

test('config screen root is tagged data-game="subasta" so the shared no-cone rule covers it', async () => {
  const root = await mount();
  assert.equal(root.getAttribute('data-game'), 'subasta', 'config root must carry the Subasta hook');
  assert.ok(root.classList.contains('screen'), 'config root is the .screen element');
});

test('config screen renders the cartelera layout with exact copy and no IA or room-code UI', async () => {
  const root = await mount();

  const copy = allCopy(root).join('\n');
  assert.doesNotMatch(copy, /\bIA\b|\bAI\b|inteligencia artificial/i, 'visible IA copy is forbidden');
  assert.doesNotMatch(copy, /sala pública|preguntar a la ia|categoría de la palabra/i);
  assert.doesNotMatch(copy, /comparte (este|el) código|copiar código|código de la sala/i);
  assert.equal(findOne(root, (n) => String(n.className ?? '').includes('room-code')), null);

  const topbar = findOne(root, (n) => n.classList?.contains('topbar'));
  assert.equal(norm(textOf(findOne(topbar, (n) => n.classList?.contains('topbar-title')))), 'Subasta');
  assert.equal(norm(textOf(findOne(topbar, (n) => n.classList?.contains('back')))), 'Volver');

  const head = byClass(root, 'head')[0];
  assert.ok(head);
  assert.equal(norm(textOf(byClass(root, 'kicker')[0])), 'Subasta · tema y catálogo');
  assert.equal(norm(textOf(byId(root, 'titulo-subasta'))), 'Configurar subasta');
  assert.equal(norm(textOf(byClass(root, 'head-sub')[0])), 'Escribe un tema');

  const form = byId(root, 'form-tema');
  assert.ok(form);
  assert.equal(form.hidden, false);
  const badge = byClass(root, 't-badge')[0];
  assert.equal(norm(textOf(badge)), 'Subasta');
  assert.ok(findOne(badge, (n) => n.tag === 'svg'));

  assert.equal(norm(textOf(byId(root, 'form-state-text'))), 'Tema de la subasta');
  const label = findOne(root, (n) => n.tag === 'label' && n.getAttribute('for') === 'tema');
  assert.ok(label, 'theme label must point at the input');
  assert.equal(norm(textOf(label)), 'Tema para la subasta');

  const input = byId(root, 'tema');
  assert.equal(input.getAttribute('type'), 'text');
  assert.equal(input.getAttribute('maxlength'), '60');
  assert.equal(input.getAttribute('placeholder'), 'Personajes de Dragon Ball');
  assert.equal(input.getAttribute('aria-label'), null);
  assert.equal(input.getAttribute('aria-describedby'), 'tema-help status-line');
  assert.equal(input.value, '');

  const help = byId(root, 'tema-help');
  assert.equal(norm(textOf(help)), 'Un tema claro da mejores ítems. Máx. 60 caracteres.');
  assert.ok(findOne(help, (n) => n.tag === 'strong'));

  const chips = byClass(root, 'chip');
  assert.equal(chips.length, 3);
  assert.deepEqual(chips.map((c) => norm(textOf(c))), ['Dragon Ball', 'Tacos mexicanos', 'Superhéroes']);
  assert.deepEqual(chips.map((c) => c.getAttribute('data-tema')), [
    'Personajes de Dragon Ball',
    'Tacos mexicanos',
    'Superhéroes',
  ]);
  assert.ok(findOne(root, (n) => n.getAttribute('role') === 'group' && n.getAttribute('aria-label') === 'Ejemplos de tema'));

  assert.equal(byClass(root, 'kind-chips').length, 0, 'lot kind chip row must be gone');
  assert.equal(byClass(root, 'kind-chip').length, 0);
  assert.equal(byClass(root, 'kind-label').length, 0);
  assert.equal(byClass(root, 'kind-mark').length, 0);
  assert.doesNotMatch(copy, /Tipo de lote/i);
  const tMain = findOne(form, (n) => n.classList?.contains('t-main'));
  const lastField = tMain.children[tMain.children.length - 1];
  assert.equal(lastField.getAttribute('aria-label'), 'Ejemplos de tema');

  assert.equal(norm(textOf(byId(root, 'char-count'))), '0');
  const rules = byClass(root, 'rules')[0];
  assert.ok(rules);
  assert.match(
    norm(textOf(byClass(root, 'rules-copy')[0])),
    /Reglas para todos.*Todos tienen \$20 y 4 espacios.*\(4 jugadores\)/,
  );
  assert.equal(byClass(root, 'rules-slots')[0].children.length, 4);

  const cta = byId(root, 'generar');
  assert.equal(cta.disabled, false);
  assert.equal(norm(textOf(byId(root, 'cta-label'))), 'Generar catálogo');
  const statusLine = byId(root, 'status-line');
  assert.equal(statusLine.hidden, true);
  assert.equal(statusLine.getAttribute('role'), 'alert');
  assert.equal(norm(textOf(byId(root, 'status-text'))), 'Escribe un tema de al menos 3 letras.');

  assert.equal(byId(root, 'ready').hidden, true);
  assert.equal(norm(textOf(byId(root, 'status-msg'))), 'Configurar subasta. Escribe un tema para armar el catálogo.');
});

test('topic input is text with inputmode and blocks card-like pastes and themes before saving or generating', async () => {
  const root = await mount();
  const input = byId(root, 'tema');
  assert.equal(input.getAttribute('type'), 'text');
  assert.equal(input.getAttribute('inputmode'), 'text');
  assert.equal(input.getAttribute('autocomplete'), 'off');

  let prevented = 0;
  input.dispatchEvent({
    type: 'paste',
    clipboardData: { getData: () => '4111 1111 1111 1111' },
    preventDefault() { prevented += 1; this.defaultPrevented = true; },
  });
  assert.equal(prevented, 1, 'card-like paste must be cancelled before truncation');
  assert.equal(input.value, '');
  assert.equal(byId(root, 'status-line').hidden, false);
  assert.equal(norm(textOf(byId(root, 'status-line'))), CARD_WARNING);
  assert.equal(norm(textOf(byId(root, 'tema-help'))), CARD_WARNING);

  setInput(input, '4111-1111-1111-1111');
  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();
  assert.equal(m.supabase.roomUpdates.length, 0, 'card-like theme must never reach room storage');
  assert.equal(m.supabase.invokeCalls.length, 0, 'card-like theme must never generate a catalog');
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  assert.equal(norm(textOf(byId(root, 'status-line'))), CARD_WARNING);

  setInput(input, 'Ale123 Jugador99 Migthy-0');
  assert.equal(byId(root, 'status-line').hidden, true);
  assert.equal(input.getAttribute('aria-invalid'), null);
});

test('character counter updates live and chips fill the theme, clear the error and focus the input', async () => {
  const root = await mount();
  const input = byId(root, 'tema');
  const count = byId(root, 'char-count');

  setInput(input, 'Dragon Ball');
  assert.equal(norm(textOf(count)), '11');

  // Trigger the validation error, then clear it with a chip.
  setInput(input, 'ab');
  byId(root, 'generar').dispatchEvent({ type: 'click' });
  assert.equal(byId(root, 'status-line').hidden, false);

  const chips = byClass(root, 'chip');
  chips[1].dispatchEvent({ type: 'click' });
  assert.equal(input.value, 'Tacos mexicanos');
  assert.equal(norm(textOf(count)), '15');
  assert.equal(byId(root, 'status-line').hidden, true);
  assert.equal(byId(root, 'form-tema').classList.contains('is-error'), false);
  assert.equal(input.getAttribute('aria-invalid'), null);
  assert.equal(globalThis.document.activeElement, input);
});

// ---- validation error state -------------------------------------------------

test('short theme enters the error state with exact gold copy, no helper under CTA and no network calls', async () => {
  const root = await mount();
  const input = byId(root, 'tema');
  setInput(input, 'DB');

  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();

  const form = byId(root, 'form-tema');
  assert.equal(form.classList.contains('is-error'), true);
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  assert.equal(norm(textOf(byId(root, 'form-state-text'))), 'Revisa el tema');
  assert.match(byClass(root, 't-state')[0].className, /t-state--warn/);
  assert.equal(
    norm(textOf(byId(root, 'tema-help'))),
    'Escribe al menos 3 letras para armar el catálogo.',
  );
  const line = byId(root, 'status-line');
  assert.equal(line.hidden, false);
  assert.equal(norm(textOf(line)), 'Escribe un tema de al menos 3 letras.');
  assert.ok(findOne(line, (n) => n.tag === 'svg'));
  assert.equal(norm(textOf(byId(root, 'status-msg'))), 'Error: escribe un tema de al menos 3 letras.');
  assert.equal(m.supabase.roomUpdates.length, 0);
  assert.equal(m.supabase.invokeCalls.length, 0);
  assert.equal(byId(root, 'generar').disabled, false);

  // Typing a valid theme clears the validation error.
  setInput(input, 'Dragon Ball');
  assert.equal(byId(root, 'status-line').hidden, true);
  assert.equal(form.classList.contains('is-error'), false);
  assert.equal(input.getAttribute('aria-invalid'), null);
  assert.equal(
    norm(textOf(byId(root, 'tema-help'))),
    'Un tema claro da mejores ítems. Máx. 60 caracteres.',
  );
  assert.equal(norm(textOf(byId(root, 'form-state-text'))), 'Tema de la subasta');
});

test('Enter submits the form and an empty theme stays blocked', async () => {
  const root = await mount();
  const input = byId(root, 'tema');
  input.dispatchEvent({ type: 'keydown', key: 'Enter' });
  await flush();
  assert.equal(byId(root, 'status-line').hidden, false);
  assert.equal(m.supabase.invokeCalls.length, 0);

  setInput(input, 'Superhéroes');
  input.dispatchEvent({ type: 'keydown', key: 'Enter' });
  await flush();
  assert.equal(m.supabase.invokeCalls.length, 1);
});

// ---- catalog request payload -----------------------------------------------

test('catalog request sends only room_code (no kind field) and saves the theme', async () => {
  const root = await mount();
  setInput(byId(root, 'tema'), 'Tacos mexicanos');
  m.supabase.invokeResult = { data: { ok: true, count: 14 }, error: null };
  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();

  assert.deepEqual(m.supabase.invokeCalls, [
    { name: 'subasta-catalog', opts: { body: { room_code: 'ABCD' } } },
  ]);
  const body = m.supabase.invokeCalls[0].opts.body;
  assert.deepEqual(Object.keys(body), ['room_code']);
  assert.equal('kind' in body, false);
  const save = m.supabase.roomUpdates.find((u) => u.table === 'rooms');
  assert.equal(save.payload.config.game, 'subasta');
  assert.deepEqual(save.payload.config.recent_catalog, ['Goku']);
  assert.equal(save.payload.config.auction_theme, 'Tacos mexicanos');
  assert.equal(typeof save.payload.config.catalog_generating_since, 'string');
  assert.ok(!Number.isNaN(Date.parse(save.payload.config.catalog_generating_since)));
});

// ---- generating state, ready state & entering the auction ------------------

test('generate saves the theme into the fresh room config, shows the overlay, then ready with count and no catalog items', async () => {
  const root = await mount();
  const input = byId(root, 'tema');
  setInput(input, '  Personajes de Dragon Ball  ');

  let releaseInvoke;
  m.supabase.invokeResult = () =>
    new Promise((resolve) => {
      releaseInvoke = resolve;
    });

  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();

  const cta = byId(root, 'generar');
  assert.equal(cta.disabled, true);
  assert.equal(norm(textOf(byId(root, 'cta-label'))), 'Generando…');
  assert.equal(m.overlays.length, 1);
  assert.ok(m.appended.includes(m.overlays[0]), 'overlay must be appended to the document');
  assert.equal(m.overlays[0].removed, false);
  assert.equal(norm(textOf(byId(root, 'status-msg'))), 'Creando el catálogo. Puede tardar hasta un minuto.');

  // Theme saved before invoking; config merge preserves existing keys.
  const save = m.supabase.roomUpdates.find((u) => u.table === 'rooms');
  assert.ok(save, 'rooms.update was not called');
  assert.equal(save.payload.config.game, 'subasta');
  assert.deepEqual(save.payload.config.recent_catalog, ['Goku']);
  assert.equal(save.payload.config.auction_theme, 'Personajes de Dragon Ball');
  assert.equal(typeof save.payload.config.catalog_generating_since, 'string');
  assert.ok(!Number.isNaN(Date.parse(save.payload.config.catalog_generating_since)));
  assert.deepEqual(m.supabase.invokeCalls, [
    { name: 'subasta-catalog', opts: { body: { room_code: 'ABCD' } } },
  ]);
  // Not playing yet while the catalog is still being built.
  assert.equal(
    m.supabase.roomUpdates.some((u) => u.payload.state === 'playing'),
    false,
  );

  assert.equal(typeof releaseInvoke, 'function');
  releaseInvoke({
    data: {
      ok: true,
      count: 18,
      catalog: [{ name: 'Goku', tier: 'popular' }, { name: 'Vegeta', tier: 'sabotaje' }],
    },
    error: null,
  });
  await flush();

  assert.equal(m.overlays[0].removed, true);
  const ready = byId(root, 'ready');
  assert.equal(ready.hidden, false);
  assert.equal(byId(root, 'stage-form').hidden, true);
  assert.equal(norm(textOf(byId(root, 'ready-title'))), 'Personajes de Dragon Ball');
  const readyText = norm(textOf(ready));
  assert.match(readyText, /Catálogo listo/);
  assert.match(readyText, /Tema elegido/);
  assert.match(readyText, /Tablero listo/);
  assert.match(readyText, /18 objetos secretos/);
  assert.match(readyText, /Lotes listos/);
  assert.doesNotMatch(readyText, /Lote 0\d/);
  assert.doesNotMatch(readyText, /Goku|Vegeta/, 'catalog items must never be rendered');
  assert.doesNotMatch(readyText, /\bIA\b|\bAI\b|inteligencia artificial|niveles|ocultos/i);
  const board = byClass(root, 'ready-board')[0];
  assert.ok(board, 'ready view must show the Tablero listo block');
  assert.equal(norm(textOf(byClass(root, 'ready-board-title')[0])), 'Tablero listo');
  assert.equal(norm(textOf(byId(root, 'ready-board-count'))), '18 objetos secretos');
  assert.ok(findOne(board, (n) => n.tag === 'svg'), 'board block must carry an icon');
  assert.equal(byClass(root, 'sealed-lots').length, 0);
  assert.equal(byClass(root, 'sealed-lot').length, 0);
  assert.equal(norm(textOf(byId(root, 'ready-count'))), '18');
  assert.equal(norm(textOf(byId(root, 'cta-label'))), 'Entrar a la subasta');
  assert.equal(byId(root, 'generar').disabled, false);
  assert.equal(norm(textOf(byId(root, 'status-msg'))), 'Catálogo listo. 18 objetos secretos en el tablero.');

  // Enter the auction: room goes playing and routes to the game once.
  cta.dispatchEvent({ type: 'click' });
  await flush();
  const enter = m.supabase.roomUpdates.find((u) => u.payload.state === 'playing');
  assert.ok(enter, 'enter auction must flip the room to playing');
  assert.ok(typeof enter.payload.started_at === 'string' && enter.payload.started_at.length > 0);
  assert.equal(enter.payload.config, undefined, 'entering must not rewrite the config');
  assert.deepEqual(m.goCalls, [{ name: 'subasta-game', params: {} }]);
  assert.equal(m.supabase.channels[0].unsubscribed, true);

  // A late realtime "playing" event cannot double route.
  const handler = m.supabase.channels[0].handlers[0].cb;
  handler({ eventType: 'UPDATE', new: { id: 'ABCD', state: 'playing' } });
  assert.equal(m.goCalls.length, 1);
});

test('ready view pluralizes the secret count (singular for 1) and announces it accurately', async () => {
  const root = await mount();
  setInput(byId(root, 'tema'), 'Dragon Ball');
  m.supabase.invokeResult = { data: { ok: true, count: 1 }, error: null };
  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();

  assert.equal(byId(root, 'ready').hidden, false);
  assert.equal(norm(textOf(byId(root, 'ready-board-title'))), 'Tablero listo');
  assert.equal(norm(textOf(byId(root, 'ready-board-count'))), '1 objeto secreto');
  assert.equal(norm(textOf(byId(root, 'ready-count'))), '1');
  assert.equal(norm(textOf(byId(root, 'status-msg'))), 'Catálogo listo. 1 objeto secreto en el tablero.');
  assert.doesNotMatch(norm(textOf(byId(root, 'ready'))), /Lote 0\d/);
});

test('server failures during generation hide the overlay, keep the theme and show friendly copy without IA', async () => {
  const root = await mount();
  const input = byId(root, 'tema');
  setInput(input, 'Personajes de Dragon Ball');
  m.supabase.invokeResult = {
    data: { ok: false, error: 'La IA no respondió (error 500). Intenta de nuevo o escribe otro tema.' },
    error: null,
  };

  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();

  assert.equal(m.overlays[0].removed, true);
  assert.equal(byId(root, 'ready').hidden, true);
  assert.equal(input.value, 'Personajes de Dragon Ball');
  const line = byId(root, 'status-line');
  assert.equal(line.hidden, false);
  const msg = norm(textOf(line));
  assert.ok(msg.length > 0);
  assert.doesNotMatch(msg, /\bIA\b|\bAI\b|inteligencia artificial/i);
  assert.match(msg, /No se pudo armar el catálogo/i);
  assert.equal(norm(textOf(byId(root, 'cta-label'))), 'Generar catálogo');
  assert.equal(byId(root, 'generar').disabled, false);
  assert.equal(m.supabase.roomUpdates.some((u) => u.payload.state === 'playing'), false);
  assert.equal(m.goCalls.length, 0);
});

test('invoke transport errors also show friendly copy and never mention IA', async () => {
  const root = await mount();
  setInput(byId(root, 'tema'), 'Tacos mexicanos');
  m.supabase.invokeResult = {
    data: null,
    error: { message: 'La IA llegó a su límite por ahora. Intenta de nuevo.' },
  };
  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();
  const msg = norm(textOf(byId(root, 'status-line')));
  assert.doesNotMatch(msg, /\bIA\b|\bAI\b|inteligencia artificial/i);
  assert.match(msg, /ocupado/i);
  assert.equal(byId(root, 'ready').hidden, true);
});

test('enter auction failure stays ready with friendly error and re-enables the CTA', async () => {
  const root = await mount();
  setInput(byId(root, 'tema'), 'Superhéroes');
  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();
  assert.equal(byId(root, 'ready').hidden, false);

  m.supabase.updateError = { message: 'La IA no respondió (error 500).' };
  // Only failing the enter update: first update already happened, so swap error
  // in after the ready state is painted.
  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();

  assert.equal(byId(root, 'ready').hidden, false);
  const line = byId(root, 'status-line');
  assert.equal(line.hidden, false);
  const msg = norm(textOf(line));
  assert.doesNotMatch(msg, /\bIA\b|\bAI\b|inteligencia artificial/i);
  assert.match(msg, /No se pudo entrar a la subasta/i);
  assert.equal(byId(root, 'generar').disabled, false);
  assert.equal(norm(textOf(byId(root, 'cta-label'))), 'Entrar a la subasta');
  assert.equal(m.goCalls.length, 0);
});

// ---- watcher & leave --------------------------------------------------------

test('realtime playing routes to the game once and cleans the overlay; deleting the room goes home with notice', async () => {
  const root = await mount();
  setInput(byId(root, 'tema'), 'Tacos mexicanos');
  m.supabase.invokeResult = () => new Promise(() => {}); // hang generating
  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();

  const channel = m.supabase.channels[0];
  assert.equal(channel.subscribed, true);
  assert.equal(m.state.channel, channel);
  const handler = channel.handlers[0].cb;
  assert.equal(channel.handlers[0].filter.table, 'rooms');

  // Another client flips the room to playing while we are generating.
  handler({ eventType: 'UPDATE', new: { id: 'ABCD', state: 'playing' } });
  assert.equal(m.overlays[0].removed, true);
  assert.equal(channel.unsubscribed, true);
  assert.deepEqual(m.goCalls, [{ name: 'subasta-game', params: {} }]);
  handler({ eventType: 'UPDATE', new: { id: 'ABCD', state: 'playing' } });
  assert.equal(m.goCalls.length, 1);

  // Room deleted: removes the overlay, sets the notice and goes home.
  reset();
  const root2 = await mount();
  setInput(byId(root2, 'tema'), 'Tacos mexicanos');
  m.supabase.invokeResult = () => new Promise(() => {});
  byId(root2, 'generar').dispatchEvent({ type: 'click' });
  await flush();
  const ch2 = m.supabase.channels[0];
  ch2.handlers[0].cb({ eventType: 'DELETE', old: { id: 'ABCD' }, new: null });
  assert.equal(m.overlays[0].removed, true);
  assert.equal(ch2.unsubscribed, true);
  assert.equal(m.state.notice, 'Quien creó la sala salió de la sala.');
  assert.deepEqual(m.goCalls, [{ name: 'home', params: {} }]);
});

test('back button cleans the overlay and channel, then returns to the lobby', async () => {
  const root = await mount();
  const back = findOne(root, (n) => n.classList?.contains('back'));
  const channel = m.supabase.channels[0];
  back.dispatchEvent({ type: 'click' });
  assert.equal(channel.unsubscribed, true);
  assert.equal(m.state.channel, null);
  assert.deepEqual(m.goCalls, [{ name: 'lobby', params: {} }]);
});

test('rules line uses the real player count with singular/plural', async () => {
  const root = await mount({ players: PLAYERS.slice(0, 1) });
  assert.match(norm(textOf(byClass(root, 'rules-copy')[0])), /\(1 jugador\)/);
  reset();
  const root3 = await mount({ players: PLAYERS.slice(0, 3) });
  assert.match(norm(textOf(byClass(root3, 'rules-copy')[0])), /\(3 jugadores\)/);
});

// ---- room heartbeat ---------------------------------------------------------

test('host config screen starts the room heartbeat; a joiner does not', async () => {
  await mount();
  assert.deepEqual(m.heartbeatStarts, ['ABCD']);

  reset();
  m.state.isHost = false;
  m.state.playerId = 'p2';
  await mount();
  assert.deepEqual(m.heartbeatStarts, []);
});

// ---- catalog timeout --------------------------------------------------------

test('catalog timeout restores the form with friendly copy, keeps the theme and ignores a late success', async (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 });
  const root = await mount();
  const input = byId(root, 'tema');
  setInput(input, 'Personajes de Dragon Ball');
  let releaseInvoke;
  m.supabase.invokeResult = () =>
    new Promise((resolve) => {
      releaseInvoke = resolve;
    });

  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();
  assert.equal(m.overlays.length, 1);
  assert.equal(norm(textOf(byId(root, 'cta-label'))), 'Generando…');

  // Still generating just before the 75 s limit.
  mock.timers.tick(74_999);
  await flush();
  assert.equal(norm(textOf(byId(root, 'cta-label'))), 'Generando…');
  assert.equal(byId(root, 'ready').hidden, true);

  mock.timers.tick(1);
  await flush();

  const timeoutCopy = 'Tardó demasiado en armar el catálogo. Intenta de nuevo.';
  assert.equal(m.overlays[0].removed, true);
  assert.equal(byId(root, 'ready').hidden, true);
  assert.equal(byId(root, 'stage-form').hidden, false);
  assert.equal(input.value, 'Personajes de Dragon Ball');
  const line = byId(root, 'status-line');
  assert.equal(line.hidden, false);
  assert.equal(norm(textOf(line)), timeoutCopy);
  assert.doesNotMatch(norm(textOf(line)), /\bIA\b|\bAI\b|inteligencia artificial/i);
  assert.equal(norm(textOf(byId(root, 'cta-label'))), 'Generar catálogo');
  assert.equal(byId(root, 'generar').disabled, false);

  // A late response after the timeout must never flip the form to ready.
  releaseInvoke({ data: { ok: true, count: 18 }, error: null });
  await flush();
  assert.equal(byId(root, 'ready').hidden, true);
  assert.equal(byId(root, 'stage-form').hidden, false);
  assert.equal(norm(textOf(byId(root, 'cta-label'))), 'Generar catálogo');
  assert.equal(norm(textOf(byId(root, 'status-line'))), timeoutCopy);
});


// ---- generating marker lifecycle -------------------------------------------

test('a failed generation clears the generating marker from the fresh config without dropping a catalog written meanwhile', async () => {
  const root = await mount();
  setInput(byId(root, 'tema'), 'Tacos mexicanos');
  const catalog = [{ name: 'Goku', note: 'El protagonista.', tier: 'popular' }];
  m.supabase.invokeResult = async () => {
    // Something else published a catalog while this attempt was failing.
    m.supabase.initialRoom = {
      ...m.supabase.initialRoom,
      config: {
        ...(m.supabase.initialRoom.config ?? {}),
        catalog,
        recent_catalog: ['Goku'],
        auction_items: 14,
      },
    };
    return { data: { ok: false, error: 'El generador de catálogos no dio suficientes ítems; intenta de nuevo.' }, error: null };
  };

  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();

  const updates = m.supabase.roomUpdates.filter((u) => u.table === 'rooms');
  assert.equal(updates.length, 2, 'theme+marker write, then marker-clear write');
  assert.equal(typeof updates[0].payload.config.catalog_generating_since, 'string');
  const cleared = updates[1].payload.config;
  assert.equal('catalog_generating_since' in cleared, false, 'failure must clear the marker');
  assert.deepEqual(cleared.catalog, catalog, 'clearing must preserve a concurrent catalog');
  assert.deepEqual(cleared.recent_catalog, ['Goku']);
  assert.equal(cleared.auction_theme, 'Tacos mexicanos');
  assert.equal(byId(root, 'ready').hidden, true);
  assert.equal(m.overlays[0].removed, true);
});

test('a timed-out generation clears the generating marker from the fresh config without dropping a catalog written meanwhile', async (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 });
  const root = await mount();
  setInput(byId(root, 'tema'), 'Personajes de Dragon Ball');
  const catalog = [{ name: 'Goku', note: 'El protagonista.', tier: 'popular' }];
  m.supabase.invokeResult = () => new Promise(() => {});

  byId(root, 'generar').dispatchEvent({ type: 'click' });
  await flush();
  assert.equal(typeof m.supabase.roomUpdates.find((u) => u.table === 'rooms').payload.config.catalog_generating_since, 'string');

  // The edge function succeeded after all while the client is still waiting.
  m.supabase.initialRoom = {
    ...m.supabase.initialRoom,
    config: { ...(m.supabase.initialRoom.config ?? {}), catalog, recent_catalog: ['Goku'], auction_items: 14 },
  };
  mock.timers.tick(75_000);
  await flush();

  const updates = m.supabase.roomUpdates.filter((u) => u.table === 'rooms');
  assert.equal(updates.length, 2, 'theme+marker write, then marker-clear write');
  const cleared = updates[1].payload.config;
  assert.equal('catalog_generating_since' in cleared, false, 'timeout must clear the marker');
  assert.deepEqual(cleared.catalog, catalog, 'timeout clearing must preserve the fresh catalog');
  assert.equal(cleared.auction_theme, 'Personajes de Dragon Ball');
});
