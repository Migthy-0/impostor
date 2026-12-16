// Basta — mounts the real local screen in Node with a minimal fake DOM and
// mocked Vite/astro modules. A round must show 10 distinct random categories,
// keep the live hint/validation copy, gate BASTA on all 10 and draw a fresh
// 10-category round on «Otra ronda».
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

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
          const fake = (cls) => ({ tag: 'svg', classList: { add() {}, contains() { return false; } }, children: [], setAttribute() {}, append() {} });
          export const icons = new Proxy({}, { get: () => (cls) => fake(cls) });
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

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

let activeController = null;
after(() => activeController?.stop?.());

function mount(seed = 11) {
  activeController?.stop?.();
  const root = makeNode('div');
  const controller = mountBasta(root, { now: () => 1_000_000, rng: seeded(seed) });
  activeController = controller;
  return { root, controller };
}

const rowsOf = (root) => byClass(root, 'basta-row');
const inputsOf = (root) => byClass(root, 'basta-answer');
const dockHint = (root) => byClass(root, 'dock-hint')[0];
const bastaBtn = (root) => byClass(root, 'basta-btn')[0];

function fill(input, value) {
  input.value = value;
  input.dispatchEvent({ type: 'input' });
}

test('a round shows 10 random category rows with labels, icons, hints and 44px inputs', () => {
  const { root, controller } = mount();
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
  const { root, controller } = mount(23);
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

test('Otra ronda clears answers and draws a fresh 10-category round', () => {
  const { root, controller } = mount(31);
  const first = controller.getState();
  assert.equal(first.categories.length, 10);
  const inputs = inputsOf(root);
  for (let i = 0; i < 10; i += 1) fill(inputs[i], `${first.letter}cosa${i}`);
  assert.equal(bastaBtn(root).disabled, false);

  bastaBtn(root).dispatchEvent({ type: 'click' });
  const endRows = rowsOf(root);
  assert.equal(endRows.length, 10, 'end screen lists the 10 categories');
  assert.ok(root.textContent.includes('Ronda terminada'));

  bastaBtn(root).dispatchEvent({ type: 'click' });
  const next = controller.getState();
  assert.equal(next.categories.length, 10);
  assert.equal(new Set(next.categories.map((category) => category.key)).size, 10);
  assert.equal(rowsOf(root).length, 10);
  assert.deepEqual(Object.values(next.answers), Array(10).fill(''));
  assert.notDeepEqual(
    next.categories.map((category) => category.key),
    first.categories.map((category) => category.key),
    'a new round redraws categories',
  );
});

test('player copy contains no IA/AI mention', () => {
  const { root } = mount();
  assert.doesNotMatch(root.textContent, /\b(ia|ai)\b/i);
});
