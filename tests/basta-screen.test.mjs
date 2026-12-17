// Basta — mounts the real local screen in Node with a minimal fake DOM and
// mocked Vite/astro modules. The flow is: mode screen first (Tradicional by
// default, Revoltijo shows the exact 10-category sample that will be played),
// then the paper-sheet round with validation, BASTA gating and «Otra ronda»
// returning to the mode screen with the remembered mode.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { CARD_WARNING } from '../src/shared/text-privacy.js';

// ---- tiny fake DOM ---------------------------------------------------------

function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node !== 'object') return String(node);
  return (node.children ?? []).map(textOf).join(' ');
}

function makeNode(tag) {
  const node = {
    tag,
    children: [],
    parentNode: null,
    _attrs: new Map(),
    _listeners: new Map(),
    _className: '',
    value: '',
    disabled: false,
    hidden: false,
  };
  const classes = new Set();
  Object.defineProperty(node, 'className', {
    get() { return node._className; },
    set(v) {
      node._className = String(v ?? '');
      classes.clear();
      for (const token of node._className.split(/\s+/).filter(Boolean)) classes.add(token);
    },
  });
  Object.defineProperty(node, 'textContent', {
    get() { return textOf(node); },
    set(v) {
      node.children = v === '' || v === null || v === undefined ? [] : [String(v)];
    },
  });
  node.classList = {
    add(...tokens) { for (const t of tokens) classes.add(t); },
    remove(...tokens) { for (const t of tokens) classes.delete(t); },
    toggle(token, force) {
      const on = force === undefined ? !classes.has(token) : Boolean(force);
      if (on) classes.add(token);
      else classes.delete(token);
      return on;
    },
    contains(token) { return classes.has(token); },
  };
  node.setAttribute = (key, value) => {
    const k = String(key);
    node._attrs.set(k, String(value));
    if (k === 'class') node.className = value;
    if (k === 'hidden') node.hidden = true;
    if (k === 'disabled') node.disabled = true;
    if (k === 'id') node.id = String(value);
  };
  node.getAttribute = (key) => (node._attrs.has(key) ? node._attrs.get(key) : null);
  node.hasAttribute = (key) => node._attrs.has(key);
  node.removeAttribute = (key) => {
    node._attrs.delete(key);
    if (key === 'hidden') node.hidden = false;
    if (key === 'disabled') node.disabled = false;
  };
  node.addEventListener = (type, fn) => {
    const arr = node._listeners.get(type) ?? [];
    arr.push(fn);
    node._listeners.set(type, arr);
  };
  node.dispatchEvent = (event) => {
    const ev = { preventDefault() {}, ...event };
    for (const fn of node._listeners.get(ev.type) ?? []) fn(ev);
  };
  node.append = (...kids) => {
    for (const kid of kids.flat(Infinity)) {
      if (kid === null || kid === undefined || kid === false) continue;
      if (typeof kid === 'object') {
        kid.parentNode = node;
        node.children.push(kid);
      } else {
        node.children.push(String(kid));
      }
    }
  };
  node.replaceChildren = (...kids) => {
    node.children = [];
    node.append(...kids);
  };
  node.focus = () => { globalThis.document.activeElement = node; };
  node.blur = () => {};
  if (tag === 'template') {
    node._innerHTML = '';
    node.content = {
      firstElementChild: null,
    };
    Object.defineProperty(node, 'innerHTML', {
      get() { return node._innerHTML; },
      set(v) {
        node._innerHTML = String(v);
        node.content.firstElementChild = makeNode('svg');
      },
    });
  }
  return node;
}

function findAll(node, match, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (match(node)) out.push(node);
  for (const child of node.children ?? []) findAll(child, match, out);
  return out;
}

const byClass = (node, cls) => findAll(node, (n) => n.classList?.contains?.(cls));
const byRole = (node, role) => findAll(node, (n) => n.getAttribute?.('role') === role)[0];
const radiosOf = (root) => findAll(root, (n) => n.getAttribute?.('role') === 'radio');
const radioByMode = (root, mode) => radiosOf(root).find((r) => r.getAttribute('data-mode') === mode);
const chipsOf = (root) => byClass(root, 'basta-cat-chip');
const chipLabels = (root) => chipsOf(root).map((chip) => textOf(chip).trim());

