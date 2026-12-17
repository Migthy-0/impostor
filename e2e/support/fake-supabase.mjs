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
 *     hands/subasta_registrations/auction_scores/basta_answers/
 *     basta_score_overrides + join_room/subasta_scores/basta_roll/
 *     basta_start/basta_answer/basta_unfinish/basta_progress/basta_scores/
 *     basta_set_score/basta_confirm_scores/basta_next_round), the Impostor
 *     edge functions (start-round/round-action)
 *     and the Phoenix realtime channel, so several browser contexts can share
 *     one room like real phones on one Supabase project.
 */

import { revealResult } from '../../supabase/functions/_shared/round-rules.js';

const GALLERY = new Set([
  'cat', 'dog', 'rabbit', 'ghost', 'skull', 'crown', 'flame', 'star',
  'heart', 'rocket', 'gamepad-2', 'music', 'pizza', 'cherry', 'zap', 'moon',
]);

const TABLES = new Set([
  'rooms',
  'players',
  'hands',
  'subasta_registrations',
  'auction_scores',
  'basta_answers',
]);

/** Shared in-memory database + auth + realtime registry. */
export function createFakeSupabaseBackend() {
  const backend = {
    rooms: new Map(), // id -> room row
    players: [], // [{ room_code, id, name, avatar, joined_at }]
    hands: [], // [{ room_code, player_id, word, is_impostor, companions, hint }]
    registrations: [], // subasta_registrations rows
    scores: [], // auction_scores rows
    bastaAnswers: [], // basta_answers rows
    bastaScoreOverrides: [], // basta_score_overrides rows
    tokens: new Map(), // access token -> user id
    users: new Map(), // user id -> user object
    connections: new Set(), // realtime connections
    seq: 1,
    bastaRolls: 0,

    reset() {
      this.rooms.clear();
      this.players.length = 0;
      this.hands.length = 0;
      this.registrations.length = 0;
      this.scores.length = 0;
      this.bastaAnswers.length = 0;
      this.bastaScoreOverrides.length = 0;
      this.tokens.clear();
      this.users.clear();
      this.connections.clear();
      this.seq = 1;
      this.bastaRolls = 0;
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
  if (table === 'subasta_registrations') return [...backend.registrations];
  if (table === 'auction_scores') return [...backend.scores];
  if (table === 'basta_answers') return [...backend.bastaAnswers];
  return [];
}

function tokenUser(request, backend) {
  const auth = request.headers()['authorization'] ?? '';
  return backend.userForToken(auth.replace(/^Bearer\s+/i, ''));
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
  if (table === 'basta_answers') {
    const row = {
      room_code: body.room_code,
      player_id: body.player_id,
      answers: body.answers ?? {},
      finished_at: body.finished_at ?? null,
      updated_at: body.updated_at ?? new Date().toISOString(),
    };
    const { row: saved, prev, type } = upsertInto(
      backend.bastaAnswers,
      row,
      (r) => r.room_code === row.room_code && r.player_id === row.player_id,
    );
    backend.emit({ table: 'basta_answers', type, record: { ...saved }, old_record: prev });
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
  }
  return json(route, 200, updated);
}

function restDelete(route, request, backend, table, params) {
  const deleted = [];
  if (table === 'rooms') {
    for (const room of applyFilters([...backend.rooms.values()], params)) {
      const players = backend.players.filter((p) => p.room_code === room.id);
      const hands = backend.hands.filter((h) => h.room_code === room.id);
      const registrations = backend.registrations.filter((r) => r.room_code === room.id);
      const scores = backend.scores.filter((s) => s.room_code === room.id);
      const answers = backend.bastaAnswers.filter((a) => a.room_code === room.id);
      const overrides = backend.bastaScoreOverrides.filter((o) => o.room_code === room.id);
      backend.players = backend.players.filter((p) => p.room_code !== room.id);
      backend.hands = backend.hands.filter((h) => h.room_code !== room.id);
      backend.registrations = backend.registrations.filter((r) => r.room_code !== room.id);
      backend.scores = backend.scores.filter((s) => s.room_code !== room.id);
      backend.bastaAnswers = backend.bastaAnswers.filter((a) => a.room_code !== room.id);
      backend.bastaScoreOverrides = backend.bastaScoreOverrides.filter((o) => o.room_code !== room.id);
      for (const player of players) {
        backend.emit({ table: 'players', type: 'DELETE', record: {}, old_record: player });
      }
      for (const hand of hands) {
        backend.emit({ table: 'hands', type: 'DELETE', record: {}, old_record: hand });
      }
      for (const registration of registrations) {
        backend.emit({ table: 'subasta_registrations', type: 'DELETE', record: {}, old_record: registration });
      }
      for (const score of scores) {
        backend.emit({ table: 'auction_scores', type: 'DELETE', record: {}, old_record: score });
      }
      for (const answer of answers) {
        backend.emit({ table: 'basta_answers', type: 'DELETE', record: {}, old_record: answer });
      }
      for (const override of overrides) {
        backend.emit({ table: 'basta_score_overrides', type: 'DELETE', record: {}, old_record: override });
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
    };
    backend.players.push(player);
    backend.emit({ table: 'players', type: 'INSERT', record: { ...player }, old_record: {} });
  }
  // join_room returns void in the real schema.
  return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
}

const BASTA_ALPHABET = [...'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ'];

export function rpcBastaRoll(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const user = tokenUser(request, backend);
  const code = String(body.p_code ?? '').trim().toUpperCase();
  const room = backend.rooms.get(code);
  if (!room) {
    return json(route, 400, { code: 'P0001', message: 'No existe la sala', details: null, hint: null });
  }
  if (!user || room.host_id !== user.id) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Solo el host puede lanzar el dado',
      details: null,
      hint: null,
    });
  }
  if (room.state !== 'lobby') {
    return json(route, 400, {
      code: 'P0001',
      message: 'La partida ya empezó',
      details: null,
      hint: null,
    });
  }
  // Deterministic cycle across the real 27-letter alphabet (Ñ included) so e2e
  // runs are reproducible while still exercising every letter. Re-rolls keep
  // the room in lobby so the host can roll again before starting.
  const letter = BASTA_ALPHABET[backend.bastaRolls++ % BASTA_ALPHABET.length];
  const config = {
    ...(room.config ?? {}),
    basta_letter: letter,
    basta_rolled_at: new Date().toISOString(),
  };
  updateRoom(backend, room, { config });
  return json(route, 200, letter);
}

