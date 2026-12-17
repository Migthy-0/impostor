import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { titleMatches } from '../src/games/impostor/wiki-info.js';
import { describeWord } from '../src/games/impostor/descriptions.js';
import { CARD_WARNING } from '../src/shared/text-privacy.js';

/**
 * Mounts the real src/games/impostor/screens/card.js in Node by mocking its DOM/supabase/UI
 * dependencies with a module load hook, exactly like tests/lobby-sync.test.mjs.
 * `globalThis.fetch` is mocked per test; no real network happens. The info
 * sheet is exercised through the public UI (reveal card -> eye button), not
 * through card.js internals.
 */

// ---- minimal DOM / node stubs ---------------------------------------------

function flatten(kids) {
  return kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
}

function classList(node) {
  const tokens = () => new Set(String(node.className).split(/\s+/).filter(Boolean));
  return {
    add(...t) { node.className = [...new Set([...tokens(), ...t])].join(' '); },
    remove(...t) { const s = tokens(); for (const x of t) s.delete(x); node.className = [...s].join(' '); },
    contains(t) { return tokens().has(t); },
    toggle(t, force) {
      const s = tokens();
      const want = force === undefined ? !s.has(t) : force;
      if (want) s.add(t); else s.delete(t);
      node.className = [...s].join(' ');
      return want;
    },
  };
}

function makeNode(tag, attrs = {}) {
  const node = {
    tag,
    className: attrs.class ?? '',
    attrs: { ...attrs },
    children: [],
    parent: null,
    _removed: false,
    _listeners: {},
  };
  node.classList = classList(node);
  node.onclick = typeof attrs.onclick === 'function' ? attrs.onclick : null;
  node.onerror = typeof attrs.onerror === 'function' ? attrs.onerror : null;
  node.onkeydown = typeof attrs.onkeydown === 'function' ? attrs.onkeydown : null;
  node.append = (...kids) => {
    const flat = flatten(kids);
    for (const c of flat) if (c && typeof c === 'object') c.parent = node;
    node.children.push(...flat);
  };
  node.replaceChildren = (...kids) => {
    const flat = flatten(kids);
    node.children = flat;
    for (const c of flat) if (c && typeof c === 'object') c.parent = node;
  };
  node.remove = () => {
    node._removed = true;
    if (node.parent) {
      const i = node.parent.children.indexOf(node);
      if (i >= 0) node.parent.children.splice(i, 1);
    }
  };
  node.setAttribute = (name, value) => { node.attrs[name] = value; if (name === 'class') node.className = String(value); };
  node.addEventListener = (type, cb) => { (node._listeners[type] ??= []).push(cb); };
  node.removeEventListener = (type, cb) => {
    const arr = node._listeners[type];
    if (arr) { const i = arr.indexOf(cb); if (i >= 0) arr.splice(i, 1); }
  };
  node.dispatch = (type, event = {}) => { for (const cb of [...(node._listeners[type] ?? [])]) cb(event); };
  node.querySelectorAll = (sel) => (sel === 'button' ? descendants(node).filter((n) => n.tag === 'button') : []);
  Object.defineProperty(node, 'textContent', {
    get() { return node.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); },
    set(v) { node.children = [String(v)]; },
    configurable: true,
  });
  return node;
}

function descendants(node, out = []) {
  for (const c of node.children) {
    if (c && typeof c === 'object') {
      out.push(c);
      descendants(c, out);
    }
  }
  return out;
}

function el(tag, attrs = {}, ...children) {
  const node = makeNode(tag, attrs);
  node.children = flatten(children);
  for (const c of node.children) if (c && typeof c === 'object') c.parent = node;
  return node;
}

function topbar() {
  return makeNode('nav', { class: 'topbar' });
}

