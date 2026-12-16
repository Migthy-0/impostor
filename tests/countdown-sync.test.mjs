import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Mounts the real src/games/impostor/screens/countdown.js in Node, mirroring the fake-DOM /
 * module-mock harness in tests/lobby-sync.test.mjs (see there for the full
 * lobby/supabase pattern). This file only needs the countdown screen, `go`/`el`
 * from ui.js, and the real shared `state` — enough to prove the round-start
 * fallback and the late-arrival card flip.
 */

function flatten(kids) {
  return kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false);
}

function makeNode(tag, attrs = {}) {
  const cls = attrs.class ?? '';
  return {
    tag,
    className: cls,
    children: [],
    textContent: '',
    offsetWidth: 0,
    classList: {
      _set: new Set(String(cls).split(/\s+/).filter(Boolean)),
      add(...tokens) {
        for (const t of tokens) this._set.add(t);
      },
      remove(...tokens) {
        for (const t of tokens) this._set.delete(t);
      },
      contains(t) {
        return this._set.has(t);
      },
    },
    replaceChildren(...kids) {
      this.children = flatten(kids);
    },
    append(...kids) {
      this.children.push(...flatten(kids));
    },
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    remove() {},
  };
}

function el(tag, attrs = {}, ...children) {
  const node = makeNode(tag, attrs);
  node.children = flatten(children);
  return node;
}

// ---- module mocks ---------------------------------------------------------

const UI_SRC = `
const g = () => globalThis.__countdownMocks;
export const app = null;
export function registerScreen(name, render) { g().registerScreen(name, render); }
export function go(name, params) { g().go(name, params); }
export function el(tag, attrs, ...children) { return g().el(tag, attrs, ...children); }
export function topbar() { return g().el('nav'); }
export function musicButton() { return g().el('button', { class: 'music-btn' }); }
`;

// state.js imports supabase/presence at module level; the countdown screen never
// calls them, so a minimal stand-in is enough for this module to load.
const SUPABASE_SRC = `
export const supabase = {
  from() { return { select() { return { eq() { return { maybeSingle: async () => ({ data: null, error: null }) } } } } } },
};
`;

const PRESENCE_SRC = `
export const createPresenceTracker = () => ({ observe: () => 'alive' });
`;

const ICONS_SRC = `
const g = () => globalThis.__countdownMocks;
export const icons = new Proxy({}, {
  get() { return (cls = 'ic') => g().el('svg', { class: cls }); },
});
`;

function pickMock(url) {
  if (url.endsWith('/src/shared/ui.js')) return UI_SRC;
  if (url.endsWith('/src/shared/supabase.js')) return SUPABASE_SRC;
  if (url.endsWith('/src/shared/presence.js')) return PRESENCE_SRC;
  if (url.endsWith('/src/shared/icons.js')) return ICONS_SRC;
  if (url.endsWith('/src/games/impostor/partida.css')) return 'export {};';
  return null;
}

// ---- shared mock state -----------------------------------------------------

const m = {};
m.screens = {};
m.goCalls = [];
m.go = (name, params = {}) => m.goCalls.push({ name, params });
m.registerScreen = (name, render) => { m.screens[name] = render; };
m.el = el;
globalThis.__countdownMocks = m;

Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });

registerHooks({
  load(url, context, nextLoad) {
    const source = pickMock(url);
    if (source != null) return { format: 'module', shortCircuit: true, source };
    return nextLoad(url, context);
  },
});

const { state } = await import('../src/shared/state.js');
await import('../src/games/impostor/screens/countdown.js');

const renderCountdown = m.screens['countdown'];

function findByClass(node, cls) {
  if (!node || typeof node !== 'object') return null;
  if (String(node.className || '').split(/\s+/).includes(cls)) return node;
  for (const child of node.children ?? []) {
    const hit = findByClass(child, cls);
    if (hit) return hit;
  }
  return null;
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
}

beforeEach(() => {
  m.goCalls.length = 0;
  resetState();
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: 0 });
});

afterEach(() => {
  mock.timers.reset();
});

// ---- round-start fallback --------------------------------------------------

test('countdown with no startedAt param uses state.roundStartedAt (not a fresh 4s)', () => {
  // The round started 2s before the mocked "now" (0): its absolute end is at
  // +4000ms → 2000ms from now. A fresh local count would run a full 4s and
  // show 3; the synced round must show the 2s that actually remain.
  state.roundStartedAt = '1969-12-31T23:59:58.000Z';
  const shell = renderCountdown({});
  const num = findByClass(shell, 'countdown');
  assert.ok(num, 'countdown number missing');
  assert.equal(num.textContent, '2', 'countdown ignored state.roundStartedAt');

  // The card still fires at the absolute end (started_at + 4000ms), not 4s
  // after this device mounted.
  mock.timers.tick(1999); // interval ticks up to 1950ms (remaining 1), no card
  assert.equal(m.goCalls.filter((c) => c.name === 'card').length, 0, 'card fired before the absolute end');
  mock.timers.tick(150); // cross 2000ms: remaining hits 0 at the 2100ms tick
  mock.timers.tick(350); // the 350ms transition timeout
  assert.equal(m.goCalls.filter((c) => c.name === 'card').length, 1, 'card did not fire at the absolute end');
});

// ---- late arrival ----------------------------------------------------------

test('late arrival (round end already passed) flips to card without a fresh count', () => {
  // The round ended long before mount (started 60s ago, 4s window elapsed).
  const shell = renderCountdown({ startedAt: '1969-12-31T23:59:00.000Z' });
  const stack = findByClass(shell, 'count-stack');
  assert.ok(stack, 'countdown stack missing');
  assert.equal(m.goCalls.filter((c) => c.name === 'card').length, 0, 'card fired synchronously during render');
  assert.equal(stack.classList.contains('explode'), false, 'late arrival ran the countdown to its explode transition');
  mock.timers.tick(1);
  assert.equal(m.goCalls.filter((c) => c.name === 'card').length, 1, 'card did not fire promptly on late arrival');
});

// ---- genuinely local round (preserved behavior) ------------------------------

test('genuinely local round (no startedAt and no state.roundStartedAt) still counts a fresh 4s', () => {
  const shell = renderCountdown({});
  const num = findByClass(shell, 'countdown');
  assert.ok(num, 'countdown number missing');
  assert.equal(num.textContent, '3', 'local round must start at 3, not 4');

  mock.timers.tick(3999);
  assert.equal(m.goCalls.filter((c) => c.name === 'card').length, 0, 'card fired before the local 4s window ended');
  mock.timers.tick(150); // cross the 4s mark (remaining hits 0)
  mock.timers.tick(350); // the 350ms transition timeout
  assert.equal(m.goCalls.filter((c) => c.name === 'card').length, 1, 'card did not fire after the local 4s window');
});
