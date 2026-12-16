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
  channels: [],
  tables: {},
  players: [],
  state: {},
  supabase: null,
  el,
  topbar: () => el('nav', { class: 'topbar' }),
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
export function topbar() { return g().topbar(); }
export function musicButton(cls) { return g().musicButton(cls); }
`;
const STATE_SRC = `
const g = () => globalThis.__partidaMocks;
export const state = new Proxy({}, {
  get(_t, prop) { return g().state[prop]; },
  set(_t, prop, v) { g().state[prop] = v; return true; },
});
export const leaveRoom = async () => {};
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
  m.state.room = { config: { impostors: 1, vote_seconds: 25 } };
  const startedAt = new Date(Date.now() + 2000).toISOString();
  const shell = m.screens['countdown']({ startedAt });

  assert.ok(hasClass(shell, 'screen'), 'root kept .screen');
  assert.ok(hasClass(shell, 'countdown-screen'), 'root kept .countdown-screen');
  assert.ok(hasClass(shell, 'partida-screen'), 'root scoped to .partida-screen');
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
  assert.match(norm(findByClass(shell, 'facts-line')?.textContent), /5 jugadores · 1 impostor · 25 s para votar/);
  assert.ok(findByClass(shell, 'music-btn'), 'music button missing');
  assert.doesNotMatch(norm(shell.textContent), /\bIA\b|\bAI\b|inteligencia artificial/);
});

// ---- Carta -----------------------------------------------------------------

async function mountCard({ isImpostor = false, word = 'tacos', companions = null, playersCount = 5 } = {}) {
  m.tables = {
    hands: { data: { word, is_impostor: isImpostor, room_code: 'K7Q2', companions, hint: '' }, error: null },
    rooms: { data: { config: { category: 'comida', impostors: 1, vote_seconds: 25 } }, error: null },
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
  assert.ok(findByClass(shell, 'stage'), 'card stage missing');
  const head = findByClass(shell, 'head');
  assert.ok(head, 'card poster head missing');
  assert.equal(norm(findByClass(head, 'heading')?.textContent), 'Tu carta');
  assert.equal(norm(findByClass(head, 'kicker')?.textContent), 'Comida');
  assert.doesNotMatch(norm(shell.textContent), /K7Q2|Sala\s+[A-Z0-9]{4}/i, 'carta must not show the room code');

  const card = findByClass(shell, 'card');
  assert.ok(card, 'card lost .card hook');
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
  assert.ok(findByClass(shell, 'card-rules'), 'card rules missing');
  assert.ok(findButtonByText(shell, 'Todos listos, a votar'), 'ready button hook missing');

  card.dispatch('click');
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
  assert.equal(norm(findByClass(impostorCard, 'impostor-label')?.textContent), 'IMPOSTOR');
  assert.equal(
    norm(findByClass(impostorCard, 'card-sub')?.textContent),
    'No tienes palabra — inventa y que no te descubran',
  );
  assert.equal(norm(findByClass(impostorCard, 'card-companions')?.textContent), 'Compañero: Beto');
  assert.equal(findByClass(impostorCard, 'word'), undefined, 'impostor card must not render a word');
  assert.doesNotMatch(norm(impostorCard.textContent), /[«»]/);
});

// ---- Votación --------------------------------------------------------------

test('votación renders the poster head, timer chip and voting tickets with exact-name hooks', async () => {
  m.tables.players = {
    data: [
      { id: 'p1', name: 'Ana', avatar: null },
      { id: 'p2', name: 'Luis', avatar: 'cat' },
    ],
    error: null,
  };
  m.tables.rooms = { data: { config: { vote_deadline: Date.now() + 60_000 } }, error: null };
  const shell = m.screens['vote']();
  await flush();

  assert.ok(hasClass(shell, 'vote') && hasClass(shell, 'vote-screen'), 'root kept .vote/.vote-screen');
  assert.ok(hasClass(shell, 'partida-screen'), 'root scoped to .partida-screen');
  assert.ok(findByClass(shell, 'stage'), 'vote stage missing');
  const head = findByClass(shell, 'head');
  assert.ok(head, 'vote poster head missing');
  assert.equal(norm(findByClass(head, 'kicker')?.textContent), 'Votación');
  assert.doesNotMatch(norm(shell.textContent), /K7Q2|Sala\s+[A-Z0-9]{4}/i, 'votación must not show the room code');
  assert.equal(norm(findByClass(head, 'heading')?.textContent), '¿Quién es el impostor?');
  assert.equal(norm(findByClass(head, 'head-sub')?.textContent), '2 juegan — uno no sabe su palabra');

  const timer = findByClass(shell, 'vote-timer');
  assert.ok(timer, 'vote timer hook missing');
  assert.equal(timer.getAttribute('role'), 'timer');
  assert.ok(hasClass(timer, 'timer-chip'), 'timer chip class missing');
  assert.match(norm(timer.textContent), /^Tiempo para votar: \d+ s$/);

  const list = findByClass(shell, 'vote-list');
  assert.ok(list, 'vote-list hook missing');
  assert.equal(list.getAttribute('role'), 'group');
  const buttons = findAllByClass(shell, 'vote-btn');
  assert.equal(buttons.length, 2, 'expected one target ticket plus the skip ticket');
  const luisBtn = buttons.find((b) => b.tag === 'button' && String(b.textContent).includes('Luis'));
  assert.ok(luisBtn, 'target vote button missing');
  assert.ok(hasClass(luisBtn, 'ticket') && hasClass(luisBtn, 'vote-ticket'), 'vote ticket vocabulary missing');
  assert.ok(findByClass(luisBtn, 't-band'), 'target ticket band missing');
  assert.equal(norm(findByClass(luisBtn, 'vote-name')?.textContent), 'Luis');
  assert.equal(findByClass(luisBtn, 't-stub')?.getAttribute('aria-hidden'), 'true', 'stub must be excluded from the accessible name');
  assert.equal(norm(findByClass(luisBtn, 't-stub-label')?.textContent), 'Votar');
  assert.ok(findByClass(luisBtn, 'player-avatar'), 'target avatar missing');

  const skip = findButtonByText(shell, 'Omitir voto');
  assert.ok(skip && hasClass(skip, 'skip-btn') && hasClass(skip, 'skip-ticket'), 'skip ticket hook missing');
  assert.equal(findByClass(skip, 't-stub')?.getAttribute('aria-hidden'), 'true', 'skip stub must be aria-hidden');
  assert.equal(norm(findByClass(skip, 'vote-name')?.textContent), 'Omitir voto');
  assert.ok(findByClass(shell, 'waiting-chip'), 'waiting chip missing');
  assert.match(norm(shell.textContent), /Elige a quién acusan…/);
  assert.doesNotMatch(norm(shell.textContent), /[«»]|\bIA\b|\bAI\b|inteligencia artificial/);
});

