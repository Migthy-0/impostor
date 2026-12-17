// The e2e fake backend implements the same Basta closing/review contract as
// migration 0033 (S1, S2, S5, S6): basta lock/unfinish, shared 15s deadline,
// host score corrections with corrected flag, confirmation and round reset.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createFakeSupabaseBackend,
  rpcBastaRoll,
  rpcBastaStart,
  rpcBastaAnswer,
  rpcBastaUnfinish,
  rpcBastaProgress,
  rpcBastaScores,
  rpcBastaSetScore,
  rpcBastaConfirmScores,
  rpcBastaNextRound,
  installSafeNetwork,
} from '../e2e/support/fake-supabase.mjs';

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const TRAD_CATS = ['nombre', 'apellido', 'lugar', 'fruto', 'animal', 'cosa'];

function fakeCall(backend, { token, body = { p_code: 'B4ST' }, fn = rpcBastaProgress } = {}) {
  const result = { status: null, body: null };
  const route = {
    fulfill({ status, body: raw }) {
      result.status = status;
      result.body = raw ? JSON.parse(raw) : null;
    },
  };
  const request = {
    postData: () => JSON.stringify(body),
    headers: () => (token ? { authorization: `Bearer ${token}` } : {}),
  };
  fn(route, request, backend);
  return result;
}

function seedRoom(backend, hostId, overrides = {}) {
  const room = {
    id: 'B4ST',
    host_id: hostId,
    state: 'playing',
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'M',
      basta_categories: TRAD_CATS,
    },
    is_public: true,
    last_seen: new Date().toISOString(),
    created_at: new Date().toISOString(),
    started_at: new Date().toISOString(),
    ...overrides,
  };
  backend.rooms.set(room.id, room);
  return room;
}

function addPlayer(backend, code, user, name) {
  backend.players.push({
    room_code: code,
    id: user.id,
    name,
    avatar: null,
    joined_at: new Date().toISOString(),
  });
}

function answersOf(backend, code, playerId) {
  return backend.bastaAnswers.find((a) => a.room_code === code && a.player_id === playerId);
}

function setupRoom(backend, count, config = {}) {
  const host = backend.createUser();
  const users = [host];
  for (let i = 1; i < count; i += 1) users.push(backend.createUser());
  const tokens = users.map((u) => backend.issueToken(u));
  const room = seedRoom(backend, host.id, {
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'M',
      basta_categories: TRAD_CATS,
      ...config,
    },
  });
  users.forEach((u, i) => addPlayer(backend, 'B4ST', u, `P${i + 1}`));
  return { host, users, tokens, room };
}

function finish(backend, token, answers = {}) {
  return fakeCall(backend, {
    token,
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: answers, p_finished: true },
  });
}

test('fake basta_answer locks editing after basta, rejects autosave, and basta_unfinish unlocks keeping answers', () => {
  const backend = createFakeSupabaseBackend();
  const { users, tokens } = setupRoom(backend, 3);

  const marked = finish(backend, tokens[0], { nombre: 'Marta', animal: 'Mapache' });
  assert.equal(marked.status, 200);
  const row = answersOf(backend, 'B4ST', users[0].id);
  assert.match(row.finished_at, ISO);
  const finishedAt = row.finished_at;
  const beforeLocked = JSON.parse(JSON.stringify(row));

  const autosave = fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Marta2' }, p_finished: false },
  });
  assert.equal(autosave.status, 400);
  assert.match(autosave.body.message, /basta|bloquead/i);
  assert.deepEqual(answersOf(backend, 'B4ST', users[0].id), beforeLocked, 'rejected autosave changes nothing');

  const changedTrue = fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Marta2' }, p_finished: true },
  });
  assert.equal(changedTrue.status, 400, 'marked sheet cannot be rewritten even with finished=true');
  assert.deepEqual(answersOf(backend, 'B4ST', users[0].id), beforeLocked);

  const unlocked = fakeCall(backend, { token: tokens[0], fn: rpcBastaUnfinish });
  assert.equal(unlocked.status, 200);
  assert.equal(unlocked.body, null);
  const afterUnlock = answersOf(backend, 'B4ST', users[0].id);
  assert.equal(afterUnlock.finished_at, null);
  assert.deepEqual(afterUnlock.answers, { nombre: 'Marta', animal: 'Mapache' }, 'unfinish keeps answers');
  assert.ok(afterUnlock.updated_at >= finishedAt);

  const edit = fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Marta2' }, p_finished: false },
  });
  assert.equal(edit.status, 200);
  assert.deepEqual(answersOf(backend, 'B4ST', users[0].id).answers, { nombre: 'Marta2' });
  assert.equal(backend.rooms.get('B4ST').state, 'playing');
});

