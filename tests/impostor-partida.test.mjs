import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

/**
 * Impostor in-game screens (Reparto/Carta/Votación/Resultado) mounted from the
 * real screen modules with a minimal fake DOM and fake Supabase realtime.
 * Asserts the cartelera ticket structure, the compact card's role non-leak,
 * no « » around the secret word and the preserved selectors/copy hooks.
 */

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
      const want = force === undefined ? !s.has(t) : Boolean(force);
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
    offsetWidth: 0,
    disabled: false,
    hidden: false,
    isConnected: true,
    _listeners: {},
  };
  node.classList = classList(node);
  node.onclick = typeof attrs.onclick === 'function' ? attrs.onclick : null;
  node.onkeydown = typeof attrs.onkeydown === 'function' ? attrs.onkeydown : null;
  node.append = (...kids) => {
    for (const k of flatten(kids)) {
      if (k && typeof k === 'object') k.parent = node;
      node.children.push(k);
    }
  };
  node.replaceChildren = (...kids) => {
    const flat = flatten(kids);
    node.children = flat;
    for (const k of flat) if (k && typeof k === 'object') k.parent = node;
  };
  node.remove = () => {
    if (node.parent) {
      const i = node.parent.children.indexOf(node);
      if (i >= 0) node.parent.children.splice(i, 1);
    }
  };
  node.setAttribute = (name, value) => {
    node.attrs[name] = String(value);
    if (name === 'class') node.className = String(value);
  };
  node.getAttribute = (name) => (name in node.attrs ? String(node.attrs[name]) : null);
  node.addEventListener = (type, cb) => { (node._listeners[type] ??= []).push(cb); };
  node.removeEventListener = (type, cb) => {
    const arr = node._listeners[type];
    if (!arr) return;
    const i = arr.indexOf(cb);
    if (i >= 0) arr.splice(i, 1);
  };
  node.dispatch = (type, event = {}) => {
    const ev = { preventDefault() {}, stopPropagation() {}, ...event };
    for (const cb of [...(node._listeners[type] ?? [])]) cb(ev);
  };
  node.focus = () => {};
  node.querySelectorAll = (sel) => (sel === 'button' ? walk(node).filter((n) => n.tag === 'button' && n !== node) : []);
  Object.defineProperty(node, 'textContent', {
    get() { return node.children.map((c) => (c && typeof c === 'object' ? c.textContent : String(c))).join(''); },
    set(v) { node.children = v === '' || v === null || v === undefined ? [] : [String(v)]; },
    configurable: true,
  });
  return node;
}

function walk(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  out.push(node);
  for (const c of node.children ?? []) walk(c, out);
  return out;
}

function hasClass(node, cls) {
  return String(node?.className ?? '').split(/\s+/).includes(cls);
}

function findByClass(root, cls) {
  return walk(root).find((n) => hasClass(n, cls));
}

function findAllByClass(root, cls) {
  return walk(root).filter((n) => hasClass(n, cls));
}

function findButtonByText(root, text) {
  return walk(root).find((n) => n.tag === 'button' && String(n.textContent ?? '').includes(text));
}

function norm(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

/** Element-only structural signature: tags, class tokens and element children. */
function shapeOf(node) {
  if (!node || typeof node !== 'object') return '';
  const cls = String(node.className ?? '').split(/\s+/).filter(Boolean).sort().join('.');
  const kids = (node.children ?? []).filter((c) => c && typeof c === 'object');
  return `<${node.tag}${cls ? `.${cls}` : ''}>[${kids.map(shapeOf).join('')}]`;
}

function el(tag, attrs = {}, ...children) {
  const node = makeNode(tag, attrs);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (k === 'class') node.className = v;
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2), v);
      node[k] = v;
    } else if (typeof v === 'boolean') {
      if (v) node.setAttribute(k, '');
    } else if (v !== null && v !== undefined) {
      node.setAttribute(k === 'for' ? 'htmlFor' : k, v);
    }
  }
  node.append(...flatten(children));
  return node;
}

const doc = {
  body: makeNode('body'),
  addEventListener() {},
  removeEventListener() {},
  querySelector() { return null; },
  createElement(tag) { return makeNode(tag); },
};
Object.defineProperty(globalThis, 'document', { value: doc, configurable: true });
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => null, setItem() {}, removeItem() {} },
  configurable: true,
});

const m = {
  screens: {},
  goCalls: [],
  leaveCalls: 0,
  channels: [],
  tables: {},
  players: [],
  state: {},
  supabase: null,
  el,
  topbar: (backTo, label = 'Volver') => {
    const nav = el('nav', { class: 'topbar' });
    nav.append(el('button', { class: 'btn ghost back', onclick: backTo, 'aria-label': label }, el('span', {}, label)));
    return nav;
  },
  musicButton: () => el('button', { class: 'music-btn', type: 'button', 'aria-label': 'Música' }),
  avatarBadge: (p) => el('span', { class: p?.avatar ? 'player-avatar' : 'player-dot', 'aria-hidden': 'true' }),
  registerScreen(name, render) { m.screens[name] = render; },
  go(name, params = {}) { m.goCalls.push({ name, params }); },
};
globalThis.__partidaMocks = m;