// ---- Resultado -------------------------------------------------------------

async function mountResult({ isHost = false, isImpostor = false, result }) {
  m.state.isHost = isHost;
  m.tables.rooms = { data: { config: { result } }, error: null };
  m.tables.hands = { data: { is_impostor: isImpostor }, error: null };
  const shell = m.screens['result']();
  await flush();
  return shell;
}

test('resultado final renders the verdict ticket without « » around the word and keeps controls', async () => {
  const shell = await mountResult({
    isHost: true,
    result: {
      votes: [
        { id: 'p2', name: 'Beto', avatar: null, votes: 3 },
        { id: 'p1', name: 'Ana', avatar: 'cat', votes: 1 },
      ],
      winners: ['Ana', 'Fer', 'Chuy'],
      impostors: ['Beto'],
      word: 'Tacos',
      tie: false,
      caught: true,
    },
  });

  assert.ok(hasClass(shell, 'result-screen'), 'root kept .result-screen');
  assert.ok(hasClass(shell, 'partida-screen'), 'root scoped to .partida-screen');
  const head = findByClass(shell, 'head');
  assert.ok(head, 'result poster head missing');
  assert.equal(findByClass(head, 'kicker'), undefined, 'result head must not show the room-code kicker');
  assert.equal(norm(findByClass(head, 'heading')?.textContent), 'Resultado');
  assert.doesNotMatch(norm(shell.textContent), /K7Q2|Sala\s+[A-Z0-9]{4}/i, 'resultado must not show the room code');

  const ticket = findByClass(shell, 'result-ticket');
  assert.ok(ticket, 'result ticket missing');
  assert.ok(hasClass(ticket, 'ticket') && hasClass(ticket, 'ticket--impostor'), 'result ticket vocabulary missing');
  assert.ok(findByClass(ticket, 't-band'), 'result band missing');
  assert.equal(norm(findByClass(ticket, 'verdict')?.textContent), '¡Ganaste!');
  assert.equal(norm(findByClass(ticket, 'verdict-kicker')?.textContent), 'Atrapaste al impostor.');
  const stats = findAllByClass(ticket, 'stat-value').map((n) => norm(n.textContent));
  assert.deepEqual(stats, ['Beto', 'Tacos']);
  assert.doesNotMatch(norm(ticket.textContent), /[«»]/, 'secret word must not be wrapped in « »');
  assert.equal(findByClass(ticket, 't-stub-num')?.textContent, '1');

  const tally = findByClass(shell, 'tally');
  assert.ok(tally, 'tally missing');
  assert.equal(norm(findByClass(tally, 'tally-title')?.textContent), 'Votos recibidos');
  const rows = findAllByClass(tally, 'tally-row');
  assert.equal(rows.length, 2);
  assert.ok(rows.some((r) => hasClass(r, 'me') && norm(r.textContent).includes('Ana')), 'own tally row hook missing');
  assert.ok(findByClass(shell, 'dock'), 'result dock missing');
  const again = findButtonByText(shell, 'Jugar otra ronda');
  assert.ok(again && hasClass(again, 'btn') && hasClass(again, 'primary'), 'host restart button hook missing');
  assert.doesNotMatch(norm(shell.textContent), /\bIA\b|\bAI\b|inteligencia artificial/);
});

test('resultado expulsión never discloses the role in the ticket and preserves the waiting chip', async () => {
  const shell = await mountResult({
    isHost: false,
    result: {
      phase: 'eliminated',
      eliminated: { id: 'p2', name: 'Luis' },
      votes: [{ id: 'p2', name: 'Luis', avatar: null, votes: 1 }],
    },
  });

  const ticket = findByClass(shell, 'result-ticket');
  assert.ok(ticket, 'eliminated result ticket missing');
  assert.match(norm(ticket.textContent), /Luis ha sido expulsado/);
  assert.doesNotMatch(norm(ticket.textContent), /impostor|palabra|[«»]/i, 'ticket leaked hidden role/word info');
  assert.doesNotMatch(norm(ticket.textContent), /Quedan/, 'impostors_left must stay hidden when reveal is off');
  const waiting = findByClass(shell, 'waiting-chip');
  assert.equal(norm(waiting?.textContent), 'Esperando al host…');
  assert.equal(findButtonByText(shell, 'Otra votación'), undefined, 'joiner must not see host controls');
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
  assert.doesNotMatch(css, /\bIA\b|\bAI\b|inteligencia artificial/);
});