test('fake basta_unfinish enforces gate membership state deadline and caller ownership', () => {
  const backend = createFakeSupabaseBackend();
  const { host, users, tokens, room } = setupRoom(backend, 2);
  const outsider = backend.createUser();
  const outsiderToken = backend.issueToken(outsider);
  finish(backend, tokens[0], { nombre: 'Marta' });
  finish(backend, tokens[1], { nombre: 'Mateo' });

  // Force the room back to playing to test guards on a marked sheet.
  room.state = 'playing';
  room.config.basta_deadline = new Date(Date.now() + 60_000).toISOString();
  const guestRowBefore = JSON.parse(JSON.stringify(answersOf(backend, 'B4ST', users[1].id)));

  const outsiderCall = fakeCall(backend, { token: outsiderToken, fn: rpcBastaUnfinish });
  assert.equal(outsiderCall.status, 400);
  assert.match(outsiderCall.body.message, /sala/i);
  assert.deepEqual(answersOf(backend, 'B4ST', users[1].id), guestRowBefore);

  const anon = fakeCall(backend, { fn: rpcBastaUnfinish });
  assert.equal(anon.status, 400);
  assert.deepEqual(answersOf(backend, 'B4ST', users[1].id), guestRowBefore);

  const missing = fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaUnfinish,
    body: { p_code: 'GONE' },
  });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.message, 'No existe la sala');

  const expired = new Date(Date.now() - 1000).toISOString();
  room.config.basta_deadline = expired;
  const late = fakeCall(backend, { token: tokens[0], fn: rpcBastaUnfinish });
  assert.equal(late.status, 400);
  assert.match(late.body.message, /tiempo/i);
  assert.equal(answersOf(backend, 'B4ST', users[0].id).finished_at != null, true);

  room.config.basta_deadline = new Date(Date.now() + 60_000).toISOString();
  room.state = 'lobby';
  const lobby = fakeCall(backend, { token: tokens[0], fn: rpcBastaUnfinish });
  assert.equal(lobby.status, 400);
  assert.equal(host.id, room.host_id);
});

test('fake deadline starts once at ceil(N/2) finished players and all finished closes immediately', () => {
  for (const [count, threshold] of [[3, 2], [4, 2], [5, 3]]) {
    const backend = createFakeSupabaseBackend();
    const { tokens, room } = setupRoom(backend, count);
    for (let i = 0; i < threshold - 1; i += 1) {
      const result = finish(backend, tokens[i], { nombre: 'M' });
      assert.equal(result.status, 200);
      assert.equal('basta_deadline' in room.config, false, `N=${count} waits before threshold`);
    }
    const started = Date.now();
    const atThreshold = finish(backend, tokens[threshold - 1], { nombre: 'M' });
    assert.equal(atThreshold.status, 200);
    const deadline = room.config.basta_deadline;
    assert.match(deadline, ISO, `N=${count} sets an ISO deadline`);
    const ms = Date.parse(deadline) - started;
    assert.ok(ms >= 14_000 && ms <= 17_000, `N=${count} deadline is about 15s ahead (got ${ms}ms)`);
    assert.equal(room.state, 'playing', 'threshold alone does not close');

    if (threshold < count) {
      const frozen = deadline;
      finish(backend, tokens[threshold], { nombre: 'M' });
      assert.equal(room.config.basta_deadline, frozen, 'later finishes do not extend the deadline');
    }
    for (let i = threshold + (threshold < count ? 1 : 0); i < count; i += 1) {
      finish(backend, tokens[i], { nombre: 'M' });
    }
    assert.equal(room.state, 'result', `N=${count} closes immediately when everyone finishes`);
  }
});

