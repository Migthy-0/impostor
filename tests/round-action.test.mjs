import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

/**
 * Mounts the real supabase/functions/round-action edge function offline with
 * Deno.serve captured and the Supabase admin client replaced by an in-memory
 * stub. Proves the new host-only `reveal` action and that the legacy
 * next-vote/continue actions stay backward compatible.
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
  deletes: [],
  readyUpdates: [],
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
        if (table === 'players') state.readyUpdates.push(payload);
        return query;
      },
      eq(col, value) { query._filters.push([col, value]); return query; },
      single: async () => ({ data: table === 'rooms' ? state.room : state.players[0] ?? null, error: null }),
      then(onFulfilled, onRejected) {
        let result = { data: null, error: null };
        if (table === 'players') result = { data: state.players, error: null };
        if (table === 'hands') result = { data: state.hands, error: null };
        if (table === 'votes' && query._deleted) {
          state.deletes.push({ table, filters: query._filters });
        }
        return Promise.resolve(result).then(onFulfilled, onRejected);
      },
    };
    const deleteFn = query.delete;
    query.delete = () => {
      query._deleted = true;
      return deleteFn.call(query);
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
  state.deletes = [];
  state.readyUpdates = [];
});

test('host reveal moves the room to result with impostor players and word, without votes or win framing', async () => {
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
  assert.equal(update.config.category, 'custom');
  assert.equal(update.config.votes_cast, 0);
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

test('legacy next-vote action still works after an elimination (old clients stay compatible)', async () => {
  state.room.state = 'result';
  state.room.config.result = {
    phase: 'eliminated',
    eliminated: { id: 'p2', name: 'Beto' },
    votes: [],
  };
  const res = await invoke({ room_code: 'ABCD', action: 'next-vote' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(state.deletes.length, 1);
  assert.equal(state.updates.length, 1);
  const update = state.updates[0];
  assert.equal(update.state, 'playing');
  assert.equal(update.config.result, null);
  assert.equal(update.config.votes_cast, 0);
  assert.equal(update.config.next_screen, 'card');
});