// ---- module mocks ----------------------------------------------------------

registerHooks({
  load(url, context, nextLoad) {
    if (url.includes('astro:transitions/client')) {
      return { format: 'module', shortCircuit: true, source: 'export const navigate = () => {};' };
    }
    if (url.includes('lucide-static')) {
      return { format: 'module', shortCircuit: true, source: 'export default "<svg></svg>";' };
    }
    if (url.endsWith('/src/shared/viewport.js')) {
      return { format: 'module', shortCircuit: true, source: 'export {};' };
    }
    if (url.endsWith('/src/shared/lifecycle.js')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: 'export const pageInterval = () => 0; export const clearPageInterval = () => {};',
      };
    }
    if (url.endsWith('/src/shared/icons.js')) {
      return {
        format: 'module',
        shortCircuit: true,
        source: `
          const fake = (cls, icon) => ({ tag: 'svg', icon, classList: { add() {}, contains() { return false; } }, children: [], setAttribute() {}, append() {} });
          export const icons = new Proxy({}, { get: (_t, prop) => (cls) => fake(cls, prop) });
        `,
      };
    }
    return nextLoad(url, context);
  },
});

globalThis.Node = Object;
Object.defineProperty(globalThis, 'document', {
  value: {
    activeElement: null,
    createElement(tag) { return makeNode(tag); },
    createTextNode(text) { return String(text); },
  },
  configurable: true,
});

const { ALL } = await import('../src/games/basta/categories.js');
const { ROUND_CATEGORY_COUNT } = await import('../src/games/basta/basta.js');
const { mountBasta } = await import('../src/games/basta/screen.js');

const allKeys = new Set(ALL.map((category) => category.key));
const labelByKey = new Map(ALL.map((category) => [category.key, category.label]));
const FIXED_KEYS = ['nombre', 'apellido', 'lugar', 'fruto', 'animal', 'cosa'];
const FIXED_LABELS = ['Nombre', 'Apellido', 'Lugar', 'Flor o fruto', 'Animal', 'Cosa'];
const STORAGE_KEY = 'basta-mode';

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem(key) { return data.has(key) ? data.get(key) : null; },
    setItem(key, value) { data.set(key, String(value)); },
    snapshot() { return Object.fromEntries(data); },
  };
}

let activeController = null;
after(() => activeController?.stop?.());

function mount({ seed = 11, storage, demo = false } = {}) {
  activeController?.stop?.();
  globalThis.document.activeElement = null;
  const root = makeNode('div');
  const controller = mountBasta(root, { now: () => 1_000_000, rng: seeded(seed), storage, demo });
  activeController = controller;
  return { root, controller };
}

const rowsOf = (root) => byClass(root, 'basta-row');
const inputsOf = (root) => byClass(root, 'basta-answer');
const dockHint = (root) => byClass(root, 'dock-hint')[0] ?? byClass(root, 'start-hint')[0];
const bastaBtn = (root) => byClass(root, 'basta-btn')[0];
const startBtn = (root) => byClass(root, 'basta-start-btn')[0];
const shuffleBtn = (root) => byClass(root, 'basta-shuffle-btn')[0];
const rememberChip = (root) => byClass(root, 'basta-remember-chip')[0];

function fill(input, value) {
  input.value = value;
  input.dispatchEvent({ type: 'input' });
}

function selectMode(root, mode) {
  radioByMode(root, mode).dispatchEvent({ type: 'click' });
}

function startRound(root) {
  startBtn(root).dispatchEvent({ type: 'click' });
}

/** Fill all rows with valid answers for the current letter and press BASTA. */
function finishRound(root, controller) {
  const { letter } = controller.getState();
  inputsOf(root).forEach((input, index) => fill(input, `${letter}cosa${index}`));
  bastaBtn(root).dispatchEvent({ type: 'click' });
}

// ---- screen roots ----------------------------------------------------------