test('fake basta_progress expires an overdue round under lock, keeps row shape and rejects late writes', () => {
  const backend = createFakeSupabaseBackend();
  const { users, tokens, room } = setupRoom(backend, 3);
  finish(backend, tokens[0], { nombre: 'Marta' });
  finish(backend, tokens[1], { nombre: 'Mateo' });
  assert.equal(room.state, 'playing');
  assert.match(room.config.basta_deadline, ISO);

  room.config.basta_deadline = new Date(Date.now() - 1000).toISOString();
  const before = JSON.parse(JSON.stringify(answersOf(backend, 'B4ST', users[2].id) ?? null));

  const lateWrite = fakeCall(backend, {
    token: tokens[2],
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Mati' }, p_finished: false },
  });
  assert.equal(lateWrite.status, 400);
  assert.match(lateWrite.body.message, /tiempo/i);
  assert.deepEqual(answersOf(backend, 'B4ST', users[2].id) ?? null, before, 'late write mutates nothing');

  const progress = fakeCall(backend, { token: tokens[2], fn: rpcBastaProgress });
  assert.equal(progress.status, 200);
  assert.equal(room.state, 'result', 'progress enforces the expired deadline');
  assert.deepEqual(progress.body.map((r) => Object.keys(r).sort()), [
    ['finished', 'player_id', 'server_now'],
    ['finished', 'player_id', 'server_now'],
    ['finished', 'player_id', 'server_now'],
  ]);
  assert.deepEqual(progress.body.map((r) => r.finished), [true, true, false]);
  assert.match(progress.body[0].server_now, ISO);
  assert.ok(progress.body.every((r) => r.server_now === progress.body[0].server_now));

  const again = fakeCall(backend, { token: tokens[2], fn: rpcBastaProgress });
  assert.equal(again.status, 200);
  assert.equal(room.state, 'result', 'expiry is idempotent');
  assert.match(again.body[0].server_now, ISO);
  assert.deepEqual(
    again.body.map(({ player_id, finished }) => ({ player_id, finished })),
    progress.body.map(({ player_id, finished }) => ({ player_id, finished })),
  );
});

