/**
 * In-memory Supabase fake + denied-by-default networking for the e2e suite.
 *
 * The real client is built with `VITE_SUPABASE_URL` baked in from `.env`, which
 * these tests never read. They intercept by path instead (/auth/v1, /rest/v1,
 * /functions/v1, /realtime/v1/websocket) and abort every other request that
 * does not point at the local dev server. Nothing leaves the machine: no live
 * Supabase HTTP and no live Supabase WebSocket.
 *
 * `installSafeNetwork(context, { backend, allowOrigin })`:
 *   - always installs the deny-by-default guard (HTTP + WebSocket) and returns
 *     `{ blocked }`, a list of any external request it had to abort (a test can
 *     assert it stays empty — a leaked Supabase call would show up there);
 *   - when a `backend` is passed, also fakes auth, PostgREST (rooms/players/
 *     hands/votes/subasta_registrations + join_room/vote_ready/subasta_scores),
 *     the Impostor edge functions (start-round/cast-vote/round-action) and the
 *     Phoenix realtime channel, so several browser contexts can share one room
 *     like real phones on one Supabase project.
 */

import {
  alivePlayers,
  resolveVote,
  finalResult,
  revealResult,
  publicElimination,
  SKIP,
} from '../../supabase/functions/_shared/round-rules.js';

const GALLERY = new Set([
  'cat', 'dog', 'rabbit', 'ghost', 'skull', 'crown', 'flame', 'star',
  'heart', 'rocket', 'gamepad-2', 'music', 'pizza', 'cherry', 'zap', 'moon',
]);

const TABLES = new Set([
  'rooms',
  'players',
  'hands',
  'votes',
  'subasta_registrations',
  'auction_scores',
]);

/** Shared in-memory database + auth + realtime registry. */
export function createFakeSupabaseBackend() {
  const backend = {
    rooms: new Map(), // id -> room row
    players: [], // [{ room_code, id, name, avatar, joined_at, ready_at }]
    hands: [], // [{ room_code, player_id, word, is_impostor, companions, hint }]
    votes: [], // [{ room_code, voter, target, created_at }]
    registrations: [], // subasta_registrations rows
    scores: [], // auction_scores rows
    tokens: new Map(), // access token -> user id
    users: new Map(), // user id -> user object
    connections: new Set(), // realtime connections
    seq: 1,

    reset() {
      this.rooms.clear();
      this.players.length = 0;
      this.hands.length = 0;
      this.votes.length = 0;
      this.registrations.length = 0;
      this.scores.length = 0;
      this.tokens.clear();
      this.users.clear();
      this.connections.clear();
      this.seq = 1;
    },

    createUser() {
      const id = `mock-user-${this.seq++}`;
      const user = {
        id,
        aud: 'authenticated',
        email: '',
        app_metadata: { provider: 'anonymous', providers: ['anonymous'] },
        user_metadata: {},
        created_at: new Date().toISOString(),
        is_anonymous: true,
      };
      this.users.set(id, user);
      return user;
    },

    issueToken(user) {
      const token = `mock-token-${user.id}`;
      this.tokens.set(token, user.id);
      return token;
    },

    userForToken(token) {
      const id = this.tokens.get(token);
      return id ? this.users.get(id) : null;
    },

    /** Push a change to every realtime subscription that listens to it. */
    emit(change) {
      const pending = [];
      for (const conn of this.connections) {
        for (const channel of conn.channels.values()) {
          for (const sub of channel.subs) {
            if (sub.table !== change.table) continue;
            if (sub.event !== '*' && sub.event !== change.type) continue;
            const row = change.type === 'DELETE' ? change.old_record : change.record;
            if (!matchesRealtimeFilter(sub.filter, row)) continue;
            const data = {
              schema: 'public',
              table: change.table,
              commit_timestamp: new Date().toISOString(),
              type: change.type,
              errors: null,
              columns: [],
              record: change.type === 'DELETE' ? {} : change.record,
              old_record: change.type === 'INSERT' ? {} : change.old_record,
            };
            pending.push([
              conn,
              JSON.stringify([channel.joinRef, null, channel.topic, 'postgres_changes', { ids: [sub.id], data }]),
            ]);
          }
        }
      }
      // Realtime is asynchronous on the wire: let the HTTP response of the
      // write (and any read already in flight) settle before the event lands.
      for (const [conn, message] of pending) setTimeout(() => conn.send(message), 25);
    },
  };
  return backend;
}

function matchesRealtimeFilter(filter, row) {
  if (!filter) return true;
  const m = /^([a-z_0-9]+)=eq\.(.+)$/.exec(filter);
  if (m) return String(row?.[m[1]] ?? '') === decodeURIComponent(m[2]);
  // Unknown filter shape: deliver and let the client's own re-fetch decide.
  return true;
}

