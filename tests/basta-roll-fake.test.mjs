// The e2e fake Supabase backend answers the Basta RPCs with the same S6
// contract as migration 0030: re-rollable lobby letter die + separate start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createFakeSupabaseBackend,
  rpcBastaRoll,
  rpcBastaStart,
} from '../e2e/support/fake-supabase.mjs';

const ALPHABET = [...'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ'];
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
    config: { game: 'basta', basta_mode: 'revoltijo', keep_me: true },
    is_public: true,
    last_seen: new Date().toISOString(),
    created_at: new Date().toISOString(),
    started_at: null,
    ...overrides,
  };
  backend.rooms.set(room.id, room);
  return room;
}

test('fake basta_roll keeps the room in lobby, merges config and can re-roll any number of times', () => {
  const backend = createFakeSupabaseBackend();
  const host = backend.createUser();
  const token = backend.issueToken(host);
  seedRoom(backend, host.id);

  const changes = [];
  const originalEmit = backend.emit.bind(backend);
  backend.emit = (change) => {
    changes.push(change);
    originalEmit(change);
  };

  const first = fakeCall(backend, { token });
  assert.equal(first.status, 200);
  assert.equal(typeof first.body, 'string');
  assert.ok(ALPHABET.includes(first.body), `fake letter ${first.body} is in the Spanish alphabet`);

  let room = backend.rooms.get('B4ST');
  assert.equal(room.state, 'lobby', 'rolling must not start the room');
  assert.equal(room.started_at, null, 'rolling must not set started_at');
  assert.deepEqual(room.config, {
    game: 'basta',
    basta_mode: 'revoltijo',
    keep_me: true,
    basta_letter: first.body,
    basta_rolled_at: room.config.basta_rolled_at,
  });
  assert.match(room.config.basta_rolled_at, ISO);

  const second = fakeCall(backend, { token });
  assert.equal(second.status, 200);
  assert.ok(ALPHABET.includes(second.body));
  assert.notEqual(second.body, first.body, 're-roll produces the next letter');
  room = backend.rooms.get('B4ST');
  assert.equal(room.state, 'lobby', 're-roll still keeps the room in lobby');
  assert.equal(room.config.basta_letter, second.body);
  assert.equal(room.config.game, 'basta');
  assert.equal(room.config.basta_mode, 'revoltijo');
  assert.equal(room.config.keep_me, true);
  assert.ok(
    changes.filter((c) => c.table === 'rooms' && c.type === 'UPDATE').length >= 2,
    'each roll emits a room update for realtime clients',
  );
});

test('fake basta_roll rejects non-host, missing and already-playing rooms without touching data', () => {
  const backend = createFakeSupabaseBackend();
  const host = backend.createUser();
  const guest = backend.createUser();
  const hostToken = backend.issueToken(host);
  const guestToken = backend.issueToken(guest);

  const missing = fakeCall(backend, { token: hostToken, body: { p_code: 'GONE' } });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.message, 'No existe la sala');
  assert.equal(backend.rooms.size, 0, 'missing-room failure changes nothing');

  const room = seedRoom(backend, host.id);
  const beforeGuest = JSON.parse(JSON.stringify(room));
  const nonHost = fakeCall(backend, { token: guestToken });
  assert.equal(nonHost.status, 400);
  assert.match(nonHost.body.message, /host/i);
  assert.deepEqual(backend.rooms.get('B4ST'), beforeGuest, 'non-host roll leaves the room untouched');

  const anon = fakeCall(backend, {});
  assert.equal(anon.status, 400);
  assert.deepEqual(backend.rooms.get('B4ST'), beforeGuest, 'unauthenticated roll leaves the room untouched');

  room.state = 'playing';
  room.started_at = '2026-01-01T00:00:00.000Z';
  room.config.basta_letter = 'A';
  const beforePlaying = JSON.parse(JSON.stringify(room));
  const started = fakeCall(backend, { token: hostToken });
  assert.equal(started.status, 400);
  assert.equal(started.body.message, 'La partida ya empezó');
  assert.deepEqual(backend.rooms.get('B4ST'), beforePlaying, 'already-playing room keeps its letter/config');
});