test('every Basta screen root carries data-game="basta" so the shared no-cone rule covers it', () => {
  const { root, controller } = mount();
  const screenRoot = () => root.children[0];

  assert.equal(screenRoot().getAttribute('data-game'), 'basta', 'mode screen root has the hook');
  assert.ok(screenRoot().classList.contains('screen'), 'mode root is the .screen element');

  startRound(root);
  assert.equal(screenRoot().getAttribute('data-game'), 'basta', 'round screen root has the hook');
  assert.ok(screenRoot().classList.contains('screen'), 'round root is the .screen element');

  finishRound(root, controller);
  assert.equal(screenRoot().getAttribute('data-game'), 'basta', 'end screen root has the hook');
  assert.ok(screenRoot().classList.contains('screen'), 'end root is the .screen element');
});

// ---- mode screen -----------------------------------------------------------

test('default Tradicional: mode screen first, 6 fixed chips with icons, sample line and letter hint', () => {
  const { root, controller } = mount();
  const state = controller.getState();
  assert.equal(state.screen, 'mode', 'the mode screen shows before the round');
  assert.equal(state.mode, 'trad');
  assert.equal(state.letter, undefined, 'the letter is not drawn until Jugar');
  assert.equal(rowsOf(root).length, 0, 'no round sheet before Jugar');

  const radios = radiosOf(root);
  assert.equal(radios.length, 2, 'segmented control is a radiogroup with two radios');
  assert.equal(byRole(root, 'radiogroup')?.getAttribute('aria-labelledby'), 'basta-mode-title');
  const trad = radioByMode(root, 'trad');
  const revoltijo = radioByMode(root, 'revoltijo');
  assert.equal(trad.getAttribute('aria-checked'), 'true');
  assert.equal(revoltijo.getAttribute('aria-checked'), 'false');
  assert.equal(trad.getAttribute('tabindex'), '0', 'selected radio is the roving tab stop');
  assert.equal(revoltijo.getAttribute('tabindex'), '-1');
  assert.match(radios[0].textContent, /Basta clásico/);
  assert.match(radios[1].textContent, /Mixed/);

  assert.deepEqual(chipLabels(root), FIXED_LABELS);
  for (const chip of chipsOf(root)) {
    assert.equal(findAll(chip, (node) => node.tag === 'svg').length, 1, 'each fixed chip has its icon');
  }
  assert.equal(byClass(root, 'basta-p-title')[0].textContent, 'Basta clásico');
  assert.equal(byClass(root, 'basta-p-pill')[0].textContent, '6 fijas');
  assert.equal(
    byClass(root, 'basta-sample-line')[0].textContent.trim(),
    'Esta muestra es la que vas a jugar',
  );
  assert.match(root.textContent, /La letra se sortea al empezar la ronda/);
  assert.match(root.textContent, /Las mismas seis en cada ronda/);
  assert.equal(dockHint(root).textContent, 'Listo: Basta clásico');
  assert.ok(startBtn(root), 'Jugar button exists');
  assert.equal(startBtn(root).disabled, false);
  assert.equal(rememberChip(root).hidden, true, 'no last-round chip on a first visit');
  assert.equal(shuffleBtn(root), undefined, 'Tradicional has no Otra muestra button');
});

test('switching to Revoltijo shows 10 random chips and persists basta-mode', () => {
  const storage = memoryStorage();
  const { root, controller } = mount({ storage });
  selectMode(root, 'revoltijo');

  const revoltijo = radioByMode(root, 'revoltijo');
  const trad = radioByMode(root, 'trad');
  assert.equal(revoltijo.getAttribute('aria-checked'), 'true');
  assert.equal(trad.getAttribute('aria-checked'), 'false');
  assert.equal(revoltijo.getAttribute('tabindex'), '0');
  assert.equal(trad.getAttribute('tabindex'), '-1');

  const state = controller.getState();
  assert.equal(state.mode, 'revoltijo');
  assert.equal(state.sample.length, ROUND_CATEGORY_COUNT);
  assert.equal(state.sample.length, 10);
  assert.equal(new Set(state.sample.map((category) => category.key)).size, 10, 'distinct categories');
  for (const category of state.sample) assert.ok(allKeys.has(category.key));
  assert.deepEqual(chipLabels(root), state.sample.map((category) => category.label));
  assert.equal(chipsOf(root).length, 10);
  assert.equal(byClass(root, 'basta-p-title')[0].textContent, 'Mixed');
  assert.equal(byClass(root, 'basta-p-pill')[0].textContent, 'Al azar');
  assert.equal(
    byClass(root, 'basta-sample-line')[0].textContent.trim(),
    'Esta muestra es la que vas a jugar',
  );
  assert.equal(dockHint(root).textContent, 'Listo: Mixed');
  assert.ok(shuffleBtn(root), 'Revoltijo shows Otra muestra');
  assert.equal(storage.snapshot()[STORAGE_KEY], 'revoltijo', 'mode is remembered');
});