test('fake basta_set_score lets the host adjust non-empty answers and basta_scores reports corrected', () => {
  const backend = createFakeSupabaseBackend();
  const { users, tokens, room } = setupRoom(backend, 2, { basta_letter: 'M' });
  finish(backend, tokens[0], {
    nombre: 'Marta',
    apellido: 'Mendez',
    lugar: 'Madrid',
    fruto: 'Manzana',
    animal: '',
    cosa: 'Mesa',
  });
  finish(backend, tokens[1], {
    nombre: 'Mateo',
    apellido: 'Perez',
    lugar: 'Paris',
    fruto: 'Manzana',
    animal: 'Perro',
    cosa: '',
  });
  assert.equal(room.state, 'result');

  const baseline = fakeCall(backend, { token: tokens[0], fn: rpcBastaScores });
  assert.equal(baseline.status, 200);
  const keys = Object.keys(baseline.body[0]).sort();
  assert.deepEqual(keys, ['answer', 'category', 'corrected', 'name', 'player_id', 'points']);
  assert.ok(baseline.body.every((r) => r.corrected === false), 'no corrections initially');
  const cell = (list, name, category) => list.find((r) => r.name === name && r.category === category);
  assert.equal(cell(baseline.body, 'P1', 'animal').points, 0, 'empty answer is zero');
  assert.equal(cell(baseline.body, 'P2', 'animal').points, 0, 'wrong letter is zero');

  const setHost = fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaSetScore,
    body: { p_code: 'B4ST', p_player: users[0].id, p_category: 'nombre', p_points: 50 },
  });
  assert.equal(setHost.status, 200);
  const setGuest = fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaSetScore,
    body: { p_code: 'B4ST', p_player: users[1].id, p_category: 'animal', p_points: 25 },
  });
  assert.equal(setGuest.status, 200);

  const adjusted = fakeCall(backend, { token: tokens[1], fn: rpcBastaScores });
  assert.equal(adjusted.status, 200);
  assert.equal(cell(adjusted.body, 'P1', 'nombre').points, 50);
  assert.equal(cell(adjusted.body, 'P1', 'nombre').corrected, true);
  assert.equal(cell(adjusted.body, 'P2', 'nombre').points, 50, 'untouched automatic score stays 50');
  assert.equal(cell(adjusted.body, 'P2', 'nombre').corrected, false);
  assert.equal(cell(adjusted.body, 'P1', 'fruto').points, 25, 'shared auto stays 25');
  assert.equal(cell(adjusted.body, 'P1', 'fruto').corrected, false);
  assert.equal(cell(adjusted.body, 'P2', 'animal').points, 25, 'invalid word raised to 25');
  assert.equal(cell(adjusted.body, 'P2', 'animal').corrected, true);

  // Lowering to 0 and changing again are allowed; live totals reflect the value.
  const lowered = fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaSetScore,
    body: { p_code: 'B4ST', p_player: users[1].id, p_category: 'animal', p_points: 0 },
  });
  assert.equal(lowered.status, 200);
  const next = fakeCall(backend, { token: tokens[0], fn: rpcBastaScores });
  assert.equal(cell(next.body, 'P2', 'animal').points, 0);
  assert.equal(cell(next.body, 'P2', 'animal').corrected, true);

  const emptyRejected = fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaSetScore,
    body: { p_code: 'B4ST', p_player: users[0].id, p_category: 'animal', p_points: 50 },
  });
  assert.equal(emptyRejected.status, 400);
  assert.match(emptyRejected.body.message, /vac[ií]a/i);
  const afterEmpty = fakeCall(backend, { token: tokens[0], fn: rpcBastaScores });
  assert.equal(cell(afterEmpty.body, 'P1', 'animal').points, 0, 'empty answer stays locked at zero');
  assert.equal(cell(afterEmpty.body, 'P1', 'animal').corrected, false);
});

