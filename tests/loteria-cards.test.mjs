import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Subasta end screen, «Las mesas» (design/subasta-veredicto/01-mesas.html):
 * one table per player with their characters and the AI's five criteria notes
 * (A Aura, T Trayectoria e Historia, U Utilidad Real / Práctica,
 * Q Química / Escenas y Comedia, L Legado / Impacto).
 *
 * Rules from the spec that this file pins: no money, no sums, no ranking or
 * winner, «—» when a score is missing (demo games, an RPC not deployed yet),
 * and the two canvas comments about the removed subtitle and footer.
 *
 * The real component is mounted with only its DOM/UI helpers mocked, so the
 * assertions read the public output (what a player sees), never internals.
 */

// ---- minimal DOM / helper stubs -------------------------------------------

function flatten(kids) {
  return kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
}

function makeNode(tag, attrs = {}) {
  const node = { tag, className: attrs.class ?? '', attrs: { ...attrs }, children: [] };
  node.append = (...kids) => {
    for (const kid of flatten(kids)) {
      if (kid && typeof kid === 'object') kid.parent = node;
      node.children.push(kid);
    }
  };
  node.setAttribute = (name, value) => { node.attrs[name] = value; };
  Object.defineProperty(node, 'textContent', {
    get() { return node.children.map((c) => (typeof c === 'string' ? c : c.textContent)).join(''); },
    configurable: true,
  });
  return node;
}

function el(tag, attrs = {}, ...children) {
  const node = makeNode(tag, attrs);
  node.children = flatten(children);
  for (const kid of node.children) if (kid && typeof kid === 'object') kid.parent = node;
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

const classes = (node) => String(node.className || '').split(/\s+/).filter(Boolean);

function findAllByClass(root, cls) {
  return descendants(root).filter((n) => classes(n).includes(cls));
}

function findByClass(root, cls) {
  return findAllByClass(root, cls)[0];
}

function findAllByTag(root, tag) {
  return descendants(root).filter((n) => n.tag === tag);
}

function findByTag(root, tag) {
  return findAllByTag(root, tag)[0];
}

const text = (node) => node?.textContent ?? '';

/** The five note cells of one character row, in A/T/U/Q/L order. */
function notes(row) {
  return findAllByTag(row, 'td')
    .filter((td) => classes(td).includes('note'))
    .map((td) => text(td));
}

// ---- module mocks ---------------------------------------------------------

const m = {
  el,
  icons: new Proxy({}, { get() { return () => makeNode('svg', { class: 'ic' }); } }),
  avatarBadge: (player, deps) =>
    el('span', { class: 'player-avatar', 'aria-hidden': 'true' }, player?.avatar ?? 'dot'),
};
globalThis.__loteria = m;

const UI_SRC = `export const el = (...a) => globalThis.__loteria.el(...a);`;
const ICONS_SRC = `export const icons = globalThis.__loteria.icons;`;
const AVATAR_SRC = `export const avatarBadge = (p, deps) => globalThis.__loteria.avatarBadge(p, deps);`;

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('/src/shared/ui.js')) return { format: 'module', shortCircuit: true, source: UI_SRC };
    if (url.endsWith('/src/shared/icons.js')) return { format: 'module', shortCircuit: true, source: ICONS_SRC };
    if (url.endsWith('/src/shared/avatars.js')) return { format: 'module', shortCircuit: true, source: AVATAR_SRC };
    return nextLoad(url, context);
  },
});

const { loteriaCards } = await import('../src/games/subasta/components/loteria-cards.js');

// ---- fixtures -------------------------------------------------------------

const CHAR_NAMES = ['Vegeta', 'Armadura de batalla', 'Radar del dragón', 'Semilla del ermitaño'];

const TEAMS = [
  {
    id: 'host',
    name: 'Hosta',
    avatar: 'crown',
    items: CHAR_NAMES.map((name, i) => ({ name, cost: 4 - i })),
  },
  {
    id: 'p2',
    name: 'Beto',
    avatar: null,
    items: ['Cápsula Hoi-Poi', 'Nube voladora', 'Traje de Goku niño', 'Bastón de Yajirobe']
      .map((name, i) => ({ name, cost: i })),
  },
];