export function rpcBastaStart(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const user = tokenUser(request, backend);
  const code = String(body.p_code ?? '').trim().toUpperCase();
  const room = backend.rooms.get(code);
  if (!room) {
    return json(route, 400, { code: 'P0001', message: 'No existe la sala', details: null, hint: null });
  }
  if (!user || room.host_id !== user.id) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Solo el host puede iniciar la partida',
      details: null,
      hint: null,
    });
  }
  if (room.state !== 'lobby') {
    return json(route, 400, {
      code: 'P0001',
      message: 'La partida ya empezó',
      details: null,
      hint: null,
    });
  }
  const letter = String(room.config?.basta_letter ?? '').trim();
  if (!/^[A-ZÑ]$/.test(letter)) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Primero lanza el dado',
      details: null,
      hint: null,
    });
  }
  const rawMode = room.config?.basta_mode;
  const mode = rawMode == null || rawMode === '' ? 'trad' : rawMode;
  if (mode !== 'trad' && mode !== 'revoltijo') {
    return json(route, 400, {
      code: 'P0001',
      message: 'Modo de juego no válido',
      details: null,
      hint: null,
    });
  }
  const categories = room.config?.basta_categories;
  const expectedCount = mode === 'revoltijo' ? 10 : 6;
  const validCategories =
    Array.isArray(categories) &&
    categories.length === expectedCount &&
    categories.every((category) => typeof category === 'string' && category.trim() !== '') &&
    new Set(categories).size === categories.length;
  if (!validCategories) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Las categorías de la partida no son válidas',
      details: null,
      hint: null,
    });
  }
  updateRoom(backend, room, {
    state: 'playing',
    started_at: new Date().toISOString(),
  });
  // basta_start returns void in the real schema.
  return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
}

const BASTA_MAX_ANSWER = 60;