test('Otra muestra redraws the 10 previewed categories', () => {
  const { root, controller } = mount({ storage: memoryStorage() });
  selectMode(root, 'revoltijo');
  const beforeKeys = controller.getState().sample.map((category) => category.key);
  const beforeLabels = chipLabels(root);

  shuffleBtn(root).dispatchEvent({ type: 'click' });
  const afterKeys = controller.getState().sample.map((category) => category.key);
  const afterLabels = chipLabels(root);
  assert.equal(afterKeys.length, 10);
  assert.equal(new Set(afterKeys).size, 10);
  assert.notDeepEqual(afterKeys, beforeKeys, 'Otra muestra draws a new sample');
  assert.notDeepEqual(afterLabels, beforeLabels);
  assert.deepEqual(afterLabels, controller.getState().sample.map((category) => category.label));
  assert.equal(byClass(root, 'basta-p-title')[0].textContent, 'Mixed');
});

test('Jugar starts a round whose rows are the previewed sample in exact order', () => {
  const storage = memoryStorage();
  const { root, controller } = mount({ storage });
  selectMode(root, 'revoltijo');
  const previewSample = controller.getState().sample;
  const previewLabels = chipLabels(root);
  assert.equal(previewLabels.length, 10);

  startRound(root);
  const state = controller.getState();
  assert.equal(state.screen, 'round');
  assert.equal(state.mode, 'revoltijo');
  assert.match(state.letter, /^[A-Z]$/, 'letter drawn when the round starts');
  assert.deepEqual(
    state.categories.map((category) => category.key),
    previewSample.map((category) => category.key),
  );
  const rows = rowsOf(root);
  assert.equal(rows.length, 10);
  assert.deepEqual(
    rows.map((row) => row.getAttribute('data-field')),
    previewSample.map((category) => category.key),
    'round rows match the previewed sample order',
  );
  assert.deepEqual(
    rows.map((row) => byClass(row, 'basta-cat')[0].textContent.trim()),
    previewLabels,
  );
  assert.equal(storage.snapshot()[STORAGE_KEY], 'revoltijo');
});

test('Tradicional uses the 6 fixed categories when Jugar starts the round', () => {
  const { root, controller } = mount();
  startRound(root);
  const state = controller.getState();
  assert.equal(state.screen, 'round');
  assert.equal(state.mode, 'trad');
  assert.deepEqual(state.categories.map((category) => category.key), FIXED_KEYS);
  const rows = rowsOf(root);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows.map((row) => row.getAttribute('data-field')), FIXED_KEYS);
  assert.deepEqual(
    rows.map((row) => byClass(row, 'basta-cat')[0].textContent.trim()),
    FIXED_LABELS,
  );
  const inputs = inputsOf(root);
  assert.equal(inputs.length, 6);
  inputs.forEach((input, index) => {
    assert.equal(input.getAttribute('enterkeyhint'), index === 5 ? 'done' : 'next');
  });
});

