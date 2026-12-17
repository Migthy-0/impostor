// The e2e fake Supabase backend implements the same Basta round contract as
// migration 0031: category validation on start, sanitized private answers,
// progress without answers and the 50/25 points table.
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
  rpcBastaNextRound,
} from '../e2e/support/fake-supabase.mjs';

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const TRAD_CATS = ['nombre', 'apellido', 'lugar', 'fruto', 'animal', 'cosa'];
const MIXED_CATS = [
  'nombre', 'apellido', 'lugar', 'fruto', 'animal', 'cosa',
  'color', 'ciudad-pais', 'fruta-verdura', 'objeto-casa',
];

function fakeCall(backend, { token, body = { p_code: 'B4ST' }, fn = rpcBastaRoll } = {}) {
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
    state: 'lobby',
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'M',
      basta_categories: TRAD_CATS,
    },
    is_public: true,
    last_seen: new Date().toISOString(),
    created_at: new Date().toISOString(),
    started_at: null,
    ...overrides,
  };
  backend.rooms.set(room.id, room);
  return room;
}

function addPlayer(backend, roomCode, user, name) {
  backend.players.push({
    room_code: roomCode,
    id: user.id,
    name,
    avatar: null,
    joined_at: new Date().toISOString(),
  });
}

function playingRoom(backend, host, config = {}) {
  const room = seedRoom(backend, host.id, {
    state: 'playing',
    started_at: new Date().toISOString(),
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'M',
      basta_categories: TRAD_CATS,
      ...config,
    },
  });
  return room;
}

function answersOf(backend, roomCode, playerId) {
  return backend.bastaAnswers.find((a) => a.room_code === roomCode && a.player_id === playerId);
}

