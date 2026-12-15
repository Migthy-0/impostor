// ClientRouter boot guards (mock-resolver style): go() renders into the current
// #app without page-swap cleanup; Basta boots once per root on astro:page-load.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const MOCKS = {
  '/src/shared/viewport.js': '',
  '/src/shared/music.js': 'export function mountMusicButton() {}',
  '/src/shared/icons.js': 'export const icons = new Proxy({}, { get: () => () => null });',
  '/src/shared/app-version.js': 'export function mountVersionBadge() { globalThis.__boot.badges += 1; }',
  '/src/shared/state.js': 'export const stopRoomHeartbeat = () => { globalThis.__boot.heartbeats += 1; };'
    + 'export const stopHostWatch = () => { globalThis.__boot.watches += 1; };',
  '/src/shared/lifecycle.js': 'export const runPageLeave = () => { globalThis.__boot.leaves += 1; };'
    + 'export const pageInterval = () => null; export const pageTimeout = () => null;'
    + 'export const onPageLeave = () => () => {};',
  '/src/games/basta/screen.js': 'export function mountBasta(root, opts) {'
    + 'globalThis.__boot.bastaMounts.push({ root, opts });'
    + 'return { stop() { globalThis.__boot.bastaStops += 1; } }; }',
};
registerHooks({
  load(url, context, nextLoad) {
    if (url.includes('astro:transitions/client')) {
      return { format: 'module', shortCircuit: true, source: 'export const navigate = () => {};' };
    }
    const source = Object.entries(MOCKS).find(([suffix]) => url.endsWith(suffix))?.[1];
    if (source != null) return { format: 'module', shortCircuit: true, source };
    return nextLoad(url, context);
  },
});
const m = { querySelector: () => null, badges: 0, heartbeats: 0, watches: 0, leaves: 0, bastaMounts: [], bastaStops: 0 };
globalThis.__boot = m;
const pageLoads = [];
Object.defineProperty(globalThis, 'document', {
  value: {
    addEventListener(type, fn) { if (type === 'astro:page-load') pageLoads.push(fn); },
    querySelector(sel) { return m.querySelector(sel); },
  },
  configurable: true,
});
Object.defineProperty(globalThis, 'window', { value: { scrollTo() {}, location: { search: '' } }, configurable: true });
const ui = await import('../src/shared/ui.js');
const listenersBeforeBoot = pageLoads.length;
await import('../src/games/basta/boot.js');
const bootPageLoad = pageLoads.at(-1);
const root = (id) => ({ id, children: [], replaceChildren(...kids) { this.children = kids; } });

test('go() uses a replacement #app and does not run page-swap cleanup', () => {
  const first = root('first');
  const replacement = root('replacement');
  ui.registerScreen('probe', (params) => ({ screen: params.n }));
  m.querySelector = () => first;
  ui.go('probe', { n: 1 });
  m.querySelector = () => replacement;
  ui.go('probe', { n: 2 });
  assert.equal(first.children[0]?.screen, 1, 'first go() did not render into #app');
  assert.equal(replacement.children[0]?.screen, 2, 'go() did not render into the current #app');
  assert.equal(first.children.length, 1, 'go() cached an old #app node');
  assert.equal(m.leaves, 0, 'go() ran page-swap cleanup');
  assert.equal(m.heartbeats, 2, 'go() stopped ending the previous screen heartbeat');
  assert.equal(m.watches, 2, 'go() stopped ending the previous host watch');
});

test('Basta boot is once per root across repeated astro:page-load events', () => {
  assert.ok(pageLoads.length > listenersBeforeBoot, 'Basta boot did not register astro:page-load');
  const rootA = root('a');
  const rootB = root('b');
  m.querySelector = () => rootA;
  bootPageLoad();
  bootPageLoad();
  assert.equal(m.bastaMounts.length, 1, 'Basta booted twice for the same root');
  assert.equal(m.bastaMounts[0].root, rootA);
  m.querySelector = () => rootB;
  bootPageLoad();
  assert.equal(m.bastaMounts.length, 2, 'Basta did not boot on a replacement root');
  assert.equal(m.bastaMounts[1].root, rootB);
  assert.equal(m.bastaStops, 1, 'previous Basta controller was not stopped on the new root');
  m.querySelector = () => null;
  bootPageLoad();
  assert.equal(m.bastaMounts.length, 2, 'Basta booted with no #app on the page');
});