function json(route, status, body) {
  return route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
}

function filterParams(searchParams) {
  return [...searchParams.entries()].filter(([k]) => !['select', 'order', 'limit', 'offset'].includes(k));
}

function matchOp(actual, op, expected) {
  if (op === 'eq') return String(actual) === expected;
  if (op === 'in') {
    const inner = expected.replace(/^\(/, '').replace(/\)$/, '');
    const items = inner.split(',').map((s) => decodeURIComponent(s));
    return items.includes(String(actual));
  }
  if (op === 'gt') return new Date(actual).getTime() > new Date(expected).getTime();
  return true;
}

function applyFilters(rows, searchParams) {
  let out = rows;
  for (const [col, raw] of filterParams(searchParams)) {
    const m = /^([a-z]+)\.(.*)$/.exec(raw);
    if (!m) continue;
    out = out.filter((r) => matchOp(r[col], m[1], m[2]));
  }
  return out;
}

function applyOrder(rows, order) {
  if (!order) return rows;
  const [col, dir] = order.split('.');
  return [...rows].sort((a, b) => {
    const av = a[col];
    const bv = b[col];
    if (av === bv) return 0;
    const cmp = (typeof av === 'number' && typeof bv === 'number') ? av - bv : String(av).localeCompare(String(bv));
    return dir === 'desc' ? -cmp : cmp;
  });
}

function rowsFor(backend, table) {
  if (table === 'rooms') return [...backend.rooms.values()];
  if (table === 'players') return [...backend.players];
  if (table === 'hands') return [...backend.hands];
  if (table === 'votes') return [...backend.votes];
  if (table === 'subasta_registrations') return [...backend.registrations];
  if (table === 'auction_scores') return [...backend.scores];
  return [];
}

function tokenUser(request, backend) {
  const auth = request.headers()['authorization'] ?? '';
  return backend.userForToken(auth.replace(/^Bearer\s+/i, ''));
}

function clearReady(backend, roomCode) {
  for (const player of backend.players.filter((p) => p.room_code === roomCode)) {
    if (player.ready_at === null || player.ready_at === undefined) continue;
    const prev = { ...player };
    player.ready_at = null;
    backend.emit({ table: 'players', type: 'UPDATE', record: { ...player }, old_record: prev });
  }
}

function updateRoom(backend, room, patch) {
  const prev = { ...room };
  Object.assign(room, patch);
  backend.emit({ table: 'rooms', type: 'UPDATE', record: { ...room }, old_record: prev });
}

function authHandler(route, request, backend) {
  const url = new URL(request.url());
  if (url.pathname.endsWith('/signup') && request.method() === 'POST') {
    const user = backend.createUser();
    const token = backend.issueToken(user);
    return json(route, 200, {
      access_token: token,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: `mock-refresh-${user.id}`,
      user,
    });
  }
  if (url.pathname.endsWith('/user') && request.method() === 'GET') {
    const token = (request.headers()['authorization'] ?? '').replace(/^Bearer\s+/i, '');
    const user = backend.userForToken(token);
    if (user) return json(route, 200, user);
    return json(route, 401, { message: 'invalid_token' });
  }
  return json(route, 400, { message: 'unsupported auth request' });
}

function restGet(route, request, backend, table, params, isObject) {
  const rows = rowsFor(backend, table);
  let out = applyOrder(applyFilters(rows, params), params.get('order'));
  const limit = Number.parseInt(params.get('limit') ?? '', 10);
  if (Number.isFinite(limit)) out = out.slice(0, limit);

  if (isObject) {
    if (out.length === 1) return json(route, 200, out[0]);
    return json(route, 406, {
      code: 'PGRST116',
      message: 'JSON object requested, multiple (or no) rows returned',
      details: null,
      hint: null,
    });
  }
  return json(route, 200, out);
}

function restHead(route, request, backend, table, params) {
  const out = applyFilters(rowsFor(backend, table), params);
  const count = out.length;
  const range = count === 0 ? '*/0' : `0-${count - 1}/${count}`;
  return route.fulfill({
    status: 200,
    headers: { 'content-range': range, 'content-type': 'application/json' },
    body: '',
  });
}

function upsertInto(rows, row, sameRow) {
  const index = rows.findIndex(sameRow);
  if (index >= 0) {
    const prev = { ...rows[index] };
    rows[index] = { ...rows[index], ...row };
    return { row: rows[index], prev, type: 'UPDATE' };
  }
  rows.push(row);
  return { row, prev: {}, type: 'INSERT' };
}

function restInsert(route, request, backend, table) {
  const parsed = JSON.parse(request.postData() || '{}');
  if (Array.isArray(parsed)) {
    const inserted = parsed.map((body) => restInsertOne(backend, table, body));
    return json(route, 201, inserted);
  }
  const inserted = restInsertOne(backend, table, parsed);
  if (inserted?.error) return json(route, 409, inserted.error);
  return json(route, 201, inserted.row);
}