/** Configurable fake supabase client. */
function makeSupabase() {
  const client = {
    hand: { data: null, error: null },
    room: { data: null, error: null },
    playerCount: 0,
    channels: [],
    from(table) {
      const q = { table, select: null };
      const resolveQuery = async () => {
        if (table === 'hands') return client.hand;
        if (table === 'rooms') return client.room;
        if (table === 'players') return { data: null, count: client.playerCount, error: null };
        return { data: null, error: null };
      };
      const builder = {
        select(cols) { q.select = cols; return builder; },
        eq() { return builder; },
        maybeSingle() { return resolveQuery(); },
        single() { return resolveQuery(); },
        then(onFulfilled, onRejected) { return resolveQuery().then(onFulfilled, onRejected); },
        update() { return { eq: () => Promise.resolve({ data: null, error: null }) }; },
        delete() { return { eq: () => Promise.resolve({ data: null, error: null }) }; },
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
    functions: { invoke: async () => ({ data: null, error: new Error('unused') }) },
    rpc: async () => ({ error: null }),
  };
  return client;
}

// ---- module mock sources ---------------------------------------------------

const SUPABASE_SRC = `
const g = () => globalThis.__cardMocks;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name);
`;

const UI_SRC = `
const g = () => globalThis.__cardMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function topbar(backTo, label) { return g().topbar(backTo, label); }
export function musicButton() { return null; }
`;

const ICONS_SRC = `
const g = () => globalThis.__cardMocks;
export const icons = g().icons;
export const CATEGORY_ICONS = {};
`;

const VERSION_SRC = `
export const OUTDATED_MSG = 'Hay una versión nueva del juego.';
export const BUILD_ID = 'test';
export const isOutdated = async () => false;
`;

const WORDPACKS_SRC = `
export const CATEGORIES = [
  { id: 'animales', name: 'Animales' },
  { id: 'comida', name: 'Comida' },
  { id: 'lugares', name: 'Lugares' },
  { id: 'deportes', name: 'Deportes' },
  { id: 'disney', name: 'Disney' },
  { id: 'pixar', name: 'Pixar' },
  { id: 'bobesponja', name: 'Bob Esponja' },
  { id: 'dragonball', name: 'Dragon Ball' },
];
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/version.js')) return VERSION_SRC;
  if (url.endsWith('/src/games/impostor/wordpacks.js')) return WORDPACKS_SRC;
  if (url.endsWith('/src/games/impostor/partida.css')) return 'export {};';
  return null;
}

// ---- shared mock state -----------------------------------------------------

const icons = new Proxy({}, { get() { return (cls = 'ic') => makeNode('svg', { class: cls }); } });

const m = {};
m.screens = {};
m.goCalls = [];
m.go = (name, params = {}) => m.goCalls.push({ name, params });
m.registerScreen = (name, render) => { m.screens[name] = render; };
m.el = el;
m.topbar = topbar;
m.icons = icons;
m.supabase = makeSupabase();
globalThis.__cardMocks = m;

Object.defineProperty(globalThis, 'document', {
  value: {
    body: makeNode('body'),
    addEventListener() {},
    removeEventListener() {},
    querySelector() { return null; },
    createElement(tag) { return makeNode(tag); },
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => null, setItem() {}, removeItem() {} },
  configurable: true,
});

registerHooks({
  load(url, context, nextLoad) {
    const source = pickMock(url);
    if (source != null) return { format: 'module', shortCircuit: true, source };
    return nextLoad(url, context);
  },
});

const { state } = await import('../src/shared/state.js');
await import('../src/games/impostor/screens/card.js');

// ---- test helpers ----------------------------------------------------------

const flush = () => new Promise((resolve) => setImmediate(resolve));

function resetState() {
  state.playerId = 'p1';
  state.playerName = 'Ana';
  state.roomCode = 'CODE';
  state.isHost = false;
  state.game = 'impostor';
  state.room = null;
  state.roomPlayers = [];
  state.channel = null;
  state.roundStartedAt = '2026-01-01T00:00:00.000Z';
  state.notice = null;
}

function mountCard({ word = 'tacos', category = 'custom' } = {}) {
  m.supabase.hand = { data: { word, is_impostor: false, room_code: state.roomCode, companions: null }, error: null };
  m.supabase.room = { data: { config: { category, game: 'impostor' } }, error: null };
  m.supabase.playerCount = 3;
  return m.screens['card']();
}

function findByClass(root, cls) {
  return descendants(root).find((n) => (n.className || '').split(/\s+/).includes(cls));
}

function findButtonByText(root, text) {
  return descendants(root).find((n) => n.tag === 'button' && n.textContent.includes(text));
}

function mountCardAsHost(options) {
  state.isHost = true;
  return mountCard(options);
}

/** Opens the host redeal sheet and returns the live overlay node. */
function openRedealSheet(container) {
  const btn = findByClass(container, 'redeal-open');
  assert.ok(btn, 'redeal button missing for host');
  btn.onclick();
  return currentSheet();
}

function currentSheet() {
  const kids = document.body.children.filter((n) => n && typeof n === 'object' && !n._removed);
  return kids[kids.length - 1];
}

/** The `.info-body` element inside the current overlay. */
function infoBody() {
  const overlay = currentSheet();
  return overlay.children[0].children[1];
}

function revealCard(container) {
  const card = findByClass(container, 'card');
  card.dispatch('click');
  return card;
}

async function clickEye(card) {
  const eye = findByClass(card, 'eye-btn');
  assert.ok(eye, 'eye button missing after reveal');
  eye.onclick({ stopPropagation() {} });
  await flush();
}

function wikiPage({ title, extract, image = null, url = '' }) {
  return {
    query: {
      pages: {
        6081753: {
          index: 1,
          title,
          extract,
          ...(image ? { thumbnail: { source: image } } : {}),
          ...(url ? { fullurl: url } : {}),
        },
      },
    },
  };
}

const okJson = (payload) => ({ ok: true, json: async () => payload });

let fetchImpl = null;

beforeEach(() => {
  m.goCalls.length = 0;
  m.supabase = makeSupabase();
  document.body.replaceChildren();
  resetState();
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 });
  globalThis.fetch = (url, opts) => fetchImpl(url, opts);
});

afterEach(() => {
  mock.timers.reset();
});

// ---- titleMatches singular/plural equivalence (pure) -----------------------

test('titleMatches accepts Spanish singular/plural equivalence', () => {
  assert.equal(titleMatches('tacos', 'Taco'), true);
  assert.equal(titleMatches('colores', 'Color'), true);
  assert.equal(titleMatches('tamal', 'Tamales'), true);
  assert.equal(titleMatches('taco', 'Tacos'), true);
  assert.equal(titleMatches('color', 'Colores'), true);
});

test('titleMatches keeps exact, disambiguation and alias matches', () => {
  assert.equal(titleMatches('Gary', 'Gary (Bob Esponja)'), true);
  assert.equal(titleMatches('capitan garfio', 'Capitán Garfio'), true);
  assert.equal(titleMatches('Rayo McQueen', 'Lightning McQueen', ['Lightning McQueen']), true);
});

test('titleMatches still rejects non-plural and substring mismatches', () => {
  assert.equal(titleMatches('sol', 'solo'), false);
  assert.equal(titleMatches('gato', 'gato montés'), false);
  assert.equal(titleMatches('taco', 'tacón'), false);
  assert.equal(titleMatches('Mate', 'Cars 2'), false);
});

// ---- info sheet integration ------------------------------------------------

test('plural AI word "tacos" resolves the singular article and shows image + text', async () => {
  fetchImpl = async (url) => {
    assert.ok(url.includes('es.wikipedia.org'), 'expected a Wikipedia request');
    return okJson(wikiPage({
      title: 'Taco',
      extract: 'El taco es un platillo mexicano.',
      image: 'https://img/taco.jpg',
      url: 'https://es.wikipedia.org/wiki/Taco',
    }));
  };
  const container = mountCard({ word: 'tacos', category: 'custom' });
  await flush();
  const card = revealCard(container);
  await clickEye(card);

  const body = infoBody();
  assert.ok(body.textContent.includes('El taco es un platillo mexicano.'), 'expected article text');
  const img = body.children.find((c) => c.tag === 'img');
  assert.ok(img, 'expected an image');
  assert.equal(img.attrs.src, 'https://img/taco.jpg');
});

test('a failed lookup is not cached: reopening after recovery returns info', async () => {
  let fail = true;
  fetchImpl = async () => {
    if (fail) throw new Error('network down');
    return okJson(wikiPage({ title: 'Taco', extract: 'El taco.', image: 'https://img/taco.jpg', url: 'https://x' }));
  };
  const container = mountCard({ word: 'taco', category: 'custom' });
  await flush();
  const card = revealCard(container);
  await clickEye(card);
  assert.ok(infoBody().textContent.includes('No pude cargar la información'), 'expected failure message');

  fail = false;
  await clickEye(card); // reopen -> must re-fetch instead of returning a cached empty
  const body = infoBody();
  assert.ok(body.textContent.includes('El taco.'), 'recovered info after retry');
  assert.ok(body.children.some((c) => c.tag === 'img'), 'image shown after recovery');
});

test('network failure shows the distinct message and Reintentar re-fetches', async () => {
  let fail = true;
  fetchImpl = async () => {
    if (fail) throw new Error('network down');
    return okJson(wikiPage({ title: 'Taco', extract: 'El taco.', image: 'https://img/taco.jpg', url: 'https://x' }));
  };
  const container = mountCard({ word: 'taco', category: 'custom' });
  await flush();
  const card = revealCard(container);
  await clickEye(card);

  let body = infoBody();
  assert.ok(body.textContent.includes('No pude cargar la información. Revisa tu conexión.'), 'distinct failure message');
  const retry = body.children.find((c) => c.tag === 'button' && c.textContent === 'Reintentar');
  assert.ok(retry, 'Reintentar button missing');

  fail = false;
  retry.onclick({});
  await flush();
  body = infoBody();
  assert.ok(body.textContent.includes('El taco.'), 'info shown after Reintentar');
});

test('non-ok response counts as a failure and shows the retry message', async () => {
  fetchImpl = async () => ({ ok: false, json: async () => ({}) });
  const container = mountCard({ word: 'taco', category: 'custom' });
  await flush();
  const card = revealCard(container);
  await clickEye(card);

  const body = infoBody();
  assert.ok(body.textContent.includes('No pude cargar la información. Revisa tu conexión.'), 'non-ok is a failure');
  assert.ok(body.children.some((c) => c.tag === 'button' && c.textContent === 'Reintentar'));
});

test('genuine no-match keeps "No encontré información de esto."', async () => {
  let exactCalls = 0;
  fetchImpl = async (url) => {
    if (url.includes('generator=search')) {
      return okJson(wikiPage({ title: 'Comida mexicana', extract: 'La comida mexicana incluye tacos.' }));
    }
    if (url.includes('titles=')) {
      exactCalls += 1;
      // Wikipedia's "missing page" response: the exact title has no article.
      return okJson({ query: { pages: { '-1': { ns: 0, title: 'Taco', missing: '' } } } });
    }
    throw new Error('unexpected url ' + url);
  };
  const container = mountCard({ word: 'taco', category: 'custom' });
  await flush();
  const card = revealCard(container);
  await clickEye(card);

  const body = infoBody();
  assert.equal(body.textContent, 'No encontré información de esto.');
  assert.ok(!body.children.some((c) => c.tag === 'button'), 'no retry button on a genuine no-match');
  assert.equal(exactCalls, 1, 'exact lookup was attempted before deciding no-match');
});

test('redirect from the exact title is trusted when search hits a different article', async () => {
  let searchCalls = 0;
  let exactCalls = 0;
  fetchImpl = async (url) => {
    if (url.includes('generator=search')) {
      searchCalls += 1;
      // Live evidence: gsrsearch=pulpo returns the "Octopoda" article, whose
      // title fails the titleMatches gate for "pulpo".
      return okJson(wikiPage({ title: 'Octopoda', extract: 'Los octópodos son conocidos como pulpos.', image: 'https://img/octopoda.jpg', url: 'https://es.wikipedia.org/wiki/Octopoda' }));
    }
    if (url.includes('titles=')) {
      exactCalls += 1;
      return okJson({
        query: {
          redirects: [{ from: 'Pulpo', to: 'Octopoda' }],
          pages: { 26744: { index: 1, title: 'Octopoda', extract: 'Los octópodos son conocidos comúnmente como pulpos.', thumbnail: { source: 'https://img/octopoda.jpg' }, fullurl: 'https://es.wikipedia.org/wiki/Octopoda' } },
        },
      });
    }
    throw new Error('unexpected url ' + url);
  };
  const container = mountCard({ word: 'pulpo', category: 'custom' });
  await flush();
  const card = revealCard(container);
  await clickEye(card);

  const body = infoBody();
  assert.equal(searchCalls, 1, 'search called once');
  assert.equal(exactCalls, 1, 'exact lookup called once after the gate rejected the search hit');
  assert.ok(body.textContent.includes('Los octópodos son conocidos comúnmente como pulpos.'), 'article text from the exact page');
  const img = body.children.find((c) => c.tag === 'img');
  assert.ok(img, 'expected an image');
  assert.equal(img.attrs.src, 'https://img/octopoda.jpg');
});

test('exact lookup network failure after a gated search is a failure, not a no-match, and is not cached', async () => {
  let exactFails = true;
  let searchCalls = 0;
  let exactCalls = 0;
  fetchImpl = async (url) => {
    if (url.includes('generator=search')) {
      searchCalls += 1;
      return okJson(wikiPage({ title: 'Octopoda', extract: 'Los octópodos.', image: 'https://img/octopoda.jpg', url: 'https://x' }));
    }
    if (url.includes('titles=')) {
      exactCalls += 1;
      if (exactFails) throw new Error('exact network down');
      return okJson({ query: { pages: { 26744: { index: 1, title: 'Octopoda', extract: 'Los octópodos son pulpos.', thumbnail: { source: 'https://img/octopoda.jpg' }, fullurl: 'https://x' } } } });
    }
    throw new Error('unexpected url ' + url);
  };
  const container = mountCard({ word: 'pulpo', category: 'custom' });
  await flush();
  const card = revealCard(container);
  await clickEye(card);

  let body = infoBody();
  assert.ok(body.textContent.includes('No pude cargar la información. Revisa tu conexión.'), 'exact failure is a failure, not a no-match');
  const retry = body.children.find((c) => c.tag === 'button' && c.textContent === 'Reintentar');
  assert.ok(retry, 'Reintentar button missing');

  exactFails = false;
  retry.onclick({});
  await flush();
  body = infoBody();
  assert.ok(body.textContent.includes('Los octópodos son pulpos.'), 'info shown after retry (failure was not cached)');
  assert.equal(searchCalls, 2, 'search re-ran on retry');
  assert.equal(exactCalls, 2, 'exact re-ran on retry');
});

test('a failed search request does not trigger the exact lookup', async () => {
  let searchCalls = 0;
  let exactCalls = 0;
  fetchImpl = async (url) => {
    if (url.includes('generator=search')) { searchCalls += 1; throw new Error('search down'); }
    if (url.includes('titles=')) { exactCalls += 1; return okJson({ query: { pages: { 1: { index: 1, title: 'Pulpo', extract: 'x', thumbnail: { source: 'y' }, fullurl: 'z' } } } }); }
    throw new Error('unexpected url ' + url);
  };
  const container = mountCard({ word: 'pulpo', category: 'custom' });
  await flush();
  const card = revealCard(container);
  await clickEye(card);

  const body = infoBody();
  assert.equal(searchCalls, 1, 'search called once');
  assert.equal(exactCalls, 0, 'exact lookup must not run after a failed search');
  assert.ok(body.textContent.includes('No pude cargar la información. Revisa tu conexión.'), 'failure message');
  assert.ok(body.children.some((c) => c.tag === 'button' && c.textContent === 'Reintentar'));
});

test('franchise fandom path is unchanged: own description + fandom image, no Wikipedia link', async () => {
  fetchImpl = async (url) => {
    assert.ok(url.includes('disney.fandom.com'), 'expected a fandom request, got ' + url);
    return okJson({ query: { pages: { 1: { title: 'Elsa', thumbnail: { source: 'https://img/elsa.png' } } } } });
  };
  const container = mountCard({ word: 'Elsa', category: 'disney' });
  await flush();
  const card = revealCard(container);
  await clickEye(card);

  const body = infoBody();
  const img = body.children.find((c) => c.tag === 'img');
  assert.ok(img, 'expected the fandom image');
  assert.equal(img.attrs.src, 'https://img/elsa.png');
  assert.ok(body.textContent.includes(describeWord('Elsa')), 'hand-written description shown');
  assert.ok(!body.children.some((c) => c.tag === 'a'), 'no Wikipedia source link for fandom words');
});

// ---- redeal sheet copy (host-only) ---------------------------------------

test('redeal sheet copy uses Tema wording and never leaks IA/AI', async () => {
  const container = mountCardAsHost();
  await flush();
  const sheet = openRedealSheet(container);
  const text = sheet.textContent;
  assert.ok(text.includes('Tema propio'), 'chip label should say "Tema propio"');
  assert.ok(text.includes('Repartir con tema'), 'send label should say "Repartir con tema"');
  assert.doesNotMatch(text, /\bIA\b|\bAI\b|inteligencia artificial/i, `leaked IA copy: ${text}`);
});

test('same-category redeal failure maps the raw IA error to friendly copy', async () => {
  m.supabase.functions.invoke = async () => ({
    data: null,
    error: new Error('La IA no está configurada en el servidor (falta GEMINI_API_KEY).'),
  });
  const container = mountCardAsHost();
  await flush();
  const sheet = openRedealSheet(container);
  const sameBtn = findButtonByText(sheet, 'Otra palabra');
  assert.ok(sameBtn, 'same-category button missing');
  await sameBtn.onclick();
  const err = findByClass(sheet, 'redeal-error');
  assert.ok(err.textContent.includes('El generador de palabras no está disponible.'), `unexpected copy: ${err.textContent}`);
  assert.doesNotMatch(err.textContent, /\bIA\b|\bAI\b|inteligencia artificial/i, `leaked IA error: ${err.textContent}`);
});

test('category redeal failure maps the raw IA error to friendly copy', async () => {
  m.supabase.functions.invoke = async () => ({
    data: null,
    error: new Error('La IA llegó a su límite por ahora. Intenta de nuevo o elige una categoría de la lista.'),
  });
  const container = mountCardAsHost();
  await flush();
  const sheet = openRedealSheet(container);
  const chip = findButtonByText(sheet, 'Animales');
  assert.ok(chip, 'category chip missing');
  await chip.onclick();
  const err = findByClass(sheet, 'redeal-error');
  assert.ok(err.textContent.includes('El generador de palabras está ocupado.'), `unexpected copy: ${err.textContent}`);
  assert.doesNotMatch(err.textContent, /\bIA\b|\bAI\b|inteligencia artificial/i, `leaked IA error: ${err.textContent}`);
});

test('redeal topic input blocks card-like pastes and submissions without storing or invoking', async () => {
  let calls = 0;
  m.supabase.functions.invoke = async () => {
    calls += 1;
    return { data: { ok: true, round: { started_at: '2026-01-01T00:01:00.000Z' } }, error: null };
  };
  const container = mountCardAsHost();
  await flush();
  const sheet = openRedealSheet(container);
  const input = findByClass(sheet, 'redeal-input');
  assert.ok(input, 'topic input missing');
  assert.equal(input.attrs.type, 'text');
  assert.equal(input.attrs.inputmode, 'text');
  assert.equal(input.attrs.autocomplete, 'off');

  let prevented = 0;
  input.dispatch('paste', {
    clipboardData: { getData: () => '4111 1111 1111 1111' },
    preventDefault() { prevented += 1; },
  });
  assert.equal(prevented, 1, 'card-like paste must be cancelled before truncation');
  assert.equal(input.value ?? '', '');
  const err = findByClass(sheet, 'redeal-error');
  assert.ok(err.textContent.includes(CARD_WARNING), `unexpected copy: ${err.textContent}`);

  input.value = '4111-1111-1111-1111';
  const send = findButtonByText(sheet, 'Repartir con tema');
  send.onclick();
  await flush();
  assert.ok(err.textContent.includes(CARD_WARNING), `unexpected copy: ${err.textContent}`);
  assert.equal(calls, 0, 'card-like topic must never invoke start-round');
  assert.equal(m.goCalls.length, 0);

  input.value = 'Ale123 Jugador99 Migthy-0';
  send.onclick();
  await flush();
  assert.equal(calls, 1, 'safe topic still redeals normally');
});

test('custom-topic validation error is friendly and free of IA/AI', async () => {
  const container = mountCardAsHost();
  await flush();
  const sheet = openRedealSheet(container);
  const input = findByClass(sheet, 'redeal-input');
  assert.ok(input, 'topic input missing');
  input.value = 'x';
  const send = findButtonByText(sheet, 'Repartir con tema');
  assert.ok(send, 'send button missing');
  send.onclick();
  const err = findByClass(sheet, 'redeal-error');
  assert.ok(err.textContent.includes('Escribe un tema de al menos 2 letras.'), `unexpected copy: ${err.textContent}`);
  assert.doesNotMatch(err.textContent, /\bIA\b|\bAI\b|inteligencia artificial/i, `leaked IA error: ${err.textContent}`);
});

test('reveal-button failure maps the raw server error to friendly copy and re-enables the button', async () => {
  state.isHost = true;
  const container = mountCard();
  await flush();
  const reveal = findButtonByText(container, 'Revelar impostor');
  assert.ok(reveal, 'reveal button missing');
  assert.notEqual(reveal.disabled, true);

  const calls = [];
  m.supabase.functions.invoke = async (name, opts) => {
    calls.push({ name, opts });
    return {
      data: null,
      error: new Error('La IA no está configurada en el servidor (falta GEMINI_API_KEY).'),
    };
  };
  await reveal.onclick();
  await flush();

  assert.deepEqual(calls, [{ name: 'round-action', opts: { body: { room_code: 'CODE', action: 'reveal' } } }]);
  const msg = findByClass(container, 'redeal-error');
  assert.ok(msg, 'inline error missing');
  assert.equal(msg.textContent.trim(), 'No se pudo revelar. Intenta de nuevo.');
  assert.doesNotMatch(msg.textContent, /\bIA\b|\bAI\b|inteligencia artificial|GEMINI_API_KEY/i);
  assert.equal(reveal.disabled, false);
  assert.equal(m.goCalls.length, 0);
  assert.equal(document.body.children.length, 0, 'a failed reveal must not open a sheet');
});

test('reveal button writes the reveal once (double tap guarded) and follows to the result', async () => {
  state.isHost = true;
  const container = mountCard();
  await flush();
  const calls = [];
  let release = null;
  m.supabase.functions.invoke = async (name, opts) => {
    calls.push({ name, opts });
    return new Promise((resolve) => { release = resolve; });
  };
  const reveal = findButtonByText(container, 'Revelar impostor');
  assert.ok(reveal, 'reveal button missing');
  reveal.onclick();
  reveal.onclick();
  await flush();
  assert.equal(calls.length, 1, 'double tap sent more than one reveal');
  assert.deepEqual(calls[0], { name: 'round-action', opts: { body: { room_code: 'CODE', action: 'reveal' } } });
  release({ data: { ok: true }, error: null });
  await flush();
  assert.deepEqual(m.goCalls, [{ name: 'result', params: {} }]);
});

test('successful same-category redeal still navigates to the countdown', async () => {
  m.supabase.functions.invoke = async () => ({
    data: { ok: true, round: { started_at: '2026-01-01T00:01:00.000Z' } },
    error: null,
  });
  const container = mountCardAsHost();
  await flush();
  const sheet = openRedealSheet(container);
  const sameBtn = findButtonByText(sheet, 'Otra palabra');
  await sameBtn.onclick();
  assert.deepEqual(m.goCalls, [{ name: 'countdown', params: { startedAt: '2026-01-01T00:01:00.000Z', label: 'Repartiendo otra palabra…' } }]);
});