const SUPABASE_SRC = `
const g = () => globalThis.__partidaMocks;
export const supabase = new Proxy({}, {
  get(_t, prop) { return g().supabase[prop]; },
  set(_t, prop, v) { g().supabase[prop] = v; return true; },
});
export const freshChannel = (name) => g().supabase.channel(name);
`;
const UI_SRC = `
const g = () => globalThis.__partidaMocks;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function topbar(backTo, label) { return g().topbar(backTo, label); }
export function musicButton(cls) { return g().musicButton(cls); }
`;
const STATE_SRC = `
const g = () => globalThis.__partidaMocks;
export const state = new Proxy({}, {
  get(_t, prop) { return g().state[prop]; },
  set(_t, prop, v) { g().state[prop] = v; return true; },
});
export const leaveRoom = async () => { g().leaveCalls += 1; };
export const isRoomDeleted = () => false;
export const startRoomHeartbeat = () => {};
export const startHostWatch = () => {};
export const ensureRoundStartedAt = async () => {};
`;
const ICONS_SRC = `
const g = () => globalThis.__partidaMocks;
export const icons = new Proxy({}, {
  get() { return (cls = 'ic') => g().el('svg', { class: cls }); },
});
export const CATEGORY_ICONS = {};
`;
const AVATARS_SRC = `
const g = () => globalThis.__partidaMocks;
export const avatarBadge = (p) => g().avatarBadge(p);
`;
const VERSION_SRC = `
export const isOutdated = async () => false;
export const OUTDATED_MSG = 'Hay una versión nueva del juego.';
`;
const WORDPACKS_SRC = `
export const CATEGORIES = [
  { id: 'animales', name: 'Animales' },
  { id: 'comida', name: 'Comida' },
  { id: 'custom', name: 'Tema propio' },
];
`;
const LIFECYCLE_SRC = `
export const pageInterval = () => 0;
export const clearPageInterval = () => {};
export const pageTimeout = () => 0;
export const clearPageTimeout = () => {};
export const onPageLeave = () => {};
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/state.js')) return STATE_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/shared/avatars.js')) return AVATARS_SRC;
  if (url.endsWith('/src/shared/version.js')) return VERSION_SRC;
  if (url.endsWith('/src/games/impostor/wordpacks.js')) return WORDPACKS_SRC;
  if (url.endsWith('/src/shared/lifecycle.js')) return LIFECYCLE_SRC;
  if (url.endsWith('/src/games/impostor/partida.css')) return 'export {};';
  return null;
}

registerHooks({
  load(url, context, nextLoad) {
    const source = pickMock(url);
    if (source != null) return { format: 'module', shortCircuit: true, source };
    return nextLoad(url, context);
  },
});

await import('../src/games/impostor/screens/countdown.js');
await import('../src/games/impostor/screens/card.js');
await import('../src/games/impostor/screens/vote.js');

function makeSupabase() {
  const impl = {
    from(table) {
      const q = { table, select: null, options: null };
      const resolveTable = () => {
        const entry = m.tables[table];
        if (!entry) return { data: null, error: null };
        if (table === 'players' && q.options?.head) {
          return { data: null, count: entry.count ?? entry.data?.length ?? 0, error: entry.error ?? null };
        }
        return entry;
      };
      const builder = {
        select(cols, options) { q.select = cols; q.options = options; return builder; },
        eq() { return builder; },
        order() { return builder; },
        maybeSingle() { return resolveTable(); },
        single() { return resolveTable(); },
        then(onFulfilled, onRejected) { return Promise.resolve(resolveTable()).then(onFulfilled, onRejected); },
        update() { return { eq: async () => ({ data: null, error: null }) }; },
        delete() { return { eq: async () => ({ data: null, error: null }) }; },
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
      m.channels.push(ch);
      return ch;
    },
    functions: { invoke: async () => ({ data: null, error: new Error('unused') }) },
    rpc: async () => ({ error: null }),
  };
  return impl;
}

const flush = async () => {
  for (let i = 0; i < 24; i += 1) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
};

beforeEach(() => {
  m.goCalls.length = 0;
  m.leaveCalls = 0;
  m.channels.length = 0;
  m.tables = {
    players: { data: [], count: 0, error: null },
    rooms: { data: null, error: null },
    hands: { data: null, error: null },
  };
  m.state = {
    playerId: 'p1',
    playerName: 'Ana',
    roomCode: 'K7Q2',
    isHost: false,
    game: 'impostor',
    room: null,
    roomPlayers: [],
    channel: null,
    roundStartedAt: '2026-01-01T00:00:00.000Z',
    notice: null,
  };
  m.supabase = makeSupabase();
  doc.body.replaceChildren();
});

// ---- Reparto (countdown) ---------------------------------------------------

test('reparto renders the cartelera count ticket with the preserved countdown hooks', () => {
  m.state.roomPlayers = [
    { id: 'p1', name: 'Ana' },
    { id: 'p2', name: 'Beto' },
    { id: 'p3', name: 'Fer' },
    { id: 'p4', name: 'Chuy' },
    { id: 'p5', name: 'Mamá' },
  ];
  m.state.room = { config: { impostors: 1 } };
  const startedAt = new Date(Date.now() + 2000).toISOString();
  const shell = m.screens['countdown']({ startedAt });

  assert.ok(hasClass(shell, 'screen'), 'root kept .screen');
  assert.ok(hasClass(shell, 'countdown-screen'), 'root kept .countdown-screen');
  assert.ok(hasClass(shell, 'partida-screen'), 'root scoped to .partida-screen');
  assert.equal(shell.getAttribute('data-game'), 'impostor', 'reparto exposes the Impostor theme hook');
  assert.ok(findByClass(shell, 'orn'), 'reparto ornament divider missing');
  const stack = findByClass(shell, 'count-stack');
  assert.ok(stack, 'countdown lost .count-stack hook');
  assert.ok(hasClass(stack, 'stage'), 'countdown stage missing');
  const head = findByClass(shell, 'head');
  assert.ok(head, 'reparto poster head missing');
  assert.equal(norm(findByClass(head, 'kicker')?.textContent), 'Impostor');
  assert.doesNotMatch(norm(shell.textContent), /K7Q2|Sala\s+[A-Z0-9]{4}/i, 'reparto must not show the room code');
  assert.equal(norm(findByClass(head, 'heading')?.textContent), 'Reparto');

  const ticket = findByClass(shell, 'count-ticket');
  assert.ok(ticket, 'reparto ticket missing');
  assert.ok(hasClass(ticket, 'ticket') && hasClass(ticket, 'ticket--impostor'), 'ticket must reuse cartelera vocabulary');
  assert.ok(findByClass(ticket, 't-band'), 'ticket band missing');
  assert.equal(norm(findByClass(ticket, 'countdown-label')?.textContent), 'Revelando cartas en…');

  const num = findByClass(shell, 'countdown');
  assert.ok(num, 'countdown lost .countdown hook');
  assert.equal(num.getAttribute('aria-live'), 'assertive');
  assert.equal(num.textContent, '3');
  assert.equal(norm(findByClass(ticket, 't-stub-num')?.textContent), '5');
  assert.equal(norm(findByClass(ticket, 't-stub-label')?.textContent), 'jugando');
  const facts = norm(findByClass(shell, 'facts-line')?.textContent);
  assert.match(facts, /5 jugadores · 1 impostor/);
  assert.doesNotMatch(facts, /votar|25 s/i);
  assert.ok(findByClass(shell, 'music-btn'), 'music button missing');
  assert.doesNotMatch(norm(shell.textContent), /\bIA\b|\bAI\b|inteligencia artificial/);
});

test('reparto has no role-dependent card copy or hooks', () => {
  m.state.roomPlayers = [
    { id: 'p1', name: 'Ana' },
    { id: 'p2', name: 'Beto' },
    { id: 'p3', name: 'Caro' },
  ];
  m.state.room = { config: { impostors: 1 } };
  const shell = m.screens['countdown']({ startedAt: new Date(Date.now() + 2000).toISOString() });
  for (const cls of ['card-helper', 'card-companions', 'word', 'impostor-label', 'card-glyph']) {
    assert.equal(findByClass(shell, cls), undefined, `reparto must not render .${cls}`);
  }
  assert.doesNotMatch(norm(shell.textContent), /Tu palabra|IMPOSTOR|Compañero/);
});

// ---- Carta -----------------------------------------------------------------

async function mountCard({ isImpostor = false, word = 'tacos', companions = null, playersCount = 5 } = {}) {
  m.tables = {
    hands: { data: { word, is_impostor: isImpostor, room_code: 'K7Q2', companions, hint: '' }, error: null },
    rooms: { data: { config: { category: 'comida', impostors: 1 } }, error: null },
    players: { data: null, count: playersCount, error: null },
  };
  const shell = m.screens['card']();
  await flush();
  return shell;
}

function stubText(shell) {
  const card = findByClass(shell, 'card');
  assert.ok(card, 'card missing');
  const stub = findByClass(card, 't-stub');
  assert.ok(stub, 'card stub missing');
  return norm(stub.textContent);
}

test('carta uses the compact ticket: head, word, stub and dock hooks preserved', async () => {
  const shell = await mountCard();
  assert.ok(hasClass(shell, 'card-screen'), 'root kept .card-screen');
  assert.ok(hasClass(shell, 'partida-screen'), 'root scoped to .partida-screen');
  assert.equal(shell.getAttribute('data-game'), 'impostor', 'carta exposes the Impostor theme hook');
  assert.ok(findByClass(shell, 'orn'), 'carta ornament divider missing');
  assert.ok(findByClass(shell, 'stage'), 'card stage missing');
  const head = findByClass(shell, 'head');
  assert.ok(head, 'card poster head missing');
  assert.equal(norm(findByClass(head, 'heading')?.textContent), 'Tu carta');
  assert.equal(norm(findByClass(head, 'kicker')?.textContent), 'Comida');
  assert.doesNotMatch(norm(shell.textContent), /K7Q2|Sala\s+[A-Z0-9]{4}/i, 'carta must not show the room code');

  const card = findByClass(shell, 'card');
  assert.ok(card, 'card lost .card hook');
  assert.ok(findByClass(card, 'env-seal'), 'wax seal missing');
  assert.ok(hasClass(card, 'card-ticket') && hasClass(card, 'face-down'), 'card must be a face-down ticket');
  assert.ok(hasClass(card, 'ticket') && hasClass(card, 'ticket--impostor'), 'card ticket vocabulary missing');
  assert.equal(card.getAttribute('role'), 'button');
  assert.equal(card.getAttribute('tabindex'), '0');
  assert.equal(card.getAttribute('aria-label'), 'Toca para revelar tu carta');
  assert.ok(findByClass(card, 't-band'), 'card band missing');
  assert.ok(findByClass(card, 't-main'), 'card main missing');
  assert.equal(findByClass(card, 't-stub-ic')?.tag, 'span');
  assert.equal(norm(findByClass(card, 't-stub-num')?.textContent), '1/5');
  assert.equal(norm(findByClass(card, 't-stub-label')?.textContent), 'impostor');
  const caption = findAllByClass(shell, 'hint').find((n) => norm(n.textContent).startsWith('Carta de '));
  assert.equal(norm(caption?.textContent), 'Carta de Ana', 'caption keeps the player name without the room code');
  assert.doesNotMatch(norm(shell.textContent), /Carta de Ana\s*·/);
  assert.equal(findByClass(shell, 'card-rules'), undefined, 'old vote/elimination rules must be gone');
  assert.equal(findButtonByText(shell, 'Todos listos'), undefined, 'in-app voting entry must be gone');
  const guestHint = findByClass(shell, 'reveal-hint');
  assert.ok(guestHint, 'guest calm hint missing');
  assert.equal(norm(guestHint.textContent), 'El impostor se revela pronto');
  assert.doesNotMatch(norm(shell.textContent), /\bhost\b/i, 'guest carta never mentions host');
  assert.equal(findButtonByText(shell, 'Revelar impostor'), undefined, 'guests must not get the host reveal button');

  card.dispatch('click');
  assert.equal(findByClass(card, 'env-seal'), undefined, 'revealed card drops the envelope');
  assert.equal(card.getAttribute('aria-label'), 'Carta revelada, toca para ocultar');
  assert.equal(card.getAttribute('aria-pressed'), 'true');
  assert.ok(hasClass(card, 'card-revealed'), 'card-revealed hook missing');
  assert.equal(norm(findByClass(card, 't-title')?.textContent), 'Tu palabra');
  assert.equal(norm(findByClass(card, 'word')?.textContent), 'tacos');
  assert.ok(findByClass(card, 'eye-btn'), 'eye-btn hook missing');
  assert.equal(findByClass(card, 'eye-btn').getAttribute('aria-label'), 'Ver qué es esto');
  assert.doesNotMatch(norm(card.textContent), /[«»]/);
});

test('carta stub never leaks role or word state: identical for crew and impostor, face-down and revealed', async () => {
  const crew = await mountCard({ isImpostor: false, word: 'tacos' });
  const crewStub = stubText(crew);
  const crewCard = findByClass(crew, 'card');
  assert.doesNotMatch(norm(crewCard.textContent), /tacos/i, 'face-down card leaked the word');
  assert.equal(findByClass(crewCard, 'impostor-label'), undefined, 'face-down card showed the impostor label');
  crewCard.dispatch('click');
  const crewStubRevealed = stubText(crew);
  assert.equal(crewStubRevealed, crewStub, 'crew reveal changed the stub');

  const impostor = await mountCard({ isImpostor: true, word: 'tacos', companions: ['Beto'] });
  const impostorStub = stubText(impostor);
  const impostorCard = findByClass(impostor, 'card');
  assert.doesNotMatch(norm(impostorCard.textContent), /tacos/i, 'face-down impostor card leaked the word');
  assert.equal(impostorStub, crewStub, 'the stub differs between crew and impostor');
  impostorCard.dispatch('click');
  const impostorStubRevealed = stubText(impostor);
  assert.equal(impostorStubRevealed, crewStub, 'impostor reveal changed the stub');
  assert.equal(norm(findByClass(impostorCard, 'word')?.textContent), 'IMPOSTOR');
  assert.equal(findByClass(impostorCard, 'impostor-label'), undefined, 'no role-specific label class');
  assert.equal(findByClass(impostorCard, 'card-sub'), undefined, 'no role-specific sub class inside the card');
  assert.equal(findByClass(impostorCard, 'card-glyph'), undefined, 'no mask glyph inside the card');
  assert.equal(norm(findByClass(impostor, 'card-companions')?.textContent), 'Compañero: Beto');
  assert.equal(norm(findByClass(impostor, 'card-helper')?.textContent), 'Inventa y que no te descubran');
  assert.doesNotMatch(norm(impostorCard.textContent), /[«»]/);
});

test('carta crew and impostor share the same card structure, class hooks and helper position', async () => {
  const crew = await mountCard({ isImpostor: false, word: 'tacos' });
  const impostor = await mountCard({ isImpostor: true, word: 'tacos', companions: null });
  const crewCard = findByClass(crew, 'card');
  const impostorCard = findByClass(impostor, 'card');

  // Face-down: identical structure, classes and empty helper for both roles.
  assert.equal(shapeOf(crewCard), shapeOf(impostorCard), 'face-down card shape differs by role');
  assert.equal(shapeOf(findByClass(crew, 'stage')), shapeOf(findByClass(impostor, 'stage')), 'face-down screen shape differs by role');
  assert.equal(norm(findByClass(crew, 'card-helper')?.textContent), '');
  assert.equal(norm(findByClass(impostor, 'card-helper')?.textContent), '');

  crewCard.dispatch('click');
  impostorCard.dispatch('click');

  // Revealed: same tags/classes/children, only text differs.
  assert.equal(shapeOf(crewCard), shapeOf(impostorCard), 'revealed card shape differs by role');
  assert.equal(shapeOf(findByClass(crew, 'stage')), shapeOf(findByClass(impostor, 'stage')), 'revealed screen shape differs by role');
  assert.equal(crewCard.className, impostorCard.className, 'card classes differ by role');

  const crewMain = findByClass(crewCard, 't-main');
  const impostorMain = findByClass(impostorCard, 't-main');
  assert.deepEqual(
    crewMain.children.map((n) => [n.tag, n.className]),
    impostorMain.children.map((n) => [n.tag, n.className]),
    'revealed card main children differ by role',
  );
  assert.equal(norm(findByClass(crewCard, 't-title')?.textContent), 'Tu palabra');
  assert.equal(norm(findByClass(impostorCard, 't-title')?.textContent), 'Tu palabra');
  assert.equal(norm(findByClass(crewCard, 'word')?.textContent), 'tacos');
  assert.equal(norm(findByClass(impostorCard, 'word')?.textContent), 'IMPOSTOR');
  assert.ok(findByClass(crewCard, 'eye-btn'), 'crew eye button missing');
  assert.ok(findByClass(impostorCard, 'eye-btn'), 'impostor eye button missing');
  for (const cls of ['impostor-label', 'card-glyph', 'card-sub']) {
    assert.equal(findByClass(impostorCard, cls), undefined, `impostor card kept role class .${cls}`);
  }

  // Helper lives outside the card at the same stage position for both roles.
  const crewHelper = findByClass(crew, 'card-helper');
  const impostorHelper = findByClass(impostor, 'card-helper');
  assert.ok(crewHelper && impostorHelper, 'helper line missing');
  assert.equal(findAllByClass(crewCard, 'card-helper').length, 0, 'helper must live outside the card');
  assert.equal(findAllByClass(impostorCard, 'card-helper').length, 0, 'helper must live outside the card');
  const crewStage = findByClass(crew, 'stage');
  const impostorStage = findByClass(impostor, 'stage');
  assert.equal(crewStage.children.indexOf(crewHelper), impostorStage.children.indexOf(impostorHelper), 'helper position differs by role');
  assert.equal(norm(crewHelper.textContent), 'Describe sin decirla');
  assert.equal(norm(impostorHelper.textContent), 'Inventa y que no te descubran');
  const crewCaption = findAllByClass(crew, 'hint').find((n) => norm(n.textContent).startsWith('Carta de '));
  const impostorCaption = findAllByClass(impostor, 'hint').find((n) => norm(n.textContent).startsWith('Carta de '));
  assert.equal(norm(impostorCaption?.textContent), norm(crewCaption?.textContent), 'caption differs by role');

  // Hide again: back to an identical face-down card and empty helper.
  crewCard.dispatch('click');
  impostorCard.dispatch('click');
  assert.equal(shapeOf(crewCard), shapeOf(impostorCard), 'hidden card shape differs by role');
  assert.equal(shapeOf(crewStage), shapeOf(findByClass(impostor, 'stage')), 'hidden screen shape differs by role');
  assert.equal(norm(findByClass(crew, 'card-helper')?.textContent), '');
  assert.equal(norm(findByClass(impostor, 'card-helper')?.textContent), '');
});

test('host dock is the same whether the host is crew or impostor', async () => {
  m.state.isHost = true;
  const crew = await mountCard({ isImpostor: false, word: 'tacos' });
  const impostor = await mountCard({ isImpostor: true, word: 'tacos' });
  const crewDock = findByClass(crew, 'dock');
  const impostorDock = findByClass(impostor, 'dock');
  assert.ok(crewDock && impostorDock, 'host dock missing');
  assert.equal(shapeOf(crewDock), shapeOf(impostorDock), 'host dock structure differs by role');
  assert.equal(norm(crewDock.textContent), norm(impostorDock.textContent), 'host dock copy differs by role');
});

// ---- Revelar impostor (host) ------------------------------------------------

test('host sees «Revelar impostor»; tapping it writes the reveal immediately with no confirm step and guards double taps', async () => {
  m.state.isHost = true;
  const shell = await mountCard();
  const btn = findButtonByText(shell, 'Revelar impostor');
  assert.ok(btn, 'host reveal button missing');
  assert.equal(btn.tag, 'button');
  assert.equal(btn.disabled, false);

  const calls = [];
  let release = null;
  m.supabase.functions.invoke = async (name, opts) => {
    calls.push({ name, opts });
    return new Promise((resolve) => { release = resolve; });
  };

  btn.onclick();
  btn.onclick(); // double tap while the first write is still in flight
  await flush();

  assert.equal(calls.length, 1, 'double tap must not send a second reveal');
  assert.deepEqual(calls[0], {
    name: 'round-action',
    opts: { body: { room_code: 'K7Q2', action: 'reveal' } },
  });
  assert.equal(btn.disabled, true, 'button stays guarded while revealing');
  assert.equal(walk(doc.body).some((n) => n.getAttribute?.('role') === 'dialog'), false, 'no confirm modal');
  assert.doesNotMatch(norm(doc.body.textContent), /¿Revelar al impostor\?|Cancelar/);

  release({ data: { ok: true }, error: null });
  await flush();
  assert.ok(m.goCalls.some((c) => c.name === 'result'), 'host follows to the result after revealing');
});

test('guests have no reveal button and follow the room to the result screen', async () => {
  const shell = await mountCard();
  assert.equal(findButtonByText(shell, 'Revelar impostor'), undefined);
  assert.equal(norm(findByClass(shell, 'reveal-hint')?.textContent), 'El impostor se revela pronto');
  assert.doesNotMatch(norm(shell.textContent), /\bhost\b/i);
  const ch = m.channels.at(-1);
  assert.ok(ch, 'card realtime channel missing');
  await ch.handlers[0].cb({
    eventType: 'UPDATE',
    new: {
      state: 'result',
      config: {
        result: {
          phase: 'reveal',
          impostors: ['Beto'],
          impostor_players: [{ id: 'p2', name: 'Beto', avatar: 'cat' }],
          word: 'Tacos',
        },
      },
    },
  });
  await flush();
  assert.deepEqual(m.goCalls.at(-1), { name: 'result', params: {} });
});

test('card screen still follows a new round and a closed room through realtime', async () => {
  const shell = await mountCard();
  const ch = m.channels.at(-1);
  await ch.handlers[0].cb({
    eventType: 'UPDATE',
    new: { state: 'playing', started_at: '2026-01-01T01:00:00.000Z', config: {} },
  });
  await flush();
  assert.equal(m.goCalls.at(-1).name, 'countdown');
  assert.equal(m.goCalls.at(-1).params.label, 'Cambiando la palabra…');
  void shell;
});

// ---- Resultado -------------------------------------------------------------

async function mountResult({ isHost = false, result }) {
  m.state.isHost = isHost;
  m.tables.rooms = { data: { state: 'result', config: { result } }, error: null };
  const shell = m.screens['result']();
  await flush();
  return shell;
}

test('resultado reveals the impostor player with avatar and the word, with no vote UI or win/lose framing', async () => {
  const shell = await mountResult({
    isHost: true,
    result: {
      phase: 'reveal',
      impostors: ['Beto'],
      impostor_players: [{ id: 'p2', name: 'Beto', avatar: 'cat' }],
      word: 'Tacos',
    },
  });

  assert.ok(hasClass(shell, 'result-screen'), 'root kept .result-screen');
  assert.ok(hasClass(shell, 'partida-screen'), 'root scoped to .partida-screen');
  assert.equal(shell.getAttribute('data-game'), 'impostor', 'resultado exposes the Impostor theme hook');
  assert.doesNotMatch(norm(shell.textContent), /\bhost\b/i, 'host result does not state the host role');
  const head = findByClass(shell, 'head');
  assert.ok(findByClass(head, 'orn'), 'resultado ornament divider missing');
  assert.ok(head, 'result poster head missing');
  assert.equal(findByClass(head, 'kicker'), undefined, 'result head must not show the room-code kicker');
  assert.equal(norm(findByClass(head, 'heading')?.textContent), 'Resultado');
  assert.doesNotMatch(norm(shell.textContent), /K7Q2|Sala\s+[A-Z0-9]{4}/i, 'resultado must not show the room code');

  const ticket = findByClass(shell, 'result-ticket');
  assert.ok(ticket, 'result ticket missing');
  assert.ok(hasClass(ticket, 'ticket') && hasClass(ticket, 'ticket--impostor'), 'result ticket vocabulary missing');
  assert.ok(findByClass(ticket, 't-band'), 'result band missing');
  assert.equal(norm(findByClass(ticket, 'verdict')?.textContent), 'El impostor era…');
  const rows = findAllByClass(ticket, 'impostor-row');
  assert.equal(rows.length, 1);
  assert.ok(hasClass(findByClass(rows[0], 'player-avatar'), 'player-avatar'), 'impostor avatar missing');
  assert.match(norm(rows[0].textContent), /Beto/);
  const stats = findAllByClass(ticket, 'stat-line');
  assert.equal(stats.length, 1);
  assert.equal(norm(findByClass(stats[0], 'stat-label')?.textContent), 'La palabra era');
  assert.equal(norm(findByClass(stats[0], 'stat-value')?.textContent), 'Tacos');
  assert.doesNotMatch(norm(shell.textContent), /Votos recibidos|voto|¡Ganaste!|Perdiste|Escapaste|tally|caught/i);
  assert.equal(findByClass(shell, 'tally'), undefined);
  assert.ok(findByClass(shell, 'dock'), 'result dock missing');
  const again = findButtonByText(shell, 'Jugar otra ronda');
  assert.ok(again && hasClass(again, 'btn') && hasClass(again, 'primary'), 'host restart button hook missing');
  assert.doesNotMatch(norm(shell.textContent), /\bIA\b|\bAI\b|inteligencia artificial/);
});

test('resultado lists multiple impostors and keeps the guest waiting on the host', async () => {
  const shell = await mountResult({
    isHost: false,
    result: {
      phase: 'reveal',
      impostors: ['Beto', 'Dany'],
      impostor_players: [
        { id: 'p2', name: 'Beto', avatar: 'cat' },
        { id: 'p5', name: 'Dany', avatar: null },
      ],
      word: 'Tacos',
    },
  });
  const rows = findAllByClass(findByClass(shell, 'result-ticket'), 'impostor-row');
  assert.equal(rows.length, 2);
  assert.match(norm(rows[0].textContent), /Beto/);
  assert.match(norm(rows[1].textContent), /Dany/);
  const waiting = findByClass(shell, 'waiting-chip');
  assert.equal(norm(waiting?.textContent), 'Esperando la siguiente ronda…');
  assert.doesNotMatch(norm(shell.textContent), /\bhost\b/i, 'guest resultado never mentions host');
  assert.equal(findButtonByText(shell, 'Jugar otra ronda'), undefined);
});

test('resultado follows the host back to the lobby', async () => {
  await mountResult({
    isHost: false,
    result: { phase: 'reveal', impostor_players: [{ id: 'p2', name: 'Beto', avatar: null }], word: 'Tacos' },
  });
  const ch = m.channels.at(-1);
  await ch.handlers[0].cb({
    eventType: 'UPDATE',
    new: { state: 'lobby', config: {} },
  });
  await flush();
  assert.deepEqual(m.goCalls.at(-1), { name: 'lobby', params: {} });
});

test('resultado follows a new round to countdown without host wording', async () => {
  await mountResult({
    isHost: false,
    result: { phase: 'reveal', impostor_players: [{ id: 'p2', name: 'Beto', avatar: null }], word: 'Tacos' },
  });
  const ch = m.channels.at(-1);
  await ch.handlers[0].cb({
    eventType: 'UPDATE',
    new: { state: 'playing', started_at: '2026-01-01T01:00:00.000Z', config: {} },
  });
  await flush();
  assert.equal(m.goCalls.at(-1).name, 'countdown');
  assert.equal(m.goCalls.at(-1).params.label, 'Cambiando la palabra…');
  assert.doesNotMatch(m.goCalls.at(-1).params.label, /\bhost\b/i);
});

test('Impostor guest-facing screens contain no «host» copy', async () => {
  m.state.roomPlayers = [{ id: 'p1', name: 'Ana' }, { id: 'p2', name: 'Beto' }, { id: 'p3', name: 'Caro' }];
  m.state.room = { config: { impostors: 1 } };
  const countdown = m.screens['countdown']({ startedAt: new Date(Date.now() + 2000).toISOString() });
  const card = await mountCard();
  const result = await mountResult({
    isHost: false,
    result: {
      phase: 'reveal',
      impostors: ['Beto'],
      impostor_players: [{ id: 'p2', name: 'Beto', avatar: 'cat' }],
      word: 'Tacos',
    },
  });
  for (const [name, tree] of [['reparto', countdown], ['carta', card], ['resultado', result]]) {
    const copy = walk(tree)
      .flatMap((n) => [n.textContent ?? '', ...Object.values(n.attrs ?? {})])
      .join(' ');
    assert.doesNotMatch(norm(copy), /\bhost\b/i, `${name} guest copy must not mention host`);
  }
});

test('card loading placeholder is a centered envelope card with seal and label, not a full-width band', async () => {
  const shell = m.screens['card']();
  const loading = findByClass(shell, 'card-loading');
  assert.ok(loading, 'card loading placeholder missing');
  assert.ok(findByClass(loading, 'env-seal'), 'loading placeholder keeps the wax seal');
  assert.equal(norm(findByClass(loading, 'card-loading__label')?.textContent), 'Repartiendo cartas…');
  await flush();

  const css = readFileSync(new URL('../src/games/impostor/partida.css', import.meta.url), 'utf8');
  const start = css.indexOf('.screen.card-screen .card.card-loading');
  assert.ok(start >= 0, 'card-loading rule missing');
  const rule = css.slice(start, css.indexOf('}', start));
  assert.match(rule, /width:\s*min\(100%,\s*20rem\)/, 'loading card is a contained ticket, not full width');
  assert.doesNotMatch(rule, /width:\s*100%/, 'loading card must not span edge to edge');
  assert.doesNotMatch(rule, /height:\s*7\.75rem/, 'loading card must size to its envelope content');
});

test('legacy voting copy and screens are gone from the Impostor client', () => {
  const files = [
    'src/games/impostor/main.js',
    'src/games/impostor/config-rules.js',
    'src/games/impostor/screens/card.js',
    'src/games/impostor/screens/config.js',
    'src/games/impostor/screens/countdown.js',
    'src/games/impostor/screens/vote.js',
    'src/games/impostor/partida.css',
    'src/games/impostor/config.css',
  ];
  const source = files.map((f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8')).join('\n');
  for (const legacy of [
    /Todos listos, a votar/,
    /25 s para votar/,
    /Tiempo para votar/,
    /Empate: nadie fue eliminado/,
    /Con menos de 5 jugadores/,
    /Votos recibidos/,
    /¡Escapaste!/,
    /Perdiste/,
    /Omitir voto/,
    /¿Quién es el impostor\?/,
    /Revelar impostor al expulsar/,
    /registerScreen\('vote'/,
    /vote-ticket/,
    /vote-screen/,
  ]) {
    assert.doesNotMatch(source, legacy, `legacy voting code/text still present: ${legacy}`);
  }
});

// ---- Stylesheet contract ---------------------------------------------------

test('partida.css scopes the new styles, disables motion and keeps the compact card', () => {
  const css = readFileSync(new URL('../src/games/impostor/partida.css', import.meta.url), 'utf8');
  assert.match(css, /\.partida-screen/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*no-preference\)/);
  assert.match(css, /card-ticket[\s\S]*aspect-ratio:\s*auto/, 'compact card must drop the giant card aspect ratio');
  assert.match(css, /min-height:\s*(2\.75rem|3\.1rem|3\.25rem)/, 'interactive targets need >=44px');
  assert.doesNotMatch(css, /\.config-screen|\.subasta/);
  assert.doesNotMatch(css, /\.vote-screen|\.vote-ticket|\.tally/);
  assert.doesNotMatch(css, /\bIA\b|\bAI\b|inteligencia artificial/);
  assert.doesNotMatch(css, /\.impostor-label|\.card-glyph/, 'role-specific card classes must be gone');
  assert.match(css, /\.card-helper[^{]*\{[^}]*min-height/, 'helper line must reserve its height');
  const mansion = readFileSync(new URL('../src/games/impostor/mansion-clue.css', import.meta.url), 'utf8');
  assert.doesNotMatch(mansion, /\.impostor-label|\.card-glyph/, 'role-specific card classes must be gone from the mansion theme');
});

// ---- topbar labels ---------------------------------------------------------

test('carta y resultado label the room exit «Salir de la sala» and keep leaving the room for home', async () => {
  const cardShell = await mountCard();
  const cardBack = findByClass(cardShell, 'back');
  assert.ok(cardBack, 'carta topbar back button missing');
  assert.equal(norm(cardBack.textContent), 'Salir de la sala');
  assert.equal(cardBack.getAttribute('aria-label'), 'Salir de la sala');
  cardBack.dispatch('click');
  await flush();
  assert.equal(m.leaveCalls, 1, 'carta leave still leaves the room');
  assert.deepEqual(m.goCalls.at(-1), { name: 'home', params: {} });

  m.goCalls.length = 0;
  m.leaveCalls = 0;
  const resultShell = await mountResult({
    isHost: true,
    result: {
      phase: 'reveal',
      impostors: ['Beto'],
      impostor_players: [{ id: 'p2', name: 'Beto', avatar: 'cat' }],
      word: 'Tacos',
    },
  });
  const resultBack = findByClass(resultShell, 'back');
  assert.ok(resultBack, 'resultado topbar back button missing');
  assert.equal(norm(resultBack.textContent), 'Salir de la sala');
  assert.equal(resultBack.getAttribute('aria-label'), 'Salir de la sala');
  resultBack.dispatch('click');
  await flush();
  assert.equal(m.leaveCalls, 1, 'resultado leave still leaves the room');
  assert.deepEqual(m.goCalls.at(-1), { name: 'home', params: {} });
});