function restInsertOne(backend, table, body) {
  if (table === 'rooms') {
    if (backend.rooms.has(body.id)) {
      return {
        error: {
          code: '23505',
          message: 'duplicate key value violates unique constraint "rooms_pkey"',
          details: null,
          hint: null,
        },
      };
    }
    const room = {
      id: body.id,
      host_id: body.host_id,
      state: body.state ?? 'lobby',
      config: body.config ?? {},
      is_public: body.is_public ?? true,
      last_seen: body.last_seen ?? new Date().toISOString(),
      created_at: body.created_at ?? new Date().toISOString(),
      started_at: body.started_at ?? null,
    };
    backend.rooms.set(room.id, room);
    backend.emit({ table: 'rooms', type: 'INSERT', record: room, old_record: {} });
    return { row: room };
  }
  if (table === 'players') {
    if (backend.players.some((p) => p.room_code === body.room_code && p.id === body.id)) {
      return {
        error: {
          code: '23505',
          message: 'duplicate key value violates unique constraint "players_pkey"',
          details: null,
          hint: null,
        },
      };
    }
    const player = {
      room_code: body.room_code,
      id: body.id,
      name: body.name,
      avatar: GALLERY.has(body.avatar) ? body.avatar : null,
      joined_at: body.joined_at ?? new Date().toISOString(),
      ready_at: body.ready_at ?? null,
    };
    backend.players.push(player);
    backend.emit({ table: 'players', type: 'INSERT', record: { ...player }, old_record: {} });
    return { row: player };
  }
  if (table === 'hands') {
    const row = {
      room_code: body.room_code,
      player_id: body.player_id,
      word: body.word,
      is_impostor: body.is_impostor === true,
      companions: Array.isArray(body.companions) ? body.companions : [],
      hint: body.hint ?? null,
    };
    const { row: saved, prev, type } = upsertInto(
      backend.hands,
      row,
      (p) => p.room_code === row.room_code && p.player_id === row.player_id,
    );
    backend.emit({ table: 'hands', type, record: { ...saved }, old_record: prev });
    return { row: saved };
  }
  if (table === 'votes') {
    const row = {
      room_code: body.room_code,
      voter: body.voter,
      target: body.target,
      created_at: body.created_at ?? new Date().toISOString(),
    };
    const { row: saved, prev, type } = upsertInto(
      backend.votes,
      row,
      (v) => v.room_code === row.room_code && v.voter === row.voter,
    );
    backend.emit({ table: 'votes', type, record: { ...saved }, old_record: prev });
    return { row: saved };
  }
  if (table === 'subasta_registrations') {
    const row = {
      room_code: body.room_code,
      item_index: body.item_index,
      player_id: body.player_id,
      winner_id: body.winner_id,
      price: body.price,
      confirmed: body.confirmed === true,
      created_at: body.created_at ?? new Date().toISOString(),
    };
    const { row: saved, prev, type } = upsertInto(
      backend.registrations,
      row,
      (r) =>
        r.room_code === row.room_code &&
        r.item_index === row.item_index &&
        r.player_id === row.player_id,
    );
    backend.emit({ table: 'subasta_registrations', type, record: { ...saved }, old_record: prev });
    return { row: saved };
  }
  if (table === 'auction_scores') {
    const row = { ...body };
    const { row: saved, prev, type } = upsertInto(
      backend.scores,
      row,
      (r) => r.room_code === row.room_code && r.name === row.name,
    );
    backend.emit({ table: 'auction_scores', type, record: { ...saved }, old_record: prev });
    return { row: saved };
  }
  return { error: { message: 'unknown table' } };
}

function restUpdate(route, request, backend, table, params) {
  const body = JSON.parse(request.postData() || '{}');
  const updated = [];
  if (table === 'rooms') {
    for (const room of applyFilters([...backend.rooms.values()], params)) {
      const prev = { ...room };
      Object.assign(room, body);
      backend.rooms.set(room.id, room);
      updated.push(room);
      backend.emit({ table: 'rooms', type: 'UPDATE', record: { ...room }, old_record: prev });
    }
  } else if (table === 'players') {
    for (const player of applyFilters([...backend.players], params)) {
      const prev = { ...player };
      Object.assign(player, body);
      updated.push(player);
      backend.emit({ table: 'players', type: 'UPDATE', record: { ...player }, old_record: prev });
    }
  } else if (table === 'subasta_registrations') {
    for (const row of applyFilters([...backend.registrations], params)) {
      const prev = { ...row };
      Object.assign(row, body);
      updated.push(row);
      backend.emit({ table: 'subasta_registrations', type: 'UPDATE', record: { ...row }, old_record: prev });
    }
  } else if (table === 'votes') {
    for (const row of applyFilters([...backend.votes], params)) {
      const prev = { ...row };
      Object.assign(row, body);
      updated.push(row);
      backend.emit({ table: 'votes', type: 'UPDATE', record: { ...row }, old_record: prev });
    }
  }
  return json(route, 200, updated);
}