test('keyboard arrows move selection and roving tabindex in the radiogroup', () => {
  const { root, controller } = mount();
  const group = byRole(root, 'radiogroup');
  const trad = radioByMode(root, 'trad');
  const revoltijo = radioByMode(root, 'revoltijo');

  trad.focus();
  group.dispatchEvent({ type: 'keydown', key: 'ArrowRight' });
  assert.equal(document.activeElement, revoltijo, 'focus moves to the next radio');
  assert.equal(revoltijo.getAttribute('aria-checked'), 'true');
  assert.equal(revoltijo.getAttribute('tabindex'), '0');
  assert.equal(trad.getAttribute('aria-checked'), 'false');
  assert.equal(trad.getAttribute('tabindex'), '-1');
  assert.equal(controller.getState().mode, 'revoltijo');
  assert.equal(chipsOf(root).length, 10);

  group.dispatchEvent({ type: 'keydown', key: 'ArrowLeft' });
  assert.equal(document.activeElement, trad);
  assert.equal(trad.getAttribute('aria-checked'), 'true');
  assert.equal(trad.getAttribute('tabindex'), '0');
  assert.equal(revoltijo.getAttribute('aria-checked'), 'false');
  assert.equal(revoltijo.getAttribute('tabindex'), '-1');
  assert.equal(controller.getState().mode, 'trad');
  assert.equal(chipsOf(root).length, 6);

  group.dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
  assert.equal(controller.getState().mode, 'revoltijo', 'ArrowUp wraps to Revoltijo');
  group.dispatchEvent({ type: 'keydown', key: 'Home' });
  assert.equal(controller.getState().mode, 'trad', 'Home picks the first mode');
  group.dispatchEvent({ type: 'keydown', key: 'End' });
  assert.equal(controller.getState().mode, 'revoltijo', 'End picks the last mode');
});

test('remembered mode is restored on mount and the last-round chip explains it', () => {
  const storage = memoryStorage({ [STORAGE_KEY]: 'revoltijo' });
  const { root, controller } = mount({ storage });
  const state = controller.getState();
  assert.equal(state.screen, 'mode');
  assert.equal(state.mode, 'revoltijo');
  assert.equal(radioByMode(root, 'revoltijo').getAttribute('aria-checked'), 'true');
  assert.equal(radioByMode(root, 'trad').getAttribute('aria-checked'), 'false');
  assert.equal(chipsOf(root).length, 10);
  assert.equal(rememberChip(root).hidden, false);
  assert.match(rememberChip(root).textContent, /Tu última ronda fue con Mixed/);
});

test('localStorage failure is tolerated: default Tradicional, live switching and playing still work', () => {
  const throwing = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  const { root, controller } = mount({ storage: throwing });
  assert.equal(controller.getState().screen, 'mode');
  assert.equal(controller.getState().mode, 'trad');
  assert.equal(chipsOf(root).length, 6);
  selectMode(root, 'revoltijo');
  assert.equal(chipsOf(root).length, 10);
  startRound(root);
  assert.equal(rowsOf(root).length, 10);
  assert.equal(controller.getState().screen, 'round');
});

test('a throwing localStorage global also falls back to Tradicional', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('denied'); },
  });
  try {
    const { root, controller } = mount();
    assert.equal(controller.getState().mode, 'trad');
    assert.equal(chipsOf(root).length, 6);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
});

test('mode screen player copy contains no IA/AI mention', () => {
  const { root } = mount();
  assert.doesNotMatch(root.textContent, /\b(ia|ai)\b/i);
  selectMode(root, 'revoltijo');
  assert.doesNotMatch(root.textContent, /\b(ia|ai)\b/i);
});

// ---- round screen (existing behavior preserved) ----------------------------

test('a Revoltijo round shows 10 random category rows with labels, icons, hints and 44px inputs', () => {
  const { root, controller } = mount();
  selectMode(root, 'revoltijo');
  startRound(root);
  const rows = rowsOf(root);
  assert.equal(rows.length, ROUND_CATEGORY_COUNT);
  assert.equal(rows.length, 10);

  const keys = rows.map((row) => row.getAttribute('data-field'));
  assert.equal(new Set(keys).size, 10, 'no repeated categories in the round');
  for (const key of keys) assert.ok(allKeys.has(key), `${key} comes from ALL`);

  const inputs = inputsOf(root);
  assert.equal(inputs.length, 10);
  inputs.forEach((input, index) => {
    const key = keys[index];
    const label = byClass(rows[index], 'basta-cat')[0];
    assert.ok(label.textContent.includes(labelByKey.get(key)), `row label for ${key}`);
    assert.equal(label.getAttribute('for'), input.id, 'label points at its input');
    assert.equal(input.getAttribute('enterkeyhint'), index === 9 ? 'done' : 'next');
    assert.ok(input.getAttribute('aria-describedby'), 'input is described by its hint');
  });

  assert.equal(dockHint(root).textContent, 'Faltan 10 categorías');
  assert.equal(bastaBtn(root).disabled, true);
  assert.equal(controller.getState().categories.length, 10);
});