function sanitizeBastaAnswers(answers, categories) {
  const allowed = new Set(
    Array.isArray(categories) ? categories.filter((c) => typeof c === 'string') : [],
  );
  const clean = {};
  if (answers && typeof answers === 'object' && !Array.isArray(answers)) {
    for (const [key, value] of Object.entries(answers)) {
      if (!allowed.has(key)) continue;
      const text = typeof value === 'string' ? value.trim() : '';
      clean[key] = Array.from(text).slice(0, BASTA_MAX_ANSWER).join('');
    }
  }
  return clean;
}

function normalizeBastaAnswer(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[áàäâ]/g, 'a')
    .replace(/[éèëê]/g, 'e')
    .replace(/[íìïî]/g, 'i')
    .replace(/[óòöô]/g, 'o')
    .replace(/[úùüû]/g, 'u')
    .replace(/ñ/g, 'n');
}

function bastaAnswerRow(backend, roomCode, playerId) {
  return backend.bastaAnswers.find((a) => a.room_code === roomCode && a.player_id === playerId);
}

function bastaDeadlineText(room) {
  const raw = room.config?.basta_deadline;
  return typeof raw === 'string' ? raw.trim() : '';
}

function bastaExpired(room, nowMs = Date.now()) {
  const raw = bastaDeadlineText(room);
  if (!raw) return false;
  const at = Date.parse(raw);
  return Number.isFinite(at) && at <= nowMs;
}

function sameBastaAnswers(a, b) {
  const left = a && typeof a === 'object' ? a : {};
  const right = b && typeof b === 'object' ? b : {};
  const ka = Object.keys(left).sort();
  const kb = Object.keys(right).sort();
  return ka.length === kb.length && ka.every((key, i) => key === kb[i] && left[key] === right[key]);
}

function bastaOverrideRow(backend, roomCode, playerId, category) {
  return backend.bastaScoreOverrides.find(
    (o) => o.room_code === roomCode && o.player_id === playerId && o.category === category,
  );
}

export function rpcBastaAnswer(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const user = tokenUser(request, backend);
  const code = String(body.p_code ?? '').trim().toUpperCase();
  const room = backend.rooms.get(code);
  if (!room) {
    return json(route, 400, { code: 'P0001', message: 'No existe la sala', details: null, hint: null });
  }
  if (room.state !== 'playing') {
    return json(route, 400, {
      code: 'P0001',
      message: 'La partida ya terminó',
      details: null,
      hint: null,
    });
  }
  const isPlayer = Boolean(user) && backend.players.some(
    (p) => p.room_code === code && p.id === user.id,
  );
  if (!isPlayer) {
    return json(route, 400, {
      code: 'P0001',
      message: 'No estás en esta sala',
      details: null,
      hint: null,
    });
  }
  if (bastaExpired(room)) {
    return json(route, 400, {
      code: 'P0001',
      message: 'El tiempo de la ronda terminó',
      details: null,
      hint: null,
    });
  }

  const answers = sanitizeBastaAnswers(body.p_answers, room.config?.basta_categories);
  const finished = body.p_finished === true;
  const now = new Date().toISOString();
  const existing = bastaAnswerRow(backend, code, user.id);
  if (existing && existing.finished_at != null) {
    if (!finished || !sameBastaAnswers(existing.answers, answers)) {
      return json(route, 400, {
        code: 'P0001',
        message: 'Ya marcaste basta: la hoja está bloqueada',
        details: null,
        hint: null,
      });
    }
  }
  if (existing) {
    const prev = { ...existing, answers: { ...existing.answers } };
    existing.answers = answers;
    existing.updated_at = now;
    if (finished && existing.finished_at == null) existing.finished_at = now;
    backend.emit({
      table: 'basta_answers',
      type: 'UPDATE',
      record: { ...existing, answers: { ...existing.answers } },
      old_record: prev,
    });
  } else {
    const row = {
      room_code: code,
      player_id: user.id,
      answers,
      finished_at: finished ? now : null,
      updated_at: now,
    };
    backend.bastaAnswers.push(row);
    backend.emit({ table: 'basta_answers', type: 'INSERT', record: { ...row }, old_record: {} });
  }

  const players = backend.players.filter((p) => p.room_code === code);
  const finishedCount = players.filter((p) => {
    const row = bastaAnswerRow(backend, code, p.id);
    return Boolean(row && row.finished_at != null);
  }).length;
  if (players.length > 0 && finishedCount >= players.length) {
    if (room.state === 'playing') updateRoom(backend, room, { state: 'result' });
  } else if (
    players.length > 0
    && finishedCount >= Math.ceil(players.length / 2)
    && !bastaDeadlineText(room)
  ) {
    updateRoom(backend, room, {
      config: {
        ...(room.config ?? {}),
        basta_deadline: new Date(Date.now() + 15_000).toISOString(),
      },
    });
  }
  // basta_answer returns void in the real schema.
  return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
}