test('fake basta_start requires a rolled letter, then flips lobby to playing with started_at', () => {
  const backend = createFakeSupabaseBackend();
  const host = backend.createUser();
  const token = backend.issueToken(host);
  seedRoom(backend, host.id, {
    config: {
      game: 'basta',
      basta_mode: 'revoltijo',
      keep_me: true,
      basta_categories: MIXED_CATS,
    },
  });

  const beforeLetter = JSON.parse(JSON.stringify(backend.rooms.get('B4ST')));
  const noLetter = fakeCall(backend, { token, fn: rpcBastaStart });
  assert.equal(noLetter.status, 400);
  assert.match(noLetter.body.message, /letra|dado/i);
  assert.deepEqual(backend.rooms.get('B4ST'), beforeLetter, 'start without a letter leaves the room in lobby');

  const rolled = fakeCall(backend, { token });
  assert.equal(rolled.status, 200);
  const configAfterRoll = JSON.parse(JSON.stringify(backend.rooms.get('B4ST').config));

  const changes = [];
  const originalEmit = backend.emit.bind(backend);
  backend.emit = (change) => {
    changes.push(change);
    originalEmit(change);
  };

  const started = fakeCall(backend, { token, fn: rpcBastaStart });
  assert.equal(started.status, 200);
  const room = backend.rooms.get('B4ST');
  assert.equal(room.state, 'playing');
  assert.match(room.started_at, ISO);
  assert.deepEqual(room.config, configAfterRoll, 'start keeps the rolled letter and config untouched');
  assert.ok(
    changes.some((c) => c.table === 'rooms' && c.type === 'UPDATE' && c.record.state === 'playing'),
    'realtime subscribers receive the playing update',
  );
});

test('fake basta_start rejects missing, non-host, already-playing and invalid-letter rooms without changes', () => {
  const backend = createFakeSupabaseBackend();
  const host = backend.createUser();
  const guest = backend.createUser();
  const hostToken = backend.issueToken(host);
  const guestToken = backend.issueToken(guest);

  const missing = fakeCall(backend, { token: hostToken, fn: rpcBastaStart, body: { p_code: 'GONE' } });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.message, 'No existe la sala');

  const room = seedRoom(backend, host.id, {
    config: {
      game: 'basta',
      basta_mode: 'trad',
      basta_letter: 'Ñ',
      basta_categories: TRAD_CATS,
    },
  });
  const beforeGuest = JSON.parse(JSON.stringify(room));
  const nonHost = fakeCall(backend, { token: guestToken, fn: rpcBastaStart });
  assert.equal(nonHost.status, 400);
  assert.match(nonHost.body.message, /host/i);
  assert.deepEqual(backend.rooms.get('B4ST'), beforeGuest);

  const anon = fakeCall(backend, { fn: rpcBastaStart });
  assert.equal(anon.status, 400);
  assert.deepEqual(backend.rooms.get('B4ST'), beforeGuest);

  room.config.basta_letter = 'AB';
  const beforeInvalid = JSON.parse(JSON.stringify(room));
  const invalid = fakeCall(backend, { token: hostToken, fn: rpcBastaStart });
  assert.equal(invalid.status, 400);
  assert.deepEqual(backend.rooms.get('B4ST'), beforeInvalid, 'multi-character letter is rejected');

  room.config.basta_letter = 'Ñ';
  delete room.config.basta_categories;
  const beforeMissingCategories = JSON.parse(JSON.stringify(room));
  const missingCategories = fakeCall(backend, { token: hostToken, fn: rpcBastaStart });
  assert.equal(missingCategories.status, 400);
  assert.match(missingCategories.body.message, /categor/i);
  assert.deepEqual(
    backend.rooms.get('B4ST'),
    beforeMissingCategories,
    'missing categories are rejected',
  );

  room.config.basta_categories = TRAD_CATS;
  room.state = 'playing';
  room.started_at = '2026-01-01T00:00:00.000Z';
  const beforePlaying = JSON.parse(JSON.stringify(room));
  const started = fakeCall(backend, { token: hostToken, fn: rpcBastaStart });
  assert.equal(started.status, 400);
  assert.equal(started.body.message, 'La partida ya empezó');
  assert.deepEqual(backend.rooms.get('B4ST'), beforePlaying);
});