test('fake basta_set_score enforces host result players categories points and confirmed lock', () => {
  const backend = createFakeSupabaseBackend();
  const { host, users, tokens, room } = setupRoom(backend, 2);
  const guest = users[1];
  const guestToken = tokens[1];
  finish(backend, tokens[0], { nombre: 'Marta' });
  finish(backend, tokens[1], { nombre: 'Mateo' });
  room.config.basta_confirmed = false;
  const original = JSON.parse(JSON.stringify(backend.bastaAnswers));

  const nonHost = fakeCall(backend, {
    token: guestToken,
    fn: rpcBastaSetScore,
    body: { p_code: 'B4ST', p_player: guest.id, p_category: 'nombre', p_points: 50 },
  });
  assert.equal(nonHost.status, 400);
  assert.match(nonHost.body.message, /host/i);

  const anon = fakeCall(backend, {
    fn: rpcBastaSetScore,
    body: { p_code: 'B4ST', p_player: guest.id, p_category: 'nombre', p_points: 50 },
  });
  assert.equal(anon.status, 400);

  const missing = fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaSetScore,
    body: { p_code: 'NOPE', p_player: guest.id, p_category: 'nombre', p_points: 50 },
  });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.message, 'No existe la sala');

  const invalid = [
    { p_category: 'nombre', p_points: 30 },
    { p_category: 'nombre', p_points: -1 },
    { p_category: 'nombre', p_points: '50' },
    { p_category: 'inventada', p_points: 50 },
    { p_player: 'not-a-player', p_category: 'nombre', p_points: 50 },
  ];
  for (const body of invalid) {
    const result = fakeCall(backend, {
      token: tokens[0],
      fn: rpcBastaSetScore,
      body: { p_code: 'B4ST', p_player: guest.id, ...body },
    });
    assert.equal(result.status, 400, `rejects ${JSON.stringify(body)}`);
  }
  const noOverrides = fakeCall(backend, { token: tokens[0], fn: rpcBastaScores });
  assert.ok(noOverrides.body.every((r) => !r.corrected), 'rejected adjustments create no override');
  assert.deepEqual(backend.bastaAnswers, original);

  for (const state of ['lobby', 'playing']) {
    room.state = state;
    const snapshot = JSON.parse(JSON.stringify(room));
    const result = fakeCall(backend, {
      token: tokens[0],
      fn: rpcBastaSetScore,
      body: { p_code: 'B4ST', p_player: guest.id, p_category: 'nombre', p_points: 50 },
    });
    assert.equal(result.status, 400);
    assert.match(result.body.message, /termina/i);
    assert.deepEqual(room, snapshot);
  }
  room.state = 'result';

  const ok = fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaSetScore,
    body: { p_code: 'B4ST', p_player: guest.id, p_category: 'nombre', p_points: 50 },
  });
  assert.equal(ok.status, 200);

  const confirmGuest = fakeCall(backend, { token: guestToken, fn: rpcBastaConfirmScores });
  assert.equal(confirmGuest.status, 400);
  assert.match(confirmGuest.body.message, /host/i);
  assert.equal(room.config.basta_confirmed, false, 'guest cannot confirm');

  const confirm = fakeCall(backend, { token: tokens[0], fn: rpcBastaConfirmScores });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.body, null);
  assert.equal(room.config.basta_confirmed, true);
  assert.equal(room.config.basta_mode, 'trad');
  assert.deepEqual(room.config.basta_categories, TRAD_CATS);

  const afterConfirm = fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaSetScore,
    body: { p_code: 'B4ST', p_player: users[0].id, p_category: 'nombre', p_points: 25 },
  });
  assert.equal(afterConfirm.status, 400);
  assert.match(afterConfirm.body.message, /confirmad/i);
  const scores = fakeCall(backend, { token: tokens[0], fn: rpcBastaScores });
  assert.equal(scores.body.find((r) => r.name === 'P2' && r.category === 'nombre').points, 50);
  assert.equal(host.id, room.host_id);
});