test('fake basta_start validates mode, categories and letter, then flips lobby to playing', () => {
  const backend = createFakeSupabaseBackend();
  const host = backend.createUser();
  const token = backend.issueToken(host);

  // Missing basta_mode defaults to trad (6 categories).
  seedRoom(backend, host.id, {
    config: { game: 'basta', basta_letter: 'A', basta_categories: TRAD_CATS },
  });
  const trad = fakeCall(backend, { token, fn: rpcBastaStart });
  assert.equal(trad.status, 200);
  let room = backend.rooms.get('B4ST');
  assert.equal(room.state, 'playing');
  assert.match(room.started_at, ISO);
  assert.deepEqual(room.config.basta_categories, TRAD_CATS);

  backend.rooms.clear();
  seedRoom(backend, host.id, {
    config: {
      game: 'basta',
      basta_mode: 'revoltijo',
      basta_letter: 'Ñ',
      basta_categories: MIXED_CATS,
    },
  });
  const mixed = fakeCall(backend, { token, fn: rpcBastaStart });
  assert.equal(mixed.status, 200);
  room = backend.rooms.get('B4ST');
  assert.equal(room.state, 'playing');
  assert.deepEqual(room.config.basta_categories, MIXED_CATS);

  backend.rooms.clear();
  seedRoom(backend, host.id, {
    config: { game: 'basta', basta_mode: 'revoltijo', basta_letter: 'A', basta_categories: TRAD_CATS },
  });
  const beforeWrongCount = JSON.parse(JSON.stringify(backend.rooms.get('B4ST')));
  const wrongMixed = fakeCall(backend, { token, fn: rpcBastaStart });
  assert.equal(wrongMixed.status, 400);
  assert.equal(wrongMixed.body.message, 'Las categorías de la partida no son válidas');
  assert.deepEqual(backend.rooms.get('B4ST'), beforeWrongCount, 'wrong category count leaves room in lobby');

  backend.rooms.clear();
  seedRoom(backend, host.id, {
    config: { game: 'basta', basta_mode: 'trad', basta_letter: 'A', basta_categories: MIXED_CATS },
  });
  const beforeTooMany = JSON.parse(JSON.stringify(backend.rooms.get('B4ST')));
  const wrongTrad = fakeCall(backend, { token, fn: rpcBastaStart });
  assert.equal(wrongTrad.status, 400);
  assert.deepEqual(backend.rooms.get('B4ST'), beforeTooMany, '10 categories are invalid for trad');

  const invalidConfigs = [
    { basta_mode: 'trad', basta_letter: 'A' },
    { basta_mode: 'trad', basta_letter: 'A', basta_categories: 'nombre,apellido,lugar,fruto,animal,cosa' },
    { basta_mode: 'trad', basta_letter: 'A', basta_categories: TRAD_CATS.slice(0, 5) },
    { basta_mode: 'trad', basta_letter: 'A', basta_categories: [...TRAD_CATS.slice(0, 5), 'nombre'] },
    { basta_mode: 'trad', basta_letter: 'A', basta_categories: [...TRAD_CATS.slice(0, 5), '  '] },
    { basta_mode: 'trad', basta_letter: 'A', basta_categories: [...TRAD_CATS.slice(0, 5), 7] },
    { basta_mode: 'revoltijo', basta_letter: 'A', basta_categories: MIXED_CATS.slice(0, 9) },
    { basta_mode: 'otro', basta_letter: 'A', basta_categories: TRAD_CATS },
  ];
  for (const config of invalidConfigs) {
    backend.rooms.clear();
    seedRoom(backend, host.id, { config: { game: 'basta', ...config } });
    const before = JSON.parse(JSON.stringify(backend.rooms.get('B4ST')));
    const result = fakeCall(backend, { token, fn: rpcBastaStart });
    assert.equal(result.status, 400, `must reject ${JSON.stringify(config)}`);
    assert.deepEqual(backend.rooms.get('B4ST'), before, 'rejection leaves room untouched');
  }

  backend.rooms.clear();
  seedRoom(backend, host.id, {
    config: { game: 'basta', basta_mode: 'trad', basta_letter: 'a', basta_categories: TRAD_CATS },
  });
  const beforeLetter = JSON.parse(JSON.stringify(backend.rooms.get('B4ST')));
  const lowerLetter = fakeCall(backend, { token, fn: rpcBastaStart });
  assert.equal(lowerLetter.status, 400);
  assert.deepEqual(backend.rooms.get('B4ST'), beforeLetter, 'lowercase letter is rejected');
});

test('fake basta_answer guards gate room state and room membership without touching data', () => {
  const backend = createFakeSupabaseBackend();
  const host = backend.createUser();
  const guest = backend.createUser();
  const hostToken = backend.issueToken(host);
  const guestToken = backend.issueToken(guest);

  const missing = fakeCall(backend, {
    token: hostToken,
    fn: rpcBastaAnswer,
    body: { p_code: 'GONE', p_answers: { nombre: 'Maria' } },
  });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.message, 'No existe la sala');
  assert.equal(backend.bastaAnswers.length, 0);

  const room = seedRoom(backend, host.id, {
    config: { game: 'basta', basta_mode: 'trad', basta_letter: 'M', basta_categories: TRAD_CATS },
  });
  addPlayer(backend, 'B4ST', host, 'Host');
  const beforeLobby = JSON.parse(JSON.stringify(room));

  const inLobby = fakeCall(backend, {
    token: hostToken,
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Marta' } },
  });
  assert.equal(inLobby.status, 400);
  assert.match(inLobby.body.message, /partida/i);
  assert.deepEqual(backend.rooms.get('B4ST'), beforeLobby, 'lobby room is untouched');
  assert.equal(backend.bastaAnswers.length, 0, 'lobby answer writes nothing');

  room.state = 'playing';
  room.started_at = new Date().toISOString();
  const beforeNonPlayer = JSON.parse(JSON.stringify(room));
  const nonPlayer = fakeCall(backend, {
    token: guestToken,
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Marta' }, p_finished: true },
  });
  assert.equal(nonPlayer.status, 400);
  assert.match(nonPlayer.body.message, /sala/i);
  assert.deepEqual(backend.rooms.get('B4ST'), beforeNonPlayer);
  assert.equal(backend.bastaAnswers.length, 0, 'non-player answer writes nothing');

  const anon = fakeCall(backend, {
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Marta' } },
  });
  assert.equal(anon.status, 400);
  assert.equal(backend.bastaAnswers.length, 0);

  room.state = 'result';
  const beforeResult = JSON.parse(JSON.stringify(room));
  const afterResult = fakeCall(backend, {
    token: hostToken,
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Marta' } },
  });
  assert.equal(afterResult.status, 400);
  assert.match(afterResult.body.message, /partida/i);
  assert.deepEqual(backend.rooms.get('B4ST'), beforeResult);
  assert.equal(backend.bastaAnswers.length, 0, 'result room rejects later answers');
});