export function rpcBastaUnfinish(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const user = tokenUser(request, backend);
  const code = String(body.p_code ?? '').trim().toUpperCase();
  const room = backend.rooms.get(code);
  if (!room) {
    return json(route, 400, { code: 'P0001', message: 'No existe la sala', details: null, hint: null });
  }
  if (room.state !== 'playing') {
    return json(route, 400, {
      code: 'P0001',
      message: 'La partida ya terminó',
      details: null,
      hint: null,
    });
  }
  const isPlayer = Boolean(user) && backend.players.some(
    (p) => p.room_code === code && p.id === user.id,
  );
  if (!isPlayer) {
    return json(route, 400, {
      code: 'P0001',
      message: 'No estás en esta sala',
      details: null,
      hint: null,
    });
  }
  if (bastaExpired(room)) {
    return json(route, 400, {
      code: 'P0001',
      message: 'El tiempo de la ronda terminó',
      details: null,
      hint: null,
    });
  }
  const existing = bastaAnswerRow(backend, code, user.id);
  if (existing) {
    const prev = { ...existing, answers: { ...existing.answers } };
    existing.finished_at = null;
    existing.updated_at = new Date().toISOString();
    backend.emit({
      table: 'basta_answers',
      type: 'UPDATE',
      record: { ...existing, answers: { ...existing.answers } },
      old_record: prev,
    });
  }
  // basta_unfinish returns void in the real schema.
  return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
}

export function rpcBastaSetScore(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const user = tokenUser(request, backend);
  const code = String(body.p_code ?? '').trim().toUpperCase();
  const room = backend.rooms.get(code);
  if (!room) {
    return json(route, 400, { code: 'P0001', message: 'No existe la sala', details: null, hint: null });
  }
  if (!user || room.host_id !== user.id) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Solo el host puede cambiar los puntos',
      details: null,
      hint: null,
    });
  }
  if (room.state !== 'result') {
    return json(route, 400, {
      code: 'P0001',
      message: 'La partida todavía no termina',
      details: null,
      hint: null,
    });
  }
  if (room.config?.basta_confirmed === true) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Los resultados ya están confirmados',
      details: null,
      hint: null,
    });
  }
  const points = body.p_points;
  if (typeof points !== 'number' || !Number.isInteger(points) || ![0, 25, 50].includes(points)) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Los puntos no son válidos',
      details: null,
      hint: null,
    });
  }
  const playerId = body.p_player;
  if (!backend.players.some((p) => p.room_code === code && p.id === playerId)) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Ese jugador no está en la sala',
      details: null,
      hint: null,
    });
  }
  const category = body.p_category;
  const categories = Array.isArray(room.config?.basta_categories)
    ? room.config.basta_categories
    : [];
  if (typeof category !== 'string' || !categories.includes(category)) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Esa categoría no existe en la partida',
      details: null,
      hint: null,
    });
  }
  const stored = bastaAnswerRow(backend, code, playerId)?.answers ?? {};
  const answer = typeof stored[category] === 'string' ? stored[category] : '';
  if (answer.trim() === '') {
    return json(route, 400, {
      code: 'P0001',
      message: 'Las respuestas vacías se quedan en 0',
      details: null,
      hint: null,
    });
  }
  const existing = bastaOverrideRow(backend, code, playerId, category);
  const now = new Date().toISOString();
  if (existing) {
    const prev = { ...existing };
    existing.points = points;
    existing.updated_at = now;
    backend.emit({ table: 'basta_score_overrides', type: 'UPDATE', record: { ...existing }, old_record: prev });
  } else {
    const row = {
      room_code: code,
      player_id: playerId,
      category,
      points,
      updated_at: now,
    };
    backend.bastaScoreOverrides.push(row);
    backend.emit({ table: 'basta_score_overrides', type: 'INSERT', record: { ...row }, old_record: {} });
  }
  // basta_set_score returns void in the real schema.
  return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
}

