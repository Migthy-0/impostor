import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Mounts the real shared generating-overlay.js with a tiny fake DOM. Asserts
 * the cartelera overlay used while a Subasta catalog is being built: three
 * sealed lot tickets being dealt (no gavel/ball), exact wait copy and no IA.
 */

function flatten(kids) {
  return kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
}

function makeNode(tag, attrs = {}) {
  const classes = new Set(String(attrs.class ?? '').split(/\s+/).filter(Boolean));
  const node = {
    tag,
    tagName: String(tag).toUpperCase(),
    children: [],
    _attrs: new Map(Object.entries(attrs).map(([k, v]) => [String(k), String(v)])),
    get className() {
      return [...classes].join(' ');
    },
    set className(v) {
      classes.clear();
      for (const t of String(v ?? '').split(/\s+/).filter(Boolean)) classes.add(t);
    },
    classList: {
      add(...ts) { for (const t of ts) if (t) classes.add(t); },
      remove(...ts) { for (const t of ts) classes.delete(t); },
      contains(t) { return classes.has(t); },
    },
    get textContent() {
      return this.children.map((c) => (c && typeof c === 'object' ? c.textContent : String(c))).join('');
    },
    set textContent(v) {
      this.children = [String(v ?? '')];
    },
    setAttribute(k, v) {
      this._attrs.set(String(k), String(v));
      if (k === 'class') this.className = v;
    },
    getAttribute(k) {
      return this._attrs.has(String(k)) ? this._attrs.get(String(k)) : null;
    },
    append(...kids) {
      this.children.push(...flatten(kids));
    },
  };
  for (const [k, v] of Object.entries(attrs)) {
    if (k !== 'class') node.setAttribute(k, v);
  }
  node.append(...flatten(attrs.children ?? []));
  return node;
}

function makeEl(tag, attrs = {}, ...children) {
  const node = makeNode(tag, attrs);
  node.append(...flatten(children));
  return node;
}

function findAll(node, match, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (match(node)) out.push(node);
  for (const c of node.children ?? []) findAll(c, match, out);
  return out;
}

function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node !== 'object') return String(node);
  if ((node.children ?? []).length === 0) return node.textContent ?? '';
  return node.children.map(textOf).join('');
}

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const UI_SRC = `
const g = () => globalThis.__overlayMocks;
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
`;
const CONFIG_ICONS_SRC = `
const g = () => globalThis.__overlayMocks;
export function helpIcon(cls = 'ic') {
  return g().el('svg', { class: cls, 'data-icon': 'help' });
}
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/games/subasta/config-icons.js')) return CONFIG_ICONS_SRC;
  return null;
}

const m = { el: makeEl };
globalThis.__overlayMocks = m;

Object.defineProperty(globalThis, 'document', {
  value: { createElement(tag) { return makeNode(tag); } },
  configurable: true,
});

registerHooks({
  load(url, context, nextLoad) {
    const source = pickMock(url);
    if (source != null) return { format: 'module', shortCircuit: true, source };
    return nextLoad(url, context);
  },
});

const { generatingOverlay } = await import('../src/shared/components/generating-overlay.js');

test('generating overlay shows three sealed lots being dealt and the exact wait copy', () => {
  const root = generatingOverlay();

  assert.equal(root.getAttribute('role'), 'status');
  assert.equal(root.getAttribute('aria-live'), 'polite');
  assert.ok(root.classList.contains('gen-overlay'));

  const copy = norm(textOf(root));
  assert.match(copy, /Creando el catálogo/);
  assert.match(copy, /Subasta · Catálogo/);
  assert.match(copy, /Armar el catálogo puede tardar hasta un minuto\. No cierres la pantalla\./);
  assert.doesNotMatch(copy, /\bIA\b|\bAI\b|inteligencia artificial/i);
  assert.doesNotMatch(copy, /niveles|nivel/i);
  assert.doesNotMatch(copy, /mazo|pelota|gavel/i);

  const tickets = findAll(root, (n) => n.classList?.contains('gen-ticket'));
  assert.equal(tickets.length, 3, 'three sealed lot tickets must be dealt');
  assert.ok(tickets.every((t) => findAll(t, (n) => n.classList?.contains('gen-q')).length === 1));
  assert.ok(findAll(root, (n) => n.classList?.contains('gen-blur')).length === 3);

  assert.equal(findAll(root, (n) => n.classList?.contains('gen-ball')).length, 0);
  assert.equal(findAll(root, (n) => n.classList?.contains('gen-icon')).length, 0);
  // No gavel path in the markup either.
  assert.doesNotMatch(JSON.stringify(root), /14\.5 12\.5|gen-ball|gen-icon/);

  const stage = findAll(root, (n) => n.classList?.contains('gen-stage'))[0];
  assert.equal(stage.getAttribute('aria-hidden'), 'true');
  const strong = findAll(root, (n) => n.tag === 'strong')[0];
  assert.equal(norm(textOf(strong)), 'No cierres la pantalla.');
});

test('generating overlay keeps its API: default text and custom text', () => {
  const def = generatingOverlay();
  assert.match(norm(textOf(def)), /Creando el catálogo…/);

  const custom = generatingOverlay('Preparando los lotes…');
  assert.match(norm(textOf(custom)), /Preparando los lotes…/);
  assert.equal(findAll(custom, (n) => n.classList?.contains('gen-ticket')).length, 3);
});