test('fake basta_answer sanitizes, marks finished sticky and closes when all finish', async () => {
  const backend = createFakeSupabaseBackend();
  const host = backend.createUser();
  const second = backend.createUser();
  const third = backend.createUser();
  const hostToken = backend.issueToken(host);
  const secondToken = backend.issueToken(second);
  const thirdToken = backend.issueToken(third);
  playingRoom(backend, host);
  addPlayer(backend, 'B4ST', host, 'Ana');
  addPlayer(backend, 'B4ST', second, 'Beto');
  addPlayer(backend, 'B4ST', third, 'Caro');

  const long = `M${'a'.repeat(80)}`;
  const first = fakeCall(backend, {
    token: hostToken,
    fn: rpcBastaAnswer,
    body: {
      p_code: 'B4ST',
      p_answers: {
        nombre: '  Marta  ',
        fruto: 123,
        animal: long,
        apellido: null,
        inventada: 'Malo',
      },
      p_finished: false,
    },
  });
  assert.equal(first.status, 200);
  const row = answersOf(backend, 'B4ST', host.id);
  assert.deepEqual(row.answers, {
    nombre: 'Marta',
    fruto: '',
    animal: long.slice(0, 60),
    apellido: '',
  });
  assert.equal(row.finished_at, null);
  assert.match(row.updated_at, ISO);
  assert.equal(backend.rooms.get('B4ST').state, 'playing', 'first answer alone does not close');

  const progressBefore = fakeCall(backend, { token: secondToken, fn: rpcBastaProgress });
  assert.equal(progressBefore.status, 200);
  assert.match(progressBefore.body[0].server_now, ISO, 'progress includes the server clock sample');
  assert.ok(
    progressBefore.body.every((row) => row.server_now === progressBefore.body[0].server_now),
    'one server_now sample shared by every row',
  );
  assert.deepEqual(
    progressBefore.body.map(({ player_id, finished }) => ({ player_id, finished })),
    [
      { player_id: host.id, finished: false },
      { player_id: second.id, finished: false },
      { player_id: third.id, finished: false },
    ],
  );

  const finish = fakeCall(backend, {
    token: hostToken,
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Marta' }, p_finished: true },
  });
  assert.equal(finish.status, 200);
  const finishedAt = answersOf(backend, 'B4ST', host.id).finished_at;
  assert.match(finishedAt, ISO);
  assert.equal(backend.rooms.get('B4ST').state, 'playing', 'not every player finished yet');

  // Editing is locked after basta: a false autosave is rejected untouched.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const edit = fakeCall(backend, {
    token: hostToken,
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Marta2' }, p_finished: false },
  });
  assert.equal(edit.status, 400);
  assert.match(edit.body.message, /basta|bloquead/i);
  const locked = answersOf(backend, 'B4ST', host.id);
  assert.deepEqual(locked.answers, { nombre: 'Marta' });
  assert.equal(locked.finished_at, finishedAt, 'rejected autosave keeps the mark');

  // Marking finished again is idempotent and never moves finished_at.
  const again = fakeCall(backend, {
    token: hostToken,
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Marta' }, p_finished: true },
  });
  assert.equal(again.status, 200);
  assert.equal(answersOf(backend, 'B4ST', host.id).finished_at, finishedAt);

  // basta_unfinish unlocks editing while retaining the answers.
  const unlock = fakeCall(backend, { token: hostToken, fn: rpcBastaUnfinish });
  assert.equal(unlock.status, 200);
  const unlocked = answersOf(backend, 'B4ST', host.id);
  assert.equal(unlocked.finished_at, null);
  assert.deepEqual(unlocked.answers, { nombre: 'Marta' }, 'unfinish keeps the answers');

  await new Promise((resolve) => setTimeout(resolve, 5));
  const editAfterUnlock = fakeCall(backend, {
    token: hostToken,
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Marta2' }, p_finished: false },
  });
  assert.equal(editAfterUnlock.status, 200);
  const edited = answersOf(backend, 'B4ST', host.id);
  assert.deepEqual(edited.answers, { nombre: 'Marta2' });
  assert.equal(edited.finished_at, null);
  assert.ok(edited.updated_at > finishedAt, 'updated_at advances on edits');

  const remark = fakeCall(backend, {
    token: hostToken,
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Marta2' }, p_finished: true },
  });
  assert.equal(remark.status, 200);
  const remarked = answersOf(backend, 'B4ST', host.id);
  assert.match(remarked.finished_at, ISO);

  const secondFinish = fakeCall(backend, {
    token: secondToken,
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Beto' }, p_finished: true },
  });
  assert.equal(secondFinish.status, 200);
  assert.equal(backend.rooms.get('B4ST').state, 'playing', 'third player still unfinished');

  const thirdFinish = fakeCall(backend, {
    token: thirdToken,
    fn: rpcBastaAnswer,
    body: { p_code: 'B4ST', p_answers: { nombre: 'Caro' }, p_finished: true },
  });
  assert.equal(thirdFinish.status, 200);
  assert.equal(backend.rooms.get('B4ST').state, 'result', 'last finish closes the room in the same call');

  const progress = fakeCall(backend, { token: thirdToken, fn: rpcBastaProgress });
  assert.equal(progress.status, 200);
  assert.deepEqual(
    progress.body.map((p) => p.finished),
    [true, true, true],
    'progress still available on result, never exposes answers',
  );
  assert.deepEqual(
    Object.keys(progress.body[0]).sort(),
    ['finished', 'player_id', 'server_now'],
    'progress rows only expose player_id, finished and server_now',
  );
  assert.ok(progress.body.every((row) => row.server_now === progress.body[0].server_now));
});

