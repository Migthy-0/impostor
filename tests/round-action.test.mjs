import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Mounts the real supabase/functions/round-action edge function offline with
 * Deno.serve captured and the Supabase admin client replaced by an in-memory
 * stub. Proves the host-only `reveal` action and that the removed legacy
 * vote actions are rejected.
 */

let handler = null;
globalThis.Deno = {
  serve(fn) { handler = fn; },
  env: { get: () => 'test' },
};
const SUPABASE_STUB = `export function createClient() { return globalThis.__roundActionAdmin; }`;
registerHooks({
  load(url, context, nextLoad) {
    if (url.includes('supabase-js')) {
      return { format: 'module', shortCircuit: true, source: SUPABASE_STUB };
    }
    return nextLoad(url, context);
  },
});

await import('../supabase/functions/round-action/index.ts');

const state = {
  user: null,
  room: null,
  players: [],
  hands: [],
  updates: [],
  playerUpdates: [],
};

globalThis.__roundActionAdmin = {
  auth: {
    getUser: async () => ({ data: { user: state.user }, error: state.user ? null : new Error('no user') }),
  },
  from(table) {
    const query = {
      _filters: [],
      select() { return query; },
      delete() { return query; },
      update(payload) {
        if (table === 'rooms') state.updates.push(payload);
        if (table === 'players') state.playerUpdates.push(payload);
        return query;
      },
      eq(col, value) { query._filters.push([col, value]); return query; },
      single: async () => ({ data: table === 'rooms' ? state.room : state.players[0] ?? null, error: null }),
      then(onFulfilled, onRejected) {
        let result = { data: null, error: null };
        if (table === 'players') result = { data: state.players, error: null };
        if (table === 'hands') result = { data: state.hands, error: null };
        return Promise.resolve(result).then(onFulfilled, onRejected);
      },
    };
    return query;
  },
};

function invoke(body) {
  return handler(new Request('http://local/round-action', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }));
}

beforeEach(() => {
  state.user = { id: 'host' };
  state.room = {
    host_id: 'host',
    state: 'playing',
    config: { category: 'custom', impostors: 1, custom_category: 'Comida', recent_words: ['Goku'] },
  };
  state.players = [
    { id: 'host', name: 'Ana', avatar: 'cat' },
    { id: 'p2', name: 'Beto', avatar: null },
  ];
  state.hands = [
    { word: 'Tacos', is_impostor: false, player_id: 'host' },
    { word: 'IMPOSTOR', is_impostor: true, player_id: 'p2' },
  ];
  state.updates = [];
  state.playerUpdates = [];
});

test('host reveal moves the room to result with impostor players and word, without a tally or win framing', async () => {
  const res = await invoke({ room_code: 'ABCD', action: 'reveal' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });

  assert.equal(state.updates.length, 1);
  const update = state.updates[0];
  assert.equal(update.state, 'result');
  assert.deepEqual(update.config.result, {
    phase: 'reveal',
    impostors: ['Beto'],
    impostor_players: [{ id: 'p2', name: 'Beto', avatar: null }],
    word: 'Tacos',
    votes: [],
    tie: false,
    caught: false,
  });
  assert.equal(update.config.result.votes.length, 0);
  assert.deepEqual(Object.keys(update.config).sort(), [
    'category',
    'custom_category',
    'impostors',
    'next_screen',
    'recent_words',
    'result',
  ]);
  assert.equal(state.playerUpdates.length, 0, 'reveal must not rewrite player rows');
});

test('only the host can reveal the impostor', async () => {
  state.user = { id: 'p2' };
  const res = await invoke({ room_code: 'ABCD', action: 'reveal' });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.match(body.error, /only the host/i);
  assert.equal(state.updates.length, 0);
});

test('reveal is refused once the round is no longer playing', async () => {
  state.room.state = 'lobby';
  const res = await invoke({ room_code: 'ABCD', action: 'reveal' });
  assert.equal(res.status, 400);
  assert.equal(state.updates.length, 0);
});

test('removed legacy vote actions are rejected as unknown actions without mutating the room', async () => {
  for (const action of ['next-vote', 'continue']) {
    const res = await invoke({ room_code: 'ABCD', action });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.match(body.error, /unknown action/);
  }
  assert.equal(state.updates.length, 0);
  assert.equal(state.playerUpdates.length, 0);
});