function restDelete(route, request, backend, table, params) {
  const deleted = [];
  if (table === 'rooms') {
    for (const room of applyFilters([...backend.rooms.values()], params)) {
      const players = backend.players.filter((p) => p.room_code === room.id);
      const hands = backend.hands.filter((h) => h.room_code === room.id);
      const votes = backend.votes.filter((v) => v.room_code === room.id);
      const registrations = backend.registrations.filter((r) => r.room_code === room.id);
      const scores = backend.scores.filter((s) => s.room_code === room.id);
      backend.players = backend.players.filter((p) => p.room_code !== room.id);
      backend.hands = backend.hands.filter((h) => h.room_code !== room.id);
      backend.votes = backend.votes.filter((v) => v.room_code !== room.id);
      backend.registrations = backend.registrations.filter((r) => r.room_code !== room.id);
      backend.scores = backend.scores.filter((s) => s.room_code !== room.id);
      for (const player of players) {
        backend.emit({ table: 'players', type: 'DELETE', record: {}, old_record: player });
      }
      for (const hand of hands) {
        backend.emit({ table: 'hands', type: 'DELETE', record: {}, old_record: hand });
      }
      for (const vote of votes) {
        backend.emit({ table: 'votes', type: 'DELETE', record: {}, old_record: vote });
      }
      for (const registration of registrations) {
        backend.emit({ table: 'subasta_registrations', type: 'DELETE', record: {}, old_record: registration });
      }
      for (const score of scores) {
        backend.emit({ table: 'auction_scores', type: 'DELETE', record: {}, old_record: score });
      }
      backend.rooms.delete(room.id);
      backend.emit({ table: 'rooms', type: 'DELETE', record: {}, old_record: room });
      deleted.push(room);
    }
  } else if (table === 'players') {
    const matches = applyFilters([...backend.players], params);
    backend.players = backend.players.filter((p) => !matches.includes(p));
    for (const player of matches) {
      backend.emit({ table: 'players', type: 'DELETE', record: {}, old_record: player });
      deleted.push(player);
    }
  } else if (table === 'subasta_registrations') {
    const matches = applyFilters([...backend.registrations], params);
    backend.registrations = backend.registrations.filter((r) => !matches.includes(r));
    for (const row of matches) {
      backend.emit({ table: 'subasta_registrations', type: 'DELETE', record: {}, old_record: row });
      deleted.push(row);
    }
  } else if (table === 'hands') {
    const matches = applyFilters([...backend.hands], params);
    backend.hands = backend.hands.filter((h) => !matches.includes(h));
    for (const row of matches) {
      backend.emit({ table: 'hands', type: 'DELETE', record: {}, old_record: row });
      deleted.push(row);
    }
  } else if (table === 'votes') {
    const matches = applyFilters([...backend.votes], params);
    backend.votes = backend.votes.filter((v) => !matches.includes(v));
    for (const row of matches) {
      backend.emit({ table: 'votes', type: 'DELETE', record: {}, old_record: row });
      deleted.push(row);
    }
  }
  return json(route, 200, deleted);
}

function rpcJoinRoom(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const user = tokenUser(request, backend);
  const playerId = user?.id ?? null;

  const code = String(body.p_code ?? '').trim().toUpperCase();
  const name = String(body.p_name ?? '').trim();
  const avatar = GALLERY.has(body.p_avatar) ? body.p_avatar : null;

  const room = backend.rooms.get(code);
  if (!room) {
    return json(route, 400, { code: 'P0001', message: 'No existe la sala', details: null, hint: null });
  }
  if (room.state !== 'lobby') {
    return json(route, 400, { code: 'P0001', message: 'La partida ya empezó', details: null, hint: null });
  }
  const norm = (s) => String(s ?? '').trim().toLocaleLowerCase('es');
  const taken = backend.players.some(
    (p) => p.room_code === code && p.id !== playerId && norm(p.name) === norm(name),
  );
  if (taken) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Ese nombre ya está en la sala. Elige otro.',
      details: null,
      hint: null,
    });
  }

  const existing = backend.players.find((p) => p.room_code === code && p.id === playerId);
  if (existing) {
    const prev = { ...existing };
    existing.name = name;
    existing.avatar = avatar ?? existing.avatar;
    backend.emit({ table: 'players', type: 'UPDATE', record: { ...existing }, old_record: prev });
  } else {
    const player = {
      room_code: code,
      id: playerId,
      name,
      avatar,
      joined_at: new Date().toISOString(),
      ready_at: null,
    };
    backend.players.push(player);
    backend.emit({ table: 'players', type: 'INSERT', record: { ...player }, old_record: {} });
  }
  // join_room returns void in the real schema.
  return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
}