test('fake basta_progress is limited to room players while playing or result', () => {
  const backend = createFakeSupabaseBackend();
  const host = backend.createUser();
  const other = backend.createUser();
  const token = backend.issueToken(host);
  const room = seedRoom(backend, host.id);
  addPlayer(backend, 'B4ST', host, 'Ana');
  addPlayer(backend, 'B4ST', other, 'Beto');
  addPlayer(backend, 'OTRA', other, 'Beto');

  const lobby = fakeCall(backend, { token, fn: rpcBastaProgress });
  assert.equal(lobby.status, 200);
  assert.deepEqual(lobby.body, [], 'lobby returns zero rows');

  const missing = fakeCall(backend, {
    token,
    fn: rpcBastaProgress,
    body: { p_code: 'GONE' },
  });
  assert.equal(missing.status, 200);
  assert.deepEqual(missing.body, [], 'missing room returns zero rows');

  room.state = 'playing';
  const playing = fakeCall(backend, { token, fn: rpcBastaProgress });
  assert.equal(playing.status, 200);
  assert.match(playing.body[0].server_now, ISO);
  assert.ok(playing.body.every((row) => row.server_now === playing.body[0].server_now));
  assert.deepEqual(
    playing.body.map(({ player_id, finished }) => ({ player_id, finished })),
    [
      { player_id: host.id, finished: false },
      { player_id: other.id, finished: false },
    ],
    'only players of that room appear, missing answer rows are false',
  );

  room.state = 'result';
  const result = fakeCall(backend, { token, fn: rpcBastaProgress });
  assert.equal(result.status, 200);
  assert.equal(result.body.length, 2, 'result still reports progress');
});

