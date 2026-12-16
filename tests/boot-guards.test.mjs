// ClientRouter boot guards (mock-resolver style): go() renders into the current
// #app without page-swap cleanup; Basta boots once per root on astro:page-load
// and resumes the shared online room flow (join handoff, playing -> basta-game).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

const MOCKS = {
  '/src/shared/viewport.js': '',
  '/src/shared/music.js': 'export function mountMusicButton() {}',
  '/src/shared/icons.js': 'export const icons = new Proxy({}, { get: () => () => null });',
  '/src/shared/app-version.js': 'export function mountVersionBadge() { globalThis.__boot.badges += 1; }',
  '/src/shared/state.js':
    'export const state = globalThis.__boot.state;'
    + 'export function loadSession() { return globalThis.__boot.session; }'
    + 'export function stopRoomHeartbeat() { globalThis.__boot.heartbeats += 1; }'
    + 'export function stopHostWatch() { globalThis.__boot.watches += 1; }',
  '/src/shared/lifecycle.js':
    'export const runPageLeave = () => { globalThis.__boot.leaves += 1; };'
    + 'export const pageInterval = () => null; export const pageTimeout = () => null;'
    + 'export const onPageLeave = () => () => {};',
  '/src/shared/supabase.js': `
    const g = () => globalThis.__boot;
    export const supabase = {
      auth: { getUser: async () => ({ data: { user: g().user } }) },
      from() {
        return {
          select() { return this; },
          eq() { return this; },
          maybeSingle: async () => ({ data: g().room, error: null }),
        };
      },
      rpc: async (name, args) => {
        g().rpcCalls.push({ name, args });
        return { data: null, error: null };
      },
    };
  `,
  '/src/shared/screens/home.js': `
    const g = () => globalThis.__boot;
    export function consumeJoinRoomCode() { return g().joinCode ?? null; }
    export function consumeEditRequest() { return g().editReturn ?? null; }
    export function joinDestination(roomCode) {
      return g().savedName
        ? { name: 'join', params: { roomCode } }
        : { name: 'name', params: { mode: 'join', roomCode } };
    }
  `,
  '/src/shared/screens/name.js': '',
  '/src/shared/screens/join.js': '',
  '/src/shared/screens/lobby.js': '',
  '/src/games/basta/screens/config.js': '',
  '/src/games/basta/screens/game.js': '',
  '/src/games/basta/screens/play.js': '',
  '/src/games/basta/screens/result.js': '',
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('./screens/')) {
      const name = specifier.split('/').pop();
      return { url: `file:///mock/src/games/basta/screens/${name}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.includes('astro:transitions/client')) {
      return { format: 'module', shortCircuit: true, source: 'export const navigate = () => {};' };
    }
    const source = Object.entries(MOCKS).find(([suffix]) => url.endsWith(suffix))?.[1];
    if (source != null) return { format: 'module', shortCircuit: true, source };
    return nextLoad(url, context);
  },
});

const m = {
  querySelector: () => null,
  badges: 0,
  heartbeats: 0,
  watches: 0,
  leaves: 0,
  state: { game: null, playerId: null, playerName: null, roomCode: null, isHost: false },
  session: {},
  user: null,
  room: null,
  rpcCalls: [],
  joinCode: null,
  editReturn: null,
  savedName: false,
  renders: [],
};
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

const settle = async () => {
  for (let i = 0; i < 15; i += 1) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
};

for (const name of ['home', 'name', 'join', 'lobby', 'basta-game', 'basta-config', 'basta-play', 'basta-result']) {
  ui.registerScreen(name, (params) => {
    const screen = { screen: name, params };
    m.renders.push(screen);
    return screen;
  });
}

beforeEach(() => {
  for (const key of Object.keys(m.state)) delete m.state[key];
  m.state.game = null;
  m.state.playerId = null;
  m.state.playerName = null;
  m.state.roomCode = null;
  m.state.isHost = false;
  m.badges = 0;
  m.heartbeats = 0;
  m.watches = 0;
  m.leaves = 0;
  m.session = {};
  m.user = null;
  m.room = null;
  m.rpcCalls = [];
  m.joinCode = null;
  m.editReturn = null;
  m.savedName = false;
  m.renders = [];
  m.querySelector = () => null;
});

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

test('Basta boot is once per root across repeated astro:page-load events and sets state.game', async () => {
  assert.ok(pageLoads.length > listenersBeforeBoot, 'Basta boot did not register astro:page-load');
  const rootA = root('a');
  const rootB = root('b');
  m.querySelector = () => rootA;
  bootPageLoad();
  bootPageLoad();
  await settle();
  assert.equal(m.state.game, 'basta', 'Basta boot must not leave the game as null/impostor');
  assert.deepEqual(rootA.children.map((s) => s.screen), ['home']);
  assert.equal(m.renders.filter((s) => s.screen === 'home').length, 1, 'Basta booted twice for the same root');

  m.querySelector = () => rootB;
  bootPageLoad();
  await settle();
  assert.deepEqual(rootB.children.map((s) => s.screen), ['home']);
  assert.equal(m.renders.filter((s) => s.screen === 'home').length, 2, 'Basta did not boot on a replacement root');

  m.querySelector = () => null;
  bootPageLoad();
  await settle();
  assert.equal(m.renders.filter((s) => s.screen === 'home').length, 2, 'Basta booted with no #app on the page');
});

test('Basta boot hands ?sala=CODE to the shared join flow with state.game = basta', async () => {
  const pageRoot = root('join');
  m.querySelector = () => pageRoot;
  m.joinCode = 'ABCD';
  bootPageLoad();
  await settle();
  assert.equal(m.state.game, 'basta');
  assert.deepEqual(m.renders.at(-1), {
    screen: 'name',
    params: { mode: 'join', roomCode: 'ABCD' },
  });
});

test('Basta boot hands ?editar=salas to the shared name edit flow', async () => {
  const pageRoot = root('edit');
  m.querySelector = () => pageRoot;
  m.editReturn = 'salas';
  bootPageLoad();
  await settle();
  assert.deepEqual(m.renders.at(-1), {
    screen: 'name',
    params: { mode: 'edit', returnTo: 'salas' },
  });
});

test('Basta boot resumes a saved playing room straight into basta-play', async () => {
  const pageRoot = root('play');
  m.querySelector = () => pageRoot;
  m.session = { roomCode: 'B4ST', playerName: 'Mari' };
  m.user = { id: 'u1' };
  m.room = { id: 'B4ST', host_id: 'u1', state: 'playing', config: { game: 'basta' } };
  bootPageLoad();
  await settle();
  assert.equal(m.state.game, 'basta');
  assert.equal(m.state.playerId, 'u1');
  assert.equal(m.state.playerName, 'Mari');
  assert.equal(m.state.roomCode, 'B4ST');
  assert.equal(m.state.isHost, true);
  assert.deepEqual(m.renders.at(-1), { screen: 'basta-play', params: {} });
  assert.equal(m.rpcCalls.length, 0, 'playing resume does not need join_room');
});

test('Basta boot resumes a saved result room straight into basta-result', async () => {
  const pageRoot = root('result');
  m.querySelector = () => pageRoot;
  m.session = { roomCode: 'B4ST', playerName: 'Mari' };
  m.user = { id: 'u2' };
  m.room = { id: 'B4ST', host_id: 'u1', state: 'result', config: { game: 'basta' } };
  bootPageLoad();
  await settle();
  assert.equal(m.state.game, 'basta');
  assert.equal(m.state.isHost, false);
  assert.deepEqual(m.renders.at(-1), { screen: 'basta-result', params: {} });
  assert.equal(m.rpcCalls.length, 0, 'result resume does not need join_room');
});

test('Basta boot resumes a saved lobby room with a rolled letter into basta-game', async () => {
  const pageRoot = root('lobby-letter');
  m.querySelector = () => pageRoot;
  m.session = { roomCode: 'B4ST', playerName: 'Mari' };
  m.user = { id: 'u2' };
  m.room = {
    id: 'B4ST',
    host_id: 'u1',
    state: 'lobby',
    config: { game: 'basta', basta_mode: 'trad', basta_letter: 'Ñ' },
  };
  bootPageLoad();
  await settle();
  assert.equal(m.state.game, 'basta');
  assert.deepEqual(m.rpcCalls, [{ name: 'join_room', args: { p_code: 'B4ST', p_name: 'Mari' } }]);
  assert.deepEqual(m.renders.at(-1), { screen: 'basta-game', params: {} });
});

test('Basta boot resumes a saved lobby room via join_room and lands in the lobby', async () => {
  const pageRoot = root('lobby');
  m.querySelector = () => pageRoot;
  m.session = { roomCode: 'B4ST', playerName: 'Mari' };
  m.user = { id: 'u2' };
  m.room = { id: 'B4ST', host_id: 'u1', state: 'lobby', config: { game: 'basta' } };
  bootPageLoad();
  await settle();
  assert.equal(m.state.game, 'basta');
  assert.equal(m.state.isHost, false);
  assert.deepEqual(m.rpcCalls, [{ name: 'join_room', args: { p_code: 'B4ST', p_name: 'Mari' } }]);
  assert.deepEqual(m.renders.at(-1), { screen: 'lobby', params: {} });
});

test('Basta page is the online room shell and boot no longer mounts the old local screen', () => {
  const page = readFileSync(new URL('../src/pages/basta.astro', import.meta.url), 'utf8');
  const boot = readFileSync(new URL('../src/games/basta/boot.js', import.meta.url), 'utf8');
  assert.match(page, /game="basta"/);
  assert.match(page, /shared\/styles\/rooms\.css/);
  assert.match(page, /games\/basta\/basta\.css/);
  assert.match(page, /games\/basta\/boot\.js/);
  assert.doesNotMatch(page, /screen\.js/);

  assert.match(boot, /screens\/home\.js/);
  assert.match(boot, /screens\/name\.js/);
  assert.match(boot, /screens\/join\.js/);
  assert.match(boot, /screens\/lobby\.js/);
  assert.match(boot, /screens\/config\.js/);
  assert.match(boot, /screens\/game\.js/);
  assert.match(boot, /screens\/play\.js/);
  assert.match(boot, /screens\/result\.js/);
  assert.match(boot, /consumeJoinRoomCode/);
  assert.match(boot, /state\.game = GAME/);
  assert.doesNotMatch(boot, /mountBasta/);
  assert.doesNotMatch(boot, /\.\/screen\.js/);
});