const ROWS = [
  { name: 'Vegeta', aura: 9.1, trayectoria: 9.4, utilidad: 8.6, quimica: 7.9, legado: 9.5 },
  { name: 'Armadura de batalla', aura: 8.4, trayectoria: 8.8, utilidad: 7.6, quimica: 7.2, legado: 8.9 },
  { name: 'Radar del dragón', aura: 7.8, trayectoria: 8.2, utilidad: 8.9, quimica: 6.0, legado: 8.4 },
  { name: 'Semilla del ermitaño', aura: 6.2, trayectoria: 7.1, utilidad: 9.0, quimica: 6.4, legado: 5.8 },
  { name: 'Cápsula Hoi-Poi', aura: 8.2, trayectoria: 8.6, utilidad: 8.4, quimica: 7.0, legado: 8.8 },
  { name: 'Nube voladora', aura: 8.9, trayectoria: 7.4, utilidad: 6.8, quimica: 8.6, legado: 8.2 },
  { name: 'Traje de Goku niño', aura: 6.6, trayectoria: 7.0, utilidad: 5.8, quimica: 7.4, legado: 7.2 },
  { name: 'Bastón de Yajirobe', aura: 5.9, trayectoria: 6.4, utilidad: 7.8, quimica: 6.2, legado: 5.5 },
];

const render = (teams = TEAMS, rows = ROWS) => loteriaCards(teams, rows);

// ---- hero: the handoff copy, minus the two removed lines -------------------

test('the hero is exactly Ale\'s kicker and title, with no IA subtitle', () => {
  const root = render();

  const kicker = findByClass(root, 'headline-kicker');
  assert.ok(kicker, 'the kicker is missing');
  assert.equal(text(kicker), 'Y el ganador es…');

  const title = findByClass(root, 'headline-title');
  assert.ok(title, 'the title is missing');
  assert.equal(text(title), '¡Que empiece el debate!');

  // Canvas comment yov2ujs9: «Los puntos son de la IA. El veredicto es suyo.»
  assert.doesNotMatch(text(root), /Los puntos son de la IA/);
  assert.doesNotMatch(text(root), /El veredicto es suyo/);
  assert.equal(findByClass(root, 'headline-sub'), undefined, 'the subtitle must be gone');

  // Canvas comment 0bqgb64i: «La IA puntuó cada personaje de 0.0 a 10.0…»
  assert.doesNotMatch(text(root), /La IA puntuó cada personaje/);
  assert.doesNotMatch(text(root), /Sin sumas: la charla decide/);
});

// ---- criteria key card ----------------------------------------------------

test('the key card names the five criteria with their letters', () => {
  const root = render();
  const key = findByClass(root, 'key-card');
  assert.ok(key, 'the criteria key card is missing');

  const labels = [
    'Aura',
    'Trayectoria e Historia',
    'Utilidad Real / Práctica',
    'Química / Escenas y Comedia',
    'Legado / Impacto',
  ];
  for (const label of labels) {
    assert.ok(text(key).includes(label), `the key card does not name «${label}»`);
  }

  const letters = findAllByClass(key, 'letter').map(text);
  assert.deepEqual(letters, ['A', 'T', 'U', 'Q', 'L']);
});

// ---- one table per player -------------------------------------------------

test('one table per player: avatar, name, character count and their characters', () => {
  const root = render();
  const mesas = findAllByClass(root, 'mesa');
  assert.equal(mesas.length, 2, 'one table per player');

  assert.deepEqual(mesas.map((m) => text(findByClass(m, 'mesa-name'))), ['Hosta', 'Beto']);
  assert.deepEqual(mesas.map((m) => text(findByClass(m, 'mesa-count'))), ['4 personajes', '4 personajes']);
  assert.deepEqual(
    mesas.map((m) => text(findByClass(m, 'player-avatar'))),
    ['crown', 'dot'],
    'the avatar picked on the name screen comes from src/shared/avatars.js',
  );

  const rows = findAllByTag(findByTag(mesas[0], 'tbody'), 'tr');
  assert.deepEqual(rows.map((r) => text(findByClass(r, 'cname'))), CHAR_NAMES);
  assert.deepEqual(notes(rows[0]), ['9.1', '9.4', '8.6', '7.9', '9.5']);

  const head = findAllByTag(findByTag(mesas[0], 'thead'), 'th');
  assert.equal(text(head[0]), 'Personaje');
  assert.deepEqual(head.slice(1).map(text), ['A', 'T', 'U', 'Q', 'L']);
  for (const th of head) assert.equal(th.attrs.scope, 'col');
  // The column letters spell themselves out for screen readers and hover.
  assert.deepEqual(
    head.slice(1).map((th) => findAllByTag(th, 'abbr')[0]?.attrs.title),
    ['Aura', 'Trayectoria e Historia', 'Utilidad Real / Práctica', 'Química / Escenas y Comedia', 'Legado / Impacto'],
  );
  assert.ok(findByClass(mesas[0], 'sr-only'), 'the table keeps a screen-reader caption');
});

test('the single-player count reads «1 personaje»', () => {
  const root = loteriaCards([{ id: 'me', name: 'Yo', avatar: null, items: [{ name: 'Vegeta' }] }], ROWS);
  assert.equal(text(findByClass(root, 'mesa-count')), '1 personaje');
});

// ---- scores: one decimal, matched by name, «—» when missing ---------------