export function rpcBastaConfirmScores(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const user = tokenUser(request, backend);
  const code = String(body.p_code ?? '').trim().toUpperCase();
  const room = backend.rooms.get(code);
  if (!room) {
    return json(route, 400, { code: 'P0001', message: 'No existe la sala', details: null, hint: null });
  }
  if (!user || room.host_id !== user.id) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Solo el host puede confirmar los resultados',
      details: null,
      hint: null,
    });
  }
  if (room.state !== 'result') {
    return json(route, 400, {
      code: 'P0001',
      message: 'La partida todavía no termina',
      details: null,
      hint: null,
    });
  }
  updateRoom(backend, room, {
    config: {
      ...(room.config ?? {}),
      basta_confirmed: true,
    },
  });
  // basta_confirm_scores returns void in the real schema.
  return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
}

export function rpcBastaNextRound(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const user = tokenUser(request, backend);
  const code = String(body.p_code ?? '').trim().toUpperCase();
  const room = backend.rooms.get(code);
  if (!room) {
    return json(route, 400, { code: 'P0001', message: 'No existe la sala', details: null, hint: null });
  }
  if (!user || room.host_id !== user.id) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Solo el host puede iniciar otra ronda',
      details: null,
      hint: null,
    });
  }
  if (room.state !== 'result') {
    return json(route, 400, {
      code: 'P0001',
      message: 'La partida todavía no termina',
      details: null,
      hint: null,
    });
  }
  if (room.config?.basta_confirmed !== true) {
    return json(route, 400, {
      code: 'P0001',
      message: 'Primero confirma los resultados',
      details: null,
      hint: null,
    });
  }
  const {
    basta_letter: _letter,
    basta_rolled_at: _rolledAt,
    basta_deadline: _deadline,
    basta_confirmed: _confirmed,
    ...config
  } = room.config ?? {};
  updateRoom(backend, room, {
    state: 'lobby',
    started_at: null,
    config,
  });
  const removed = backend.bastaAnswers.filter((a) => a.room_code === code);
  backend.bastaAnswers = backend.bastaAnswers.filter((a) => a.room_code !== code);
  for (const answer of removed) {
    backend.emit({ table: 'basta_answers', type: 'DELETE', record: {}, old_record: answer });
  }
  const removedOverrides = backend.bastaScoreOverrides.filter((o) => o.room_code === code);
  backend.bastaScoreOverrides = backend.bastaScoreOverrides.filter((o) => o.room_code !== code);
  for (const override of removedOverrides) {
    backend.emit({ table: 'basta_score_overrides', type: 'DELETE', record: {}, old_record: override });
  }
  // basta_next_round returns void in the real schema.
  return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
}

export function rpcBastaProgress(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const code = String(body.p_code ?? '').trim().toUpperCase();
  const room = backend.rooms.get(code);
  if (!room || (room.state !== 'playing' && room.state !== 'result')) {
    return json(route, 200, []);
  }
  // Mirrors 0034: one fresh server clock sample per call, after the room lock.
  const nowMs = Date.now();
  const serverNow = new Date(nowMs).toISOString();
  if (room.state === 'playing' && bastaExpired(room, nowMs)) {
    updateRoom(backend, room, { state: 'result' });
  }
  const rows = backend.players
    .filter((p) => p.room_code === code)
    .sort((a, b) =>
      String(a.joined_at).localeCompare(String(b.joined_at)) || String(a.id).localeCompare(String(b.id)),
    )
    .map((p) => {
      const answer = bastaAnswerRow(backend, code, p.id);
      return {
        player_id: p.id,
        finished: Boolean(answer && answer.finished_at != null),
        server_now: serverNow,
      };
    });
  return json(route, 200, rows);
}