function rpcVoteReady(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const user = tokenUser(request, backend);
  if (!user) {
    return json(route, 400, { code: 'P0001', message: 'not signed in', details: null, hint: null });
  }
  const code = String(body.p_code ?? '').trim().toUpperCase();
  const room = backend.rooms.get(code);
  if (!room) {
    return json(route, 400, { code: 'P0001', message: 'room not found', details: null, hint: null });
  }
  if (room.state !== 'playing') {
    return json(route, 400, { code: 'P0001', message: 'the round is not running', details: null, hint: null });
  }
  const player = backend.players.find((p) => p.room_code === code && p.id === user.id);
  if (!player) {
    return json(route, 400, { code: 'P0001', message: 'not a player in this room', details: null, hint: null });
  }
  const gone = Array.isArray(room.config?.eliminated) ? room.config.eliminated : [];
  if (gone.includes(user.id)) {
    return json(route, 400, { code: 'P0001', message: 'you were eliminated from this game', details: null, hint: null });
  }

  const prev = { ...player };
  player.ready_at = new Date().toISOString();
  backend.emit({ table: 'players', type: 'UPDATE', record: { ...player }, old_record: prev });

  const alive = backend.players.filter((p) => p.room_code === code && !gone.includes(p.id));
  const ready = alive.filter((p) => p.ready_at).length;
  if (room.config?.vote_deadline == null && ready >= alive.length && alive.length > 0) {
    const seconds = Number(room.config?.vote_seconds ?? 25);
    const deadline = Date.now() + Math.max(0, seconds) * 1000;
    updateRoom(backend, room, { config: { ...(room.config ?? {}), vote_deadline: deadline } });
  }
  return json(route, 200, {
    ready,
    of: alive.length,
    deadline: room.config?.vote_deadline ?? null,
  });
}

function rpcSubastaScores(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const user = tokenUser(request, backend);
  const code = String(body.p_code ?? '').trim().toUpperCase();
  const room = backend.rooms.get(code);
  if (!user || !room || room.state !== 'result') return json(route, 200, []);
  const isPlayer = backend.players.some((p) => p.room_code === code && p.id === user.id);
  if (!isPlayer) return json(route, 200, []);
  const rows = backend.scores
    .filter((row) => row.room_code === code)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return json(route, 200, rows);
}

function restHandler(route, request, backend) {
  const url = new URL(request.url());
  const method = request.method();
  const rpc = /\/rest\/v1\/rpc\/([a-z_0-9]+)$/.exec(url.pathname);
  if (rpc) {
    if (method !== 'POST') return json(route, 405, { message: 'method not allowed' });
    if (rpc[1] === 'join_room') return rpcJoinRoom(route, request, backend);
    if (rpc[1] === 'vote_ready') return rpcVoteReady(route, request, backend);
    if (rpc[1] === 'subasta_scores') return rpcSubastaScores(route, request, backend);
    return json(route, 400, { code: 'P0001', message: `unknown rpc ${rpc[1]}`, details: null, hint: null });
  }

  const table = /\/rest\/v1\/([a-z_0-9]+)$/.exec(url.pathname)?.[1];
  if (!table) return json(route, 404, { message: 'no table' });
  if (!TABLES.has(table)) return json(route, 404, { message: `unknown table ${table}` });

  const isObject = (request.headers()['accept'] ?? '').includes('application/vnd.pgrst.object+json');
  if (method === 'GET') return restGet(route, request, backend, table, url.searchParams, isObject);
  if (method === 'HEAD') return restHead(route, request, backend, table, url.searchParams);
  if (method === 'POST') return restInsert(route, request, backend, table);
  if (method === 'PATCH') return restUpdate(route, request, backend, table, url.searchParams);
  if (method === 'DELETE') return restDelete(route, request, backend, table, url.searchParams);
  return json(route, 405, { message: 'method not allowed' });
}