test('notes are formatted with exactly one decimal', () => {
  const scores = [{ name: 'Vegeta', aura: 10, trayectoria: 7, utilidad: 9.14, quimica: 0, legado: 8.96 }];
  const root = loteriaCards([{ id: 'me', name: 'Yo', items: [{ name: 'Vegeta' }] }], scores);
  const row = findAllByTag(findByTag(root, 'tbody'), 'tr')[0];
  assert.deepEqual(notes(row), ['10.0', '7.0', '9.1', '0.0', '9.0']);
});

test('a score row matches its character ignoring case, accents and padding', () => {
  const scores = [
    { name: '  VÉGÉTA  ', aura: 9.1, trayectoria: 9.4, utilidad: 8.6, quimica: 7.9, legado: 9.5 },
    { name: 'capsula hoi-poi', aura: 8.2, trayectoria: 8.6, utilidad: 8.4, quimica: 7.0, legado: 8.8 },
  ];
  const teams = [
    { id: 'host', name: 'Hosta', items: [{ name: 'Vegeta' }] },
    { id: 'p2', name: 'Beto', items: [{ name: 'Cápsula Hoi-Poi' }] },
  ];
  const root = loteriaCards(teams, scores);
  const rows = findAllByTag(root, 'tr').filter((r) => findByClass(r, 'cname'));
  assert.deepEqual(notes(rows[0]), ['9.1', '9.4', '8.6', '7.9', '9.5']);
  assert.deepEqual(notes(rows[1]), ['8.2', '8.6', '8.4', '7.0', '8.8']);
});

test('missing scores are dashes, never an error', () => {
  const scores = [{ name: 'Vegeta', aura: 9.1, trayectoria: null, utilidad: '', quimica: 'n/a' }];
  const teams = [{
    id: 'me',
    name: 'Yo',
    items: [{ name: 'Vegeta' }, { name: 'Radar del dragón' }],
  }];
  const root = loteriaCards(teams, scores);
  const rows = findAllByTag(findByTag(root, 'tbody'), 'tr');
  assert.deepEqual(notes(rows[0]), ['9.1', '—', '—', '—', '—']);
  assert.deepEqual(notes(rows[1]), ['—', '—', '—', '—', '—'], 'no row at all is all dashes');
  assert.doesNotMatch(text(root), /error|falló|no se pudo|sin datos/i);
});

test('no scores at all (demo game) still paints every table with dashes', () => {
  const root = loteriaCards(TEAMS);
  assert.equal(findAllByClass(root, 'mesa').length, 2);
  const rows = findAllByTag(root, 'tr').filter((r) => findByClass(r, 'cname'));
  assert.equal(rows.length, 8);
  for (const row of rows) assert.deepEqual(notes(row), ['—', '—', '—', '—', '—']);
  assert.doesNotMatch(text(root), /error|falló|no se pudo/i);
});

// ---- the rules that must never come back ----------------------------------

test('no money, no sums, no ranking and no winner', () => {
  const root = render();
  const all = text(root);

  assert.doesNotMatch(all, /\$/, 'money must never appear on the end screen');
  assert.doesNotMatch(all, /gastad|regalad|precio|costo|dinero/i);
  assert.doesNotMatch(all, /total|suma|sumé|promedio|acumulad|puntos totales/i);
  assert.doesNotMatch(all, /ranking|puesto|podio|primer lugar|#1/i);
  assert.doesNotMatch(all, /puja/i, 'Ale\'s nephews laugh at «puja»');
  // The only mention of a winner is Ale's kicker.
  assert.equal((all.match(/ganador/gi) ?? []).length, 1);

  // The tables keep the roster order even when the last player scores higher:
  // the notes open the debate, they do not rank anybody.
  const lopsided = [
    { id: 'a', name: 'Primero', items: [{ name: 'Vegeta' }] },
    { id: 'b', name: 'Segundo', items: [{ name: 'Radar del dragón' }] },
  ];
  const scores = [
    { name: 'Vegeta', aura: 1, trayectoria: 1, utilidad: 1, quimica: 1, legado: 1 },
    { name: 'Radar del dragón', aura: 10, trayectoria: 10, utilidad: 10, quimica: 10, legado: 10 },
  ];
  const ordered = loteriaCards(lopsided, scores);
  assert.deepEqual(
    findAllByClass(ordered, 'mesa-name').map(text),
    ['Primero', 'Segundo'],
    'the tables are never sorted by score',
  );
});

test('a game with no characters still renders the hero and the key card', () => {
  const root = loteriaCards([]);
  assert.equal(text(findByClass(root, 'headline-title')), '¡Que empiece el debate!');
  assert.ok(findByClass(root, 'key-card'));
  assert.equal(findAllByClass(root, 'mesa').length, 0);
});