test('fake basta_next_round requires confirmation and clears deadline/confirmed/answers/overrides', () => {
  const backend = createFakeSupabaseBackend();
  const { host, users, tokens, room } = setupRoom(backend, 2, {
    basta_rolled_at: new Date().toISOString(),
  });
  finish(backend, tokens[0], { nombre: 'Marta' });
  finish(backend, tokens[1], { nombre: 'Mateo' });
  room.config.basta_deadline = new Date(Date.now() + 15_000).toISOString();
  const set = fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaSetScore,
    body: { p_code: 'B4ST', p_player: users[0].id, p_category: 'nombre', p_points: 50 },
  });
  assert.equal(set.status, 200);
  backend.bastaAnswers.push({
    room_code: 'OTRA',
    player_id: host.id,
    answers: { nombre: 'Marta' },
    finished_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  const before = JSON.parse(JSON.stringify(room));
  const beforeAnswers = JSON.parse(JSON.stringify(backend.bastaAnswers));
  const unconfirmed = fakeCall(backend, { token: tokens[0], fn: rpcBastaNextRound });
  assert.equal(unconfirmed.status, 400);
  assert.match(unconfirmed.body.message, /confirm/i);
  assert.deepEqual(room, before, 'unconfirmed reset leaves room untouched');
  assert.deepEqual(backend.bastaAnswers, beforeAnswers, 'unconfirmed reset leaves answers untouched');
  const stillCorrected = fakeCall(backend, { token: tokens[0], fn: rpcBastaScores });
  assert.equal(
    stillCorrected.body.find((r) => r.name === 'P1' && r.category === 'nombre').corrected,
    true,
  );

  assert.equal(fakeCall(backend, { token: tokens[0], fn: rpcBastaConfirmScores }).status, 200);
  const nonHost = fakeCall(backend, { token: tokens[1], fn: rpcBastaNextRound });
  assert.equal(nonHost.status, 400);
  assert.match(nonHost.body.message, /host/i);

  const reset = fakeCall(backend, { token: tokens[0], fn: rpcBastaNextRound });
  assert.equal(reset.status, 200);
  assert.equal(room.state, 'lobby');
  assert.equal(room.started_at, null);
  assert.equal('basta_letter' in room.config, false);
  assert.equal('basta_rolled_at' in room.config, false);
  assert.equal('basta_deadline' in room.config, false);
  assert.equal('basta_confirmed' in room.config, false);
  assert.equal(room.config.game, 'basta');
  assert.equal(room.config.basta_mode, 'trad');
  assert.deepEqual(room.config.basta_categories, TRAD_CATS);
  assert.equal(backend.bastaAnswers.some((a) => a.room_code === 'B4ST'), false);
  assert.equal(backend.bastaAnswers.some((a) => a.room_code === 'OTRA'), true);
  assert.equal(
    (backend.bastaScoreOverrides ?? []).some((o) => o.room_code === 'B4ST'),
    false,
    'room score overrides are deleted on reset',
  );

  const roll = fakeCall(backend, { token: tokens[0], fn: rpcBastaRoll });
  assert.equal(roll.status, 200);
  const start = fakeCall(backend, { token: tokens[0], fn: rpcBastaStart });
  assert.equal(start.status, 200);
  assert.equal(room.state, 'playing');
  const fresh = finish(backend, tokens[0], { nombre: 'Marta' });
  assert.equal(fresh.status, 200);
  assert.equal(room.state, 'playing');
  assert.equal(users.length, 2);
});


test('fake network rejects anonymous REST reads of private basta_score_overrides with baseline unknown table', async () => {
  const backend = createFakeSupabaseBackend();
  const { host, users } = setupRoom(backend, 2);
  backend.bastaScoreOverrides.push({
    room_code: 'B4ST',
    player_id: users[0].id,
    category: 'animal',
    points: 50,
    updated_at: new Date().toISOString(),
  });

  const routes = [];
  const context = {
    async route(pattern, handler) { routes.push({ pattern, handler }); },
    async routeWebSocket() {},
  };
  await installSafeNetwork(context, {
    backend,
    allowOrigin: 'http://localhost:4321',
  });

  const url = 'https://fake.supabase.co/rest/v1/basta_score_overrides';
  const matched = routes.find(({ pattern }) => pattern instanceof RegExp && pattern.test(url));
  assert.ok(matched, 'installSafeNetwork registers the REST fake');
  const result = { status: null, body: null };
  const route = {
    fulfill({ status, body: raw }) {
      result.status = status;
      result.body = raw ? JSON.parse(raw) : null;
    },
  };
  const request = {
    url: () => url,
    method: () => 'GET',
    headers: () => ({}),
    postData: () => null,
  };
  await matched.handler(route, request);

  assert.equal(result.status, 404, 'private override table is not served by generic REST');
  assert.deepEqual(result.body, { message: 'unknown table basta_score_overrides' });
  const leaked = JSON.stringify(result.body);
  assert.equal(leaked.includes('animal'), false, 'no override category leaks');
  assert.equal(leaked.includes(String(users[0].id)), false, 'no override player leaks');
  assert.equal(leaked.includes('50'), false, 'no override points leak');
  assert.equal(host.id, backend.rooms.get('B4ST').host_id, 'host fixture stays intact');
});