test('BASTA enables only with all 10 valid answers and keeps the exact hint copy', () => {
  const { root, controller } = mount({ seed: 23 });
  selectMode(root, 'revoltijo');
  startRound(root);
  const { letter } = controller.getState();
  const inputs = inputsOf(root);
  for (let i = 0; i < 9; i += 1) fill(inputs[i], `${letter}cosa${i}`);
  assert.equal(dockHint(root).textContent, 'Te falta 1 categoría');
  assert.equal(bastaBtn(root).disabled, true);

  fill(inputs[8], 'otra');
  assert.equal(dockHint(root).textContent, 'Te falta 1 categoría');
  assert.equal(bastaBtn(root).disabled, true);
  assert.equal(byClass(root, 'basta-row')[8].classList.contains('warn'), true);
  assert.equal(inputs[8].getAttribute('aria-invalid'), 'true');
  assert.equal(byClass(root, 'basta-hint')[8].hidden, false);

  fill(inputs[8], `${letter}cosa8`);
  fill(inputs[9], `${letter}cosa9`);
  assert.equal(dockHint(root).textContent, '¡Todo listo! Grita BASTA');
  assert.equal(bastaBtn(root).disabled, false);
});

test('Otra ronda after a Revoltijo round returns to the mode screen with the remembered mode and a fresh sample', () => {
  const storage = memoryStorage();
  const { root, controller } = mount({ seed: 31, storage });
  selectMode(root, 'revoltijo');
  startRound(root);
  const first = controller.getState();
  assert.equal(first.categories.length, 10);
  finishRound(root, controller);

  const endRows = rowsOf(root);
  assert.equal(endRows.length, 10, 'end screen lists the 10 categories');
  assert.ok(root.textContent.includes('Ronda terminada'));
  const roundKeys = first.categories.map((category) => category.key);

  bastaBtn(root).dispatchEvent({ type: 'click' });
  const back = controller.getState();
  assert.equal(back.screen, 'mode', 'Otra ronda goes back to the mode screen');
  assert.equal(back.mode, 'revoltijo', 'the remembered mode is preselected');
  assert.equal(radioByMode(root, 'revoltijo').getAttribute('aria-checked'), 'true');
  assert.equal(dockHint(root).textContent, 'Listo: Mixed');
  assert.equal(rowsOf(root).length, 0);
  assert.equal(back.sample.length, 10);
  assert.equal(new Set(back.sample.map((category) => category.key)).size, 10);
  assert.notDeepEqual(
    back.sample.map((category) => category.key),
    roundKeys,
    'Revoltijo draws a fresh sample when returning',
  );
  assert.deepEqual(chipLabels(root), back.sample.map((category) => category.label));
  assert.equal(rememberChip(root).hidden, false);
  assert.match(rememberChip(root).textContent, /Tu última ronda fue con Mixed/);
  assert.equal(storage.snapshot()[STORAGE_KEY], 'revoltijo');

  startRound(root);
  const next = controller.getState();
  assert.equal(next.screen, 'round');
  assert.equal(rowsOf(root).length, 10);
  assert.deepEqual(
    rowsOf(root).map((row) => row.getAttribute('data-field')),
    back.sample.map((category) => category.key),
    'the new round uses the fresh previewed sample',
  );
  assert.deepEqual(Object.values(next.answers), Array(10).fill(''));
});

test('Otra ronda after a Tradicional round returns to the mode screen with Tradicional remembered', () => {
  const storage = memoryStorage();
  const { root, controller } = mount({ seed: 37, storage });
  startRound(root);
  assert.equal(controller.getState().categories.length, 6);
  finishRound(root, controller);
  assert.ok(root.textContent.includes('Ronda terminada'));
  bastaBtn(root).dispatchEvent({ type: 'click' });

  const back = controller.getState();
  assert.equal(back.screen, 'mode');
  assert.equal(back.mode, 'trad');
  assert.equal(radioByMode(root, 'trad').getAttribute('aria-checked'), 'true');
  assert.deepEqual(chipLabels(root), FIXED_LABELS);
  assert.equal(dockHint(root).textContent, 'Listo: Basta clásico');
  assert.equal(shuffleBtn(root), undefined);
});