test('fake basta_scores is visible only to room players on result and returns every cell', () => {
  const backend = createFakeSupabaseBackend();
  const host = backend.createUser();
  const guest = backend.createUser();
  const other = backend.createUser();
  const hostToken = backend.issueToken(host);
  const guestToken = backend.issueToken(guest);
  const room = seedRoom(backend, host.id);
  addPlayer(backend, 'B4ST', host, 'Beto');
  addPlayer(backend, 'B4ST', other, 'Ana');
  addPlayer(backend, 'OTRA', guest, 'Otra');
  backend.bastaAnswers.push({
    room_code: 'B4ST',
    player_id: host.id,
    answers: { nombre: 'Marta' },
    finished_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  const lobby = fakeCall(backend, { token: hostToken, fn: rpcBastaScores });
  assert.equal(lobby.status, 200, 'visibility failures never error');
  assert.deepEqual(lobby.body, []);

  room.state = 'playing';
  const playing = fakeCall(backend, { token: hostToken, fn: rpcBastaScores });
  assert.equal(playing.status, 200);
  assert.deepEqual(playing.body, [], 'playing returns zero rows');

  room.state = 'result';
  const nonPlayer = fakeCall(backend, { token: guestToken, fn: rpcBastaScores });
  assert.equal(nonPlayer.status, 200);
  assert.deepEqual(nonPlayer.body, [], 'non-player gets zero rows');

  const scores = fakeCall(backend, { token: hostToken, fn: rpcBastaScores });
  assert.equal(scores.status, 200);
  assert.equal(scores.body.length, 2 * TRAD_CATS.length, 'one row per player per category');
  assert.deepEqual(Object.keys(scores.body[0]).sort(), [
    'answer', 'category', 'corrected', 'name', 'player_id', 'points',
  ]);
  assert.deepEqual(
    scores.body.map((r) => r.name),
    ['Ana', 'Ana', 'Ana', 'Ana', 'Ana', 'Ana', 'Beto', 'Beto', 'Beto', 'Beto', 'Beto', 'Beto'],
    'ordered by player name',
  );
  assert.deepEqual(
    scores.body.slice(0, 6).map((r) => r.category),
    TRAD_CATS,
    'categories follow config order',
  );
});

test('fake basta_scores pays the S1 manzana example and enforces the round letter', () => {
  const backend = createFakeSupabaseBackend();
  const host = backend.createUser();
  const pepe = backend.createUser();
  const hostToken = backend.issueToken(host);
  const pepeToken = backend.issueToken(pepe);
  playingRoom(backend, host, {
    basta_letter: 'M',
    basta_categories: TRAD_CATS,
  });
  addPlayer(backend, 'B4ST', host, 'Ale');
  addPlayer(backend, 'B4ST', pepe, 'Pepe');

  // S1: if Ale and Pepe both write manzana in fruto, both get 25.
  fakeCall(backend, {
    token: hostToken,
    fn: rpcBastaAnswer,
    body: {
      p_code: 'B4ST',
      p_answers: {
        nombre: 'Marta',
        apellido: 'Mendez',
        lugar: 'Madrid',
        fruto: 'Manzana',
        animal: 'Mapache',
        cosa: 'Mesa',
      },
      p_finished: true,
    },
  });
  fakeCall(backend, {
    token: pepeToken,
    fn: rpcBastaAnswer,
    body: {
      p_code: 'B4ST',
      p_answers: {
        nombre: 'marta',
        apellido: 'Perez',
        lugar: 'Paris',
        fruto: 'manzana',
        animal: 'Mono',
        cosa: '',
      },
      p_finished: true,
    },
  });
  assert.equal(backend.rooms.get('B4ST').state, 'result');
  const scores = fakeCall(backend, { token: hostToken, fn: rpcBastaScores });
  assert.equal(scores.status, 200);
  const cell = (name, category) =>
    scores.body.find((r) => r.name === name && r.category === category);

  assert.equal(cell('Ale', 'fruto').points, 25, 'shared manzana is 25 each');
  assert.equal(cell('Pepe', 'fruto').points, 25, 'shared manzana is 25 each');
  assert.equal(cell('Ale', 'fruto').answer, 'Manzana', 'original answer text is kept');
  assert.equal(cell('Pepe', 'fruto').answer, 'manzana');
  assert.equal(cell('Ale', 'nombre').points, 25, 'case-insensitive duplicate marta/marta is 25');
  assert.equal(cell('Pepe', 'nombre').points, 25);
  assert.equal(cell('Ale', 'apellido').points, 50, 'unique valid word is 50');
  assert.equal(cell('Pepe', 'apellido').points, 0, 'wrong first letter is 0');
  assert.equal(cell('Pepe', 'lugar').points, 0, 'wrong first letter is 0');
  assert.equal(cell('Pepe', 'cosa').points, 0, 'empty answer is 0');
});

test('fake basta_scores strips accents, ignores invalid duplicates and scores per category', () => {
  const backend = createFakeSupabaseBackend();
  const players = [backend.createUser(), backend.createUser(), backend.createUser()];
  const tokens = players.map((u) => backend.issueToken(u));
  playingRoom(backend, players[0], {
    basta_letter: 'A',
    basta_categories: TRAD_CATS,
  });
  ['Ana', 'Beto', 'Caro'].forEach((name, i) => addPlayer(backend, 'B4ST', players[i], name));

  fakeCall(backend, {
    token: tokens[0],
    fn: rpcBastaAnswer,
    body: {
      p_code: 'B4ST',
      p_answers: {
        nombre: '  árbol  ',
        apellido: 'Amez',
        lugar: 'Avila',
        fruto: 'Anana',
        animal: 'Abeja',
        cosa: 'Algo',
      },
      p_finished: true,
    },
  });
  fakeCall(backend, {
    token: tokens[1],
    fn: rpcBastaAnswer,
    body: {
      p_code: 'B4ST',
      p_answers: {
        nombre: 'ARBOL',
        apellido: 'Arbol',
        lugar: 'Bogota',
        fruto: 'Anana',
        animal: 'Perro',
        cosa: 'Perro',
      },
      p_finished: true,
    },
  });
  fakeCall(backend, {
    token: tokens[2],
    fn: rpcBastaAnswer,
    body: {
      p_code: 'B4ST',
      p_answers: {
        nombre: 'Anana',
        apellido: 'Arbol',
        lugar: 'Alicante',
        fruto: 'Anana',
        animal: 'Perro',
        cosa: 'Perro',
      },
      p_finished: true,
    },
  });
  assert.equal(backend.rooms.get('B4ST').state, 'result');
  const scores = fakeCall(backend, { token: tokens[0], fn: rpcBastaScores });
  assert.equal(scores.status, 200);
  const cell = (name, category) =>
    scores.body.find((r) => r.name === name && r.category === category);

  assert.equal(cell('Ana', 'nombre').points, 25, 'árbol/ARBOL normalize to arbol and share 25');
  assert.equal(cell('Beto', 'nombre').points, 25, 'accent/case-insensitive equality');
  assert.equal(cell('Caro', 'nombre').points, 50, 'unique anana is 50');

  assert.equal(cell('Beto', 'apellido').points, 25, 'Arbol/Arbol share 25');
  assert.equal(cell('Caro', 'apellido').points, 25);
  assert.equal(cell('Ana', 'apellido').points, 50, 'unique Amez is 50');

  // Three players share anana in fruto.
  assert.equal(cell('Ana', 'fruto').points, 25);
  assert.equal(cell('Beto', 'fruto').points, 25);
  assert.equal(cell('Caro', 'fruto').points, 25);

  // Duplicate invalid answers still score 0 (duplicate counting ignores invalid).
  assert.equal(cell('Beto', 'animal').points, 0, 'Perro starts with P, not A');
  assert.equal(cell('Caro', 'animal').points, 0, 'duplicate Perro is invalid, not 25');
  assert.equal(cell('Beto', 'cosa').points, 0, 'Perro starts with P, not A');
  assert.equal(cell('Caro', 'cosa').points, 0, 'duplicate Perro is invalid, not 25');

  assert.equal(cell('Ana', 'lugar').points, 50, 'Avila unique valid in lugar');
  assert.equal(cell('Caro', 'lugar').points, 50, 'Alicante unique valid in lugar');
  assert.equal(cell('Ana', 'cosa').points, 50, 'Algo unique valid in cosa');
});

test('fake basta_next_round guards gate room host and result without touching data', () => {
  const backend = createFakeSupabaseBackend();
  const host = backend.createUser();
  const guest = backend.createUser();
  const hostToken = backend.issueToken(host);
  const guestToken = backend.issueToken(guest);

  const missing = fakeCall(backend, { token: hostToken, fn: rpcBastaNextRound, body: { p_code: 'GONE' } });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.message, 'No existe la sala');
  assert.equal(backend.rooms.size, 0);

  const room = seedRoom(backend, host.id, {
    state: 'result',
    started_at: new Date().toISOString(),
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'M',
      basta_rolled_at: new Date().toISOString(),
      basta_categories: TRAD_CATS,
    },
  });
  addPlayer(backend, 'B4ST', host, 'Ana');
  addPlayer(backend, 'B4ST', guest, 'Beto');
  const answerRow = {
    room_code: 'B4ST',
    player_id: host.id,
    answers: { nombre: 'Marta' },
    finished_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  backend.bastaAnswers.push(answerRow);
  const before = JSON.parse(JSON.stringify(room));
  const beforeAnswers = JSON.parse(JSON.stringify(backend.bastaAnswers));

  for (const state of ['lobby', 'playing']) {
    room.state = state;
    const snapshot = JSON.parse(JSON.stringify(room));
    const result = fakeCall(backend, { token: hostToken, fn: rpcBastaNextRound });
    assert.equal(result.status, 400, `${state} room cannot start another round`);
    assert.match(result.body.message, /todavía no termina/i);
    assert.deepEqual(backend.rooms.get('B4ST'), snapshot, 'rejection leaves room unchanged');
    assert.deepEqual(backend.bastaAnswers, beforeAnswers, 'rejection leaves answers unchanged');
  }
  room.state = 'result';
  assert.deepEqual(backend.rooms.get('B4ST'), before, 'precondition restored');

  const nonHost = fakeCall(backend, { token: guestToken, fn: rpcBastaNextRound });
  assert.equal(nonHost.status, 400);
  assert.match(nonHost.body.message, /Solo el host/i);
  assert.deepEqual(backend.rooms.get('B4ST'), before, 'non-host leaves room unchanged');
  assert.deepEqual(backend.bastaAnswers, beforeAnswers, 'non-host leaves answers unchanged');

  const anon = fakeCall(backend, { fn: rpcBastaNextRound });
  assert.equal(anon.status, 400);
  assert.deepEqual(backend.rooms.get('B4ST'), before, 'anonymous caller leaves room unchanged');
  assert.deepEqual(backend.bastaAnswers, beforeAnswers, 'anonymous caller leaves answers unchanged');
});

test('fake basta_next_round resets result to lobby keeping players/config and clearing answers', () => {
  const configs = [
    {
      mode: 'trad',
      categories: TRAD_CATS,
    },
    {
      mode: 'revoltijo',
      categories: MIXED_CATS,
    },
  ];
  for (const { mode, categories } of configs) {
    const backend = createFakeSupabaseBackend();
    const host = backend.createUser();
    const guest = backend.createUser();
    const hostToken = backend.issueToken(host);
    const originalConfig = {
      game: 'basta',
      basta_mode: mode,
      basta_letter: 'M',
      basta_rolled_at: new Date().toISOString(),
      basta_deadline: new Date(Date.now() + 15_000).toISOString(),
      basta_confirmed: true,
      basta_categories: categories,
      extra: 'keep',
    };
    const room = seedRoom(backend, host.id, {
      state: 'result',
      started_at: new Date().toISOString(),
      config: originalConfig,
    });
    addPlayer(backend, 'B4ST', host, 'Ana');
    addPlayer(backend, 'B4ST', guest, 'Beto');
    backend.bastaAnswers.push(
      { room_code: 'B4ST', player_id: host.id, answers: { nombre: 'Marta' }, finished_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { room_code: 'B4ST', player_id: guest.id, answers: { nombre: 'Mateo' }, finished_at: new Date().toISOString(), updated_at: new Date().toISOString() },
      { room_code: 'OTRA', player_id: host.id, answers: { nombre: 'Marta' }, finished_at: null, updated_at: new Date().toISOString() },
    );

    const result = fakeCall(backend, { token: hostToken, fn: rpcBastaNextRound });
    assert.equal(result.status, 200, `host resets a ${mode} result room`);
    assert.equal(result.body, null, 'basta_next_round returns void');

    const after = backend.rooms.get('B4ST');
    assert.equal(after.state, 'lobby');
    assert.equal(after.started_at, null);
    assert.deepEqual(after.config, {
      game: 'basta',
      basta_mode: mode,
      basta_categories: categories,
      extra: 'keep',
    }, 'mode/categories/extra keys survive while letter and rolled_at are dropped');
    assert.equal('basta_letter' in after.config, false);
    assert.equal('basta_rolled_at' in after.config, false);
    assert.equal('basta_deadline' in after.config, false);
    assert.equal('basta_confirmed' in after.config, false);
    assert.deepEqual(
      backend.players.filter((p) => p.room_code === 'B4ST').map((p) => p.id),
      [host.id, guest.id],
      'the same players stay in the room',
    );
    assert.equal(backend.bastaAnswers.some((a) => a.room_code === 'B4ST'), false, 'room answer rows are deleted');
    assert.equal(backend.bastaAnswers.some((a) => a.room_code === 'OTRA'), true, 'other rooms keep their answers');

    const roll = fakeCall(backend, { token: hostToken, fn: rpcBastaRoll });
    assert.equal(roll.status, 200, 'room can roll again after the reset');
    assert.match(after.config.basta_letter, /^[A-ZÑ]$/);
    assert.match(after.config.basta_rolled_at, ISO);
    assert.deepEqual(after.config.basta_categories, categories, 'kept categories still match the mode');
    assert.equal(after.config.basta_mode, mode);

    const start = fakeCall(backend, { token: hostToken, fn: rpcBastaStart });
    assert.equal(start.status, 200, 'room can start again with the kept letter/categories');
    assert.equal(after.state, 'playing');
    assert.match(after.started_at, ISO);

    const answer = fakeCall(backend, {
      token: hostToken,
      fn: rpcBastaAnswer,
      body: { p_code: 'B4ST', p_answers: { nombre: 'Marta' }, p_finished: false },
    });
    assert.equal(answer.status, 200, 'players can write fresh answers in the new round');
    assert.deepEqual(answersOf(backend, 'B4ST', host.id).answers, { nombre: 'Marta' });
  }
});
