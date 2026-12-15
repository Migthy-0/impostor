/**
 * In-memory Supabase fake + denied-by-default networking for the e2e suite.
 *
 * The real client is built with `VITE_SUPABASE_URL` baked in from `.env`, which
 * these tests never read. They intercept by path instead (/auth/v1, /rest/v1,
 * /realtime/v1/websocket) and abort every other request that does not point at
 * the local dev server. Nothing leaves the machine: no live Supabase HTTP and
 * no live Supabase WebSocket.
 *
 * `installSafeNetwork(context, { backend, allowOrigin })`:
 *   - always installs the deny-by-default guard (HTTP + WebSocket) and returns
 *     `{ blocked }`, a list of any external request it had to abort (a test can
 *     assert it stays empty — a leaked Supabase call would show up there);
 *   - when a `backend` is passed, also fakes auth, PostgREST (rooms/players +
 *     join_room) and the Phoenix realtime channel, so several browser contexts
 *     can share one room like real phones on one Supabase project.
 */

const GALLERY = new Set([
  'cat', 'dog', 'rabbit', 'ghost', 'skull', 'crown', 'flame', 'star',
  'heart', 'rocket', 'gamepad-2', 'music', 'pizza', 'cherry', 'zap', 'moon',
]);

/** Shared in-memory database + auth + realtime registry. */
export function createFakeSupabaseBackend() {
  const backend = {
    rooms: new Map(), // id -> room row
    players: [], // [{ room_code, id, name, avatar, joined_at }]
    tokens: new Map(), // access token -> user id
    users: new Map(), // user id -> user object
    connections: new Set(), // realtime connections
    seq: 1,

    reset() {
      this.rooms.clear();
      this.players.length = 0;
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
      for (const conn of this.connections) {
        for (const sub of conn.subs) {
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
          conn.send(JSON.stringify([conn.joinRef, null, conn.topic, 'postgres_changes', { ids: [sub.id], data }]));
        }
      }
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
    const auth = request.headers()['authorization'] ?? '';
    const token = auth.replace(/^Bearer\s+/i, '');
    const user = backend.userForToken(token);
    if (user) return json(route, 200, user);
    return json(route, 401, { message: 'invalid_token' });
  }
  return json(route, 400, { message: 'unsupported auth request' });
}

function restGet(route, request, backend, table, params, isObject) {
  const rows = table === 'rooms' ? [...backend.rooms.values()] : [...backend.players];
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

function restInsert(route, request, backend, table) {
  const body = JSON.parse(request.postData() || '{}');
  if (table === 'rooms') {
    if (backend.rooms.has(body.id)) {
      return json(route, 409, {
        code: '23505',
        message: 'duplicate key value violates unique constraint "rooms_pkey"',
        details: null,
        hint: null,
      });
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
    return json(route, 201, room);
  }
  if (table === 'players') {
    const player = {
      room_code: body.room_code,
      id: body.id,
      name: body.name,
      avatar: GALLERY.has(body.avatar) ? body.avatar : null,
      joined_at: body.joined_at ?? new Date().toISOString(),
    };
    backend.players.push(player);
    backend.emit({ table: 'players', type: 'INSERT', record: player, old_record: {} });
    return json(route, 201, player);
  }
  return json(route, 404, { message: 'unknown table' });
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
      backend.emit({ table: 'rooms', type: 'UPDATE', record: room, old_record: prev });
    }
  } else if (table === 'players') {
    for (const player of applyFilters([...backend.players], params)) {
      const prev = { ...player };
      Object.assign(player, body);
      updated.push(player);
      backend.emit({ table: 'players', type: 'UPDATE', record: player, old_record: prev });
    }
  }
  return json(route, 200, updated);
}

function restDelete(route, request, backend, table, params) {
  const deleted = [];
  if (table === 'rooms') {
    for (const room of applyFilters([...backend.rooms.values()], params)) {
      backend.rooms.delete(room.id);
      const players = backend.players.filter((p) => p.room_code === room.id);
      backend.players = backend.players.filter((p) => p.room_code !== room.id);
      for (const player of players) {
        backend.emit({ table: 'players', type: 'DELETE', record: {}, old_record: player });
      }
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
  }
  return json(route, 200, deleted);
}

function rpcJoinRoom(route, request, backend) {
  const body = JSON.parse(request.postData() || '{}');
  const auth = request.headers()['authorization'] ?? '';
  const user = backend.userForToken(auth.replace(/^Bearer\s+/i, ''));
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
    existing.name = name;
    existing.avatar = avatar ?? existing.avatar;
    backend.emit({ table: 'players', type: 'UPDATE', record: { ...existing }, old_record: { ...existing } });
  } else {
    const player = { room_code: code, id: playerId, name, avatar, joined_at: new Date().toISOString() };
    backend.players.push(player);
    backend.emit({ table: 'players', type: 'INSERT', record: player, old_record: {} });
  }
  // join_room returns void in the real schema.
  return route.fulfill({ status: 200, contentType: 'application/json', body: '' });
}

function restHandler(route, request, backend) {
  const url = new URL(request.url());
  const method = request.method();
  const rpc = /\/rest\/v1\/rpc\/([a-z_0-9]+)$/.exec(url.pathname);
  if (rpc) {
    if (rpc[1] === 'join_room') return rpcJoinRoom(route, request, backend);
    return json(route, 400, { code: 'P0001', message: `unknown rpc ${rpc[1]}`, details: null, hint: null });
  }

  const table = /\/rest\/v1\/([a-z_0-9]+)$/.exec(url.pathname)?.[1];
  if (!table) return json(route, 404, { message: 'no table' });

  const isObject = (request.headers()['accept'] ?? '').includes('application/vnd.pgrst.object+json');
  if (method === 'GET') return restGet(route, request, backend, table, url.searchParams, isObject);
  if (method === 'POST') return restInsert(route, request, backend, table);
  if (method === 'PATCH') return restUpdate(route, request, backend, table, url.searchParams);
  if (method === 'DELETE') return restDelete(route, request, backend, table, url.searchParams);
  return json(route, 405, { message: 'method not allowed' });
}

function realtimeHandler(ws, backend) {
  const conn = { ws, topic: null, joinRef: null, subs: [], closed: false };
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
      conn.topic = topic;
      conn.joinRef = ref;
      const postgres = payload?.config?.postgres_changes ?? [];
      conn.subs = postgres.map((f) => ({
        id: backend.seq++,
        event: f.event,
        schema: f.schema,
        table: f.table,
        filter: f.filter,
      }));
      ws.send(JSON.stringify([
        joinRef,
        ref,
        topic,
        'phx_reply',
        {
          status: 'ok',
          response: {
            postgres_changes: conn.subs.map((s) => ({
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
        conn.closed = true;
        backend.connections.delete(conn);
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