test('Tradicional round validates live, gates BASTA on all six and uses the paper sheet', () => {
  const { root, controller } = mount({ seed: 41 });
  startRound(root);
  const { letter } = controller.getState();
  assert.ok(byClass(root, 'basta-hoja')[0], 'paper-sheet round screen stays');
  const inputs = inputsOf(root);
  assert.equal(inputs.length, 6);
  for (let i = 0; i < 5; i += 1) fill(inputs[i], `${letter}cosa${i}`);
  assert.equal(dockHint(root).textContent, 'Te falta 1 categoría');
  assert.equal(bastaBtn(root).disabled, true);
  fill(inputs[5], 'otra');
  assert.equal(inputs[5].getAttribute('aria-invalid'), 'true');
  assert.equal(byClass(root, 'basta-hint')[5].hidden, false);
  fill(inputs[5], `${letter}cosa5`);
  assert.equal(dockHint(root).textContent, '¡Todo listo! Grita BASTA');
  assert.equal(bastaBtn(root).disabled, false);
  bastaBtn(root).dispatchEvent({ type: 'click' });
  assert.ok(root.textContent.includes('Ronda terminada'));
  assert.equal(rowsOf(root).length, 6);
});

test('?demo behavior stays: the first round after Jugar shows the 10 s BASTA banner', () => {
  const { root, controller } = mount({ seed: 43, demo: true });
  selectMode(root, 'revoltijo');
  startRound(root);
  const state = controller.getState();
  assert.equal(state.finished, 4);
  assert.equal(state.totalPlayers, 5);
  assert.match(root.textContent, /4 de 5 ya terminaron/);
  const banner = byClass(root, 'basta-banner')[0];
  assert.equal(banner.hidden, false);
  assert.match(banner.textContent, /¡Alguien gritó BASTA! Te quedan 10 s/);
});

test('S1/S2: offline answer inputs expect plain text and block card-like values with no echo', () => {
  const card = '0000 0000 0000 0000';
  const { root, controller } = mount({ seed: 41 });
  startRound(root);
  const { letter } = controller.getState();
  const inputs = inputsOf(root);
  for (const input of inputs) {
    assert.equal(input.getAttribute('type'), 'text');
    assert.equal(input.getAttribute('inputmode'), 'text');
    assert.equal(input.getAttribute('autocomplete'), 'off');
  }

  fill(inputs[0], 'Ale123');
  fill(inputs[1], 'Jugador99');
  fill(inputs[2], 'Migthy-0');
  assert.deepEqual(
    inputs.slice(0, 3).map((input) => input.value),
    ['Ale123', 'Jugador99', 'Migthy-0'],
  );

  let prevented = 0;
  inputs[0].dispatchEvent({
    type: 'paste',
    clipboardData: { getData: () => card },
    preventDefault() { prevented += 1; },
  });
  assert.equal(prevented, 1);
  assert.equal(inputs[0].value, 'Ale123');
  assert.match(root.textContent, new RegExp(CARD_WARNING));

  fill(inputs[0], card);
  assert.equal(inputs[0].value, 'Ale123', 'valid prior answer survives');
  assert.equal(controller.getState().answers.nombre, 'Ale123');
  assert.doesNotMatch(root.textContent, /0000/);

  inputs[0].value = '000000000000';
  inputs[0].dispatchEvent({ type: 'blur' });
  assert.equal(inputs[0].value, 'Ale123', 'blur reverts card-like autofill');

  inputs.forEach((input, index) => fill(input, `${letter}cosa${index}`));
  inputs[4].value = '0000-0000-0000-0000';
  bastaBtn(root).dispatchEvent({ type: 'click' });
  assert.equal(controller.getState().screen, 'end');
  assert.match(root.textContent, new RegExp(`${letter}cosa4`));
  assert.doesNotMatch(root.textContent, /0000/);
});

test('round player copy contains no IA/AI mention', () => {
  const { root } = mount();
  startRound(root);
  assert.doesNotMatch(root.textContent, /\b(ia|ai)\b/i);
});