function startRound(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const code = String(body.room_code ?? '').trim().toUpperCase();
  const room = backend.rooms.get(code);
  if (!room) return json(route, 400, { error: 'room not found' });

  const players = backend.players.filter((p) => p.room_code === code);
  if (players.length < 3) return json(route, 400, { error: 'need at least 3 players' });
  const config = room.config ?? {};
  const impostors = Number(config.impostors ?? 1);
  if (!Number.isInteger(impostors) || impostors < 1) {
    return json(route, 400, { error: 'invalid impostor count' });
  }
  if (impostors * 2 >= players.length) {
    return json(route, 400, { error: 'too many impostors' });
  }

  const prevCrewWord = backend.hands.find((h) => h.room_code === code && !h.is_impostor)?.word;
  const recentWords = Array.isArray(config.recent_words) ? config.recent_words : [];
  const avoid = new Set([...recentWords, ...(prevCrewWord ? [prevCrewWord] : [])]);
  const WORDS = ['QaPalabra', 'QaPalabraDos', 'QaPalabraTres', 'QaPalabraCuatro', 'QaPalabraCinco'];
  const word = WORDS.find((w) => !avoid.has(w)) ?? WORDS[0];
  const recent = [...new Set([...recentWords, ...(prevCrewWord ? [prevCrewWord] : [])])].slice(-8);

  const shuffled = [...players].sort(() => Math.random() - 0.5);
  const impostorSet = new Set(shuffled.slice(0, impostors).map((p) => p.id));
  const impostorIds = players.filter((p) => impostorSet.has(p.id)).map((p) => p.id);
  const nameOf = new Map(players.map((p) => [p.id, p.name]));

  clearReady(backend, code);
  for (const old of backend.hands.filter((h) => h.room_code === code)) {
    backend.hands = backend.hands.filter((h) => h !== old);
    backend.emit({ table: 'hands', type: 'DELETE', record: {}, old_record: old });
  }
  for (const old of backend.votes.filter((v) => v.room_code === code)) {
    backend.votes = backend.votes.filter((v) => v !== old);
    backend.emit({ table: 'votes', type: 'DELETE', record: {}, old_record: old });
  }

  for (const player of players) {
    const isImpostor = impostorSet.has(player.id);
    const hand = {
      room_code: code,
      player_id: player.id,
      word: isImpostor ? 'IMPOSTOR' : word,
      is_impostor: isImpostor,
      companions: isImpostor
        ? impostorIds.filter((other) => other !== player.id).map((other) => nameOf.get(other) ?? '')
        : [],
      hint: null,
    };
    backend.hands.push(hand);
    backend.emit({ table: 'hands', type: 'INSERT', record: { ...hand }, old_record: {} });
  }

  const startedAt = new Date().toISOString();
  const nextConfig = {
    ...config,
    eliminated: [],
    result: null,
    votes_cast: 0,
    recent_words: recent,
  };
  delete nextConfig.vote_deadline;
  updateRoom(backend, room, {
    state: 'playing',
    started_at: startedAt,
    config: nextConfig,
  });
  return json(route, 200, { ok: true, round: { started_at: startedAt } });
}