export function rpcBastaScores(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const user = tokenUser(request, backend);
  const code = String(body.p_code ?? '').trim().toUpperCase();
  const room = backend.rooms.get(code);
  if (!room || room.state !== 'result' || !user) return json(route, 200, []);
  const isPlayer = backend.players.some((p) => p.room_code === code && p.id === user.id);
  if (!isPlayer) return json(route, 200, []);

  const categories = Array.isArray(room.config?.basta_categories)
    ? room.config.basta_categories.filter((c) => typeof c === 'string')
    : [];
  const players = backend.players
    .filter((p) => p.room_code === code)
    .sort((a, b) =>
      String(a.name).localeCompare(String(b.name)) || String(a.id).localeCompare(String(b.id)),
    );
  const letter = normalizeBastaAnswer(room.config?.basta_letter ?? '');
  const cells = players.map((player) => {
    const stored = bastaAnswerRow(backend, code, player.id)?.answers ?? {};
    return categories.map((category) => {
      const answer = typeof stored[category] === 'string' ? stored[category] : '';
      const norm = normalizeBastaAnswer(answer);
      const valid = norm.length > 0 && norm[0] === letter;
      return { player, category, answer, norm, valid };
    });
  });
  const counts = new Map();
  for (const list of cells) {
    for (const cell of list) {
      if (!cell.valid) continue;
      const key = `${cell.category}\u0000${cell.norm}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const rows = [];
  for (const list of cells) {
    for (const cell of list) {
      const key = `${cell.category}\u0000${cell.norm}`;
      const auto = !cell.valid ? 0 : (counts.get(key) ?? 0) >= 2 ? 25 : 50;
      const override = bastaOverrideRow(backend, code, cell.player.id, cell.category);
      const points = cell.answer.trim() === '' ? 0 : override ? override.points : auto;
      rows.push({
        player_id: cell.player.id,
        name: cell.player.name,
        category: cell.category,
        answer: cell.answer,
        points,
        corrected: Boolean(override),
      });
    }
  }
  return json(route, 200, rows);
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
    if (rpc[1] === 'subasta_scores') return rpcSubastaScores(route, request, backend);
    if (rpc[1] === 'basta_roll') return rpcBastaRoll(route, request, backend);
    if (rpc[1] === 'basta_start') return rpcBastaStart(route, request, backend);
    if (rpc[1] === 'basta_answer') return rpcBastaAnswer(route, request, backend);
    if (rpc[1] === 'basta_unfinish') return rpcBastaUnfinish(route, request, backend);
    if (rpc[1] === 'basta_progress') return rpcBastaProgress(route, request, backend);
    if (rpc[1] === 'basta_scores') return rpcBastaScores(route, request, backend);
    if (rpc[1] === 'basta_set_score') return rpcBastaSetScore(route, request, backend);
    if (rpc[1] === 'basta_confirm_scores') return rpcBastaConfirmScores(route, request, backend);
    if (rpc[1] === 'basta_next_round') return rpcBastaNextRound(route, request, backend);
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

  for (const old of backend.hands.filter((h) => h.room_code === code)) {
    backend.hands = backend.hands.filter((h) => h !== old);
    backend.emit({ table: 'hands', type: 'DELETE', record: {}, old_record: old });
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
    result: null,
    recent_words: recent,
  };
  updateRoom(backend, room, {
    state: 'playing',
    started_at: startedAt,
    config: nextConfig,
  });
  return json(route, 200, { ok: true, round: { started_at: startedAt } });
}

function roundAction(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const code = String(body.room_code ?? '').trim().toUpperCase();
  const action = body.action;
  if (!code || !action) return json(route, 400, { error: 'room_code and action required' });
  if (action !== 'reveal') {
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
      result,
      next_screen: 'card',
    };
    updateRoom(backend, room, { config, state: 'result' });
    return json(route, 200, { ok: true });
  }
}

function functionsHandler(route, request, backend) {
  const url = new URL(request.url());
  const name = /\/functions\/v1\/([a-z0-9-]+)$/.exec(url.pathname)?.[1];
  if (request.method() === 'OPTIONS') {
    return route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' });
  }
  if (name === 'start-round') return startRound(route, request, backend);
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