test('topbar back action says «Juegos» with a back arrow on the mode and round screens', () => {
  const { root } = mount();
  const modeBack = byClass(root, 'back')[0];
  assert.ok(modeBack, 'mode topbar back missing');
  assert.equal(textOf(modeBack).trim(), 'Juegos');
  const modeAria = modeBack.getAttribute('aria-label');
  assert.ok(modeAria === null || modeAria === 'Juegos', 'accessible name matches visible text');
  assert.ok(findAll(modeBack, (n) => n.icon === 'arrowLeft').length === 1, 'hub exit uses the back arrow');
  assert.doesNotMatch(root.textContent, /\bSalir\b/);

  startRound(root);
  const roundBack = byClass(root, 'back')[0];
  assert.ok(roundBack, 'round topbar back missing');
  assert.equal(textOf(roundBack).trim(), 'Juegos');
  assert.ok(findAll(roundBack, (n) => n.icon === 'arrowLeft').length === 1);
});

// ---- static stylesheet guard (stage scrollbar) -----------------------------

/** Selector and body of the rule whose body contains `propValue`. */
function ruleWithBody(css, propValue) {
  const start = css.indexOf(propValue);
  if (start === -1) return null;
  const open = css.lastIndexOf('{', start);
  const close = css.indexOf('}', start);
  if (open === -1 || close === -1 || open > start) return null;
  const selectorStart = css.lastIndexOf('}', open);
  return {
    selector: css.slice(selectorStart + 1, open).replace(/\s+/g, ' ').trim(),
    body: css.slice(open + 1, close),
  };
}

/** Selector and body of the rule whose selector contains `marker`. */
function ruleAfterSelector(css, marker) {
  const start = css.indexOf(marker);
  if (start === -1) return null;
  const open = css.indexOf('{', start);
  const close = css.indexOf('}', open);
  if (open === -1 || close === -1) return null;
  const selectorStart = css.lastIndexOf('}', open);
  return {
    selector: css.slice(selectorStart + 1, open).replace(/\s+/g, ' ').trim(),
    body: css.slice(open + 1, close),
  };
}

test('Basta stylesheet hides only its stage scrollbar and keeps stage scrolling intact', () => {
  const css = readFileSync(new URL('../src/games/basta/basta.css', import.meta.url), 'utf8');

  // Firefox: scrollbar-width:none, scoped to Basta's stage — never a blanket rule.
  const firefox = ruleWithBody(css, 'scrollbar-width');
  assert.ok(firefox, 'Basta stylesheet declares scrollbar-width');
  assert.match(firefox.body, /scrollbar-width:\s*none/);
  assert.doesNotMatch(firefox.selector, /^\*/, 'scrollbar-width is not a blanket * rule');
  assert.match(firefox.selector, /basta/i, 'scrollbar-width is scoped to Basta only');
  assert.match(firefox.selector, /\.stage/, 'scrollbar-width targets the stage');

  // WebKit/Chromium: a scoped ::-webkit-scrollbar zeroes width and height.
  const webkit = ruleAfterSelector(css, '::-webkit-scrollbar');
  assert.ok(webkit, 'Basta stylesheet declares a webkit scrollbar rule');
  assert.match(webkit.selector, /basta/i, 'webkit scrollbar rule is scoped to Basta only');
  assert.match(webkit.selector, /\.stage/, 'webkit scrollbar rule targets the stage');
  assert.match(webkit.body, /width:\s*0/, 'webkit scrollbar has zero width');
  assert.match(webkit.body, /height:\s*0/, 'webkit scrollbar has zero height');

  // Scrolling stays: no stage rule turns off overflow to hide the bar.
  assert.doesNotMatch(
    css,
    /\.stage[^{}]*\{[^{}]*overflow(?:-[xy])?\s*:\s*(?:hidden|clip)/s,
    'no Basta stage sets overflow:hidden/clip to hide the scrollbar',
  );

  // The shared shell keeps owning .has-dock > .stage; Basta never redefines it bare.
  assert.doesNotMatch(
    css,
    /(?:^|\})\s*\.has-dock\s*>\s*\.stage\s*\{/s,
    'Basta never redefines the shared .has-dock > .stage rule',
  );
});