function castVote(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const code = String(body.room_code ?? '').trim().toUpperCase();
  const target = body.target;
  if (!code || !target) return json(route, 400, { error: 'room_code and target required' });
  const user = tokenUser(request, backend);
  if (!user) return json(route, 400, { error: 'unauthorized' });
  const room = backend.rooms.get(code);
  if (!room) return json(route, 400, { error: 'room not found' });
  const players = backend.players.filter((p) => p.room_code === code);
  const ids = players.map((p) => p.id);
  if (!ids.includes(user.id)) return json(route, 400, { error: 'not a player in this room' });
  const eliminated = Array.isArray(room.config?.eliminated) ? room.config.eliminated : [];
  const alive = alivePlayers(ids, eliminated);
  if (!alive.includes(user.id)) return json(route, 400, { error: 'you were eliminated from this game' });

  const choice = target === 'skip' ? SKIP : target;
  if (choice !== SKIP && !alive.includes(choice)) {
    return json(route, 400, { error: 'target is not a player' });
  }
  if (choice === user.id) return json(route, 400, { error: 'you cannot vote for yourself' });

  const deadline = Number(room.config?.vote_deadline ?? 0);
  const expired = deadline > 0 && Date.now() > deadline;
  if (expired) {
    const cast = new Set(backend.votes.filter((v) => v.room_code === code).map((v) => v.voter));
    for (const id of alive) {
      if (cast.has(id)) continue;
      const row = {
        room_code: code,
        voter: id,
        target: SKIP,
        created_at: new Date().toISOString(),
      };
      backend.votes.push(row);
      backend.emit({ table: 'votes', type: 'INSERT', record: { ...row }, old_record: {} });
    }
  } else {
    const row = {
      room_code: code,
      voter: user.id,
      target: choice,
      created_at: new Date().toISOString(),
    };
    const existing = backend.votes.find((v) => v.room_code === code && v.voter === user.id);
    if (existing) {
      const prev = { ...existing };
      Object.assign(existing, row);
      backend.emit({ table: 'votes', type: 'UPDATE', record: { ...existing }, old_record: prev });
    } else {
      backend.votes.push(row);
      backend.emit({ table: 'votes', type: 'INSERT', record: { ...row }, old_record: {} });
    }
  }

  const voteRows = backend.votes.filter((v) => v.room_code === code);
  const votes = voteRows.map((v) => ({ voter: v.voter, target: v.target }));
  const config = { ...(room.config ?? {}), votes_cast: votes.length };
  const updates = { config };
  const closeVoteTimer = () => {
    delete config.vote_deadline;
    clearReady(backend, code);
  };

  const hands = backend.hands.filter((h) => h.room_code === code);
  const impostorIds = hands.filter((h) => h.is_impostor).map((h) => h.player_id);
  const word = hands.find((h) => !h.is_impostor)?.word ?? '';

  const r = resolveVote({ playerIds: ids, impostorIds, eliminated, votes });
  if (r.kind === 'pending') {
    if (config.result?.phase === 'tie') config.result = null;
    updateRoom(backend, room, updates);
    return json(route, 200, {
      ok: true,
      votes_cast: votes.length,
      expected: r.expected,
      done: false,
    });
  }

  const nameOf = (id) => players.find((p) => p.id === id)?.name ?? id;
  const tally = players.map((p) => ({
    id: p.id,
    name: p.name,
    avatar: p.avatar ?? null,
    votes: r.counts[p.id] ?? 0,
  }));

  if (r.kind === 'tie') {
    backend.votes = backend.votes.filter((v) => v.room_code !== code);
    for (const old of voteRows) {
      backend.emit({ table: 'votes', type: 'DELETE', record: {}, old_record: old });
    }
    config.votes_cast = 0;
    config.next_screen = 'card';
    config.result = { phase: 'tie', votes: tally };
    updates.state = 'playing';
    closeVoteTimer();
    updateRoom(backend, room, updates);
    return json(route, 200, {
      ok: true,
      votes_cast: votes.length,
      expected: alive.length,
      done: false,
      tie: true,
    });
  }

  if (r.kind === 'eliminated' && r.continues) {
    config.eliminated = [...eliminated, r.target];
    const { revealed, impostors_left } = publicElimination({
      revealOnEliminate: !!room.config?.reveal_on_eliminate,
      wasImpostor: r.wasImpostor,
      impostorsLeft: r.impostorsLeft,
    });
    config.result = {
      phase: 'eliminated',
      eliminated: {
        id: r.target,
        name: nameOf(r.target),
        ...(revealed ? { revealed } : {}),
      },
      ...(impostors_left !== undefined ? { impostors_left } : {}),
      votes: tally,
      tie: false,
    };
    updates.state = 'result';
  } else {
    const caught = r.wasImpostor;
    config.result = finalResult({
      players,
      impostorIds,
      word,
      counts: r.counts,
      winners: [r.target],
      tie: false,
      caught,
    });
    updates.state = 'result';
  }

  closeVoteTimer();
  updateRoom(backend, room, updates);
  return json(route, 200, {
    ok: true,
    votes_cast: votes.length,
    expected: alive.length,
    done: true,
  });
}

function roundAction(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const code = String(body.room_code ?? '').trim().toUpperCase();
  const action = body.action;
  if (!code || !action) return json(route, 400, { error: 'room_code and action required' });
  if (action !== 'next-vote' && action !== 'continue' && action !== 'reveal') {
    return json(route, 400, { error: `unknown action: ${action}` });
  }
  const user = tokenUser(request, backend);
  if (!user) return json(route, 400, { error: 'unauthorized' });
  const room = backend.rooms.get(code);
  if (!room) return json(route, 400, { error: 'room not found' });
  const players = backend.players.filter((p) => p.room_code === code);
  if (!players.some((p) => p.id === user.id)) {
    return json(route, 400, { error: 'not a player in this room' });
  }
  if (room.host_id !== user.id) return json(route, 400, { error: 'only the host can do that' });
  if (action === 'reveal') {
    if (room.state === 'result' && room.config?.result?.phase === 'reveal') {
      return json(route, 200, { ok: true });
    }
    if (room.state !== 'playing') {
      return json(route, 400, { error: 'the round is not running' });
    }
    const hands = backend.hands.filter((h) => h.room_code === code);
    const impostorIds = hands.filter((h) => h.is_impostor).map((h) => h.player_id);
    const word = hands.find((h) => !h.is_impostor)?.word ?? '';
    const result = revealResult({ players, impostorIds, word });
    const config = {
      ...(room.config ?? {}),
      votes_cast: 0,
      result,
      next_screen: 'card',
    };
    delete config.vote_deadline;
    updateRoom(backend, room, { config, state: 'result' });
    return json(route, 200, { ok: true });
  }
  if (room.config?.result?.phase !== 'eliminated') {
    return json(route, 400, { error: 'no elimination is waiting for an answer' });
  }

  const oldVotes = backend.votes.filter((v) => v.room_code === code);
  backend.votes = backend.votes.filter((v) => v.room_code !== code);
  for (const vote of oldVotes) {
    backend.emit({ table: 'votes', type: 'DELETE', record: {}, old_record: vote });
  }
  const config = {
    ...(room.config ?? {}),
    votes_cast: 0,
    result: null,
    next_screen: 'card',
  };
  delete config.vote_deadline;
  clearReady(backend, code);
  updateRoom(backend, room, { config, state: 'playing' });
  return json(route, 200, { ok: true });
}

function functionsHandler(route, request, backend) {
  const url = new URL(request.url());
  const name = /\/functions\/v1\/([a-z0-9-]+)$/.exec(url.pathname)?.[1];
  if (request.method() === 'OPTIONS') {
    return route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' });
  }
  if (name === 'start-round') return startRound(route, request, backend);
  if (name === 'cast-vote') return castVote(route, request, backend);
  if (name === 'round-action') return roundAction(route, request, backend);
  return json(route, 404, { error: `unknown function ${name ?? ''}` });
}

function realtimeHandler(ws, backend) {
  // One browser socket multiplexes every channel (topic) of the Supabase
  // client: leaving one channel must not drop the socket's other channels.
  const conn = { ws, channels: new Map(), closed: false };
  conn.send = (message) => {
    if (!conn.closed) ws.send(message);
  };
  backend.connections.add(conn);

  ws.onMessage((message) => {
    const text = typeof message === 'string' ? message : message.toString('utf8');
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    const [joinRef, ref, topic, event, payload] = msg;
    if (event === 'phx_join') {
      const postgres = payload?.config?.postgres_changes ?? [];
      const channel = {
        topic,
        joinRef: ref,
        subs: postgres.map((f) => ({
          id: backend.seq++,
          event: f.event,
          schema: f.schema,
          table: f.table,
          filter: f.filter,
        })),
      };
      conn.channels.set(topic, channel);
      ws.send(JSON.stringify([
        joinRef,
        ref,
        topic,
        'phx_reply',
        {
          status: 'ok',
          response: {
            postgres_changes: channel.subs.map((s) => ({
              id: s.id,
              event: s.event,
              schema: s.schema,
              table: s.table,
              filter: s.filter,
            })),
          },
        },
      ]));
    } else if (event === 'heartbeat') {
      ws.send(JSON.stringify([null, ref, topic, 'phx_reply', { status: 'ok', response: {} }]));
    } else {
      // phx_leave and anything else ack generically.
      ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response: {} }]));
      if (event === 'phx_leave') {
        conn.channels.delete(topic);
      }
    }
  });

  ws.onClose(() => {
    conn.closed = true;
    backend.connections.delete(conn);
  });
}
/**
 * Install denied-by-default networking (and, with a backend, the Supabase fake)
 * on a freshly created context, before any navigation.
 *
 * @param {import('@playwright/test').BrowserContext} context
 * @param {{ backend?: ReturnType<typeof createFakeSupabaseBackend>, allowOrigin: string }} options
 * @returns {Promise<{ blocked: string[] }>}
 */
export async function installSafeNetwork(context, { backend = null, allowOrigin }) {
  const blocked = [];
  // Compare host+port, not scheme: Vite's HMR WebSocket is ws://localhost:4321
  // while the page origin is http://localhost:4321, and both are local.
  const base = new URL(allowOrigin);
  const isLocal = (href) => {
    try {
      const u = new URL(href);
      return u.hostname === base.hostname && u.port === base.port;
    } catch {
      return false;
    }
  };

  // Lowest priority: the catch-all. Anything not on the dev server is aborted.
  // The specific Supabase routes below are registered after it and win on
  // matching URLs (Playwright runs the most recently registered route first).
  await context.route('**/*', (route) => {
    const href = route.request().url();
    if (isLocal(href)) return route.continue();
    blocked.push(href);
    return route.abort('blockedbyclient');
  });

  if (backend) {
    await context.route(/\/auth\/v1\//, (route, request) => authHandler(route, request, backend));
    await context.route(/\/rest\/v1\//, (route, request) => restHandler(route, request, backend));
    await context.route(/\/functions\/v1\//, (route, request) => functionsHandler(route, request, backend));
  }

  if (backend) {
    await context.routeWebSocket(
      (url) => /\/realtime\/v1\/websocket/.test(url.href),
      (ws) => realtimeHandler(ws, backend),
    );
  }
  // Any other non-local WebSocket (not HMR, not the faked realtime) is denied.
  await context.routeWebSocket(
    (url) => !isLocal(url.href) && !/\/realtime\/v1\/websocket/.test(url.href),
    (ws) => {
      blocked.push(ws.url());
      ws.close({ code: 1008, reason: 'blocked external websocket' });
    },
  );

  return { blocked };
}
