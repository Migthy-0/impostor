import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_PLAYERS,
  LIVE_WINDOW_MS,
  initialsFor,
  isRoomLive,
  buildRoomTickets,
  roomListSignature,
  fetchLiveRooms,
  demoTickets,
} from '../src/shared/rooms-list.js';
import { PLAYER_COLORS } from '../src/shared/avatar.js';

// ---- helpers ---------------------------------------------------------------

const NOW = Date.parse('2026-06-01T12:00:00.000Z');
const ago = (ms) => new Date(NOW - ms).toISOString();
const MIN = 60 * 1000;

const room = (id, overrides = {}) => ({
  id,
  state: 'lobby',
  config: { game: 'impostor' },
  last_seen: ago(60 * 1000),
  created_at: ago(5 * MIN),
  ...overrides,
});

const player = (id, name, joinedAt, extra = {}) => ({
  room_code: 'ROOM',
  id,
  name,
  joined_at: joinedAt,
  avatar: null,
  ...extra,
});

/** Fake supabase matching the subset of the query builder rooms-list uses. */
function makeSupabase({ rooms = [], players = [], roomsError = null, playersError = null } = {}) {
  const calls = [];
  const compare = (row, [op, col, val]) => {
    const cell = row[col];
    if (op === 'eq') return cell === val;
    if (op === 'gt') return new Date(cell).getTime() > new Date(val).getTime();
    if (op === 'in') return val.includes(cell);
    return true;
  };
  const client = {
    calls,
    from(table) {
      const q = { table, select: null, filters: [], orders: [], limit: null };
      const resolve = async () => {
        calls.push({ table, select: q.select, filters: q.filters, orders: q.orders, limit: q.limit });
        if (table === 'rooms') {
          if (roomsError) return { data: null, error: roomsError };
          let rows = rooms.filter((r) => q.filters.every((f) => compare(r, f)));
          if (q.limit != null) rows = rows.slice(0, q.limit);
          return { data: rows, error: null };
        }
        if (table === 'players') {
          if (playersError) return { data: null, error: playersError };
          let rows = players.filter((r) => q.filters.every((f) => compare(r, f)));
          for (const [col, opts] of [...q.orders].reverse()) {
            const dir = opts?.ascending === false ? -1 : 1;
            rows.sort((a, b) => (a[col] < b[col] ? -1 : a[col] > b[col] ? 1 : 0) * dir);
          }
          return { data: rows, error: null };
        }
        return { data: null, error: null };
      };
      const builder = {
        select(cols) { q.select = cols; return builder; },
        eq(col, val) { q.filters.push(['eq', col, val]); return builder; },
        gt(col, val) { q.filters.push(['gt', col, val]); return builder; },
        in(col, vals) { q.filters.push(['in', col, vals]); return builder; },
        order(col, opts) { q.orders.push([col, opts]); return builder; },
        limit(n) { q.limit = n; return builder; },
        then(onFulfilled, onRejected) { return resolve().then(onFulfilled, onRejected); },
      };
      return builder;
    },
  };
  return client;
}

// ---- avatar initials fallback ---------------------------------------------

test('initialsFor: two-letter fallback for a single name, initials for two names', () => {
  assert.equal(initialsFor('Mari'), 'Ma');
  assert.equal(initialsFor('al'), 'Al');
  assert.equal(initialsFor('Chuy'), 'Ch');
  assert.equal(initialsFor('Ana María'), 'AM');
  assert.equal(initialsFor('  José  '), 'Jo');
  assert.equal(initialsFor('A'), 'A');
  assert.equal(initialsFor(''), '?');
  assert.equal(initialsFor(null), '?');
});

// ---- pure mapping rules ----------------------------------------------------

test('a live lobby room maps to an open ticket with the earliest joined_at as host', () => {
  const playersByRoom = new Map([
    [
      'ROOM',
      [
        player('p-late', 'Zoe', ago(30 * 1000)), // listed first, joined later
        player('p-host', 'Mari', ago(5 * MIN), { avatar: 'cat' }),
        player('p-mid', 'Ana', ago(2 * MIN)),
      ],
    ],
  ]);
  const [ticket] = buildRoomTickets({
    rooms: [room('ROOM')],
    playersByRoom,
    now: NOW,
    game: 'impostor',
  });
  assert.equal(ticket.state, 'open');
  assert.equal(ticket.status, 'lobby');
  assert.equal(ticket.stateLabel, 'En lobby');
  assert.equal(ticket.stubText, null);
  assert.equal(ticket.reason, null);
  assert.equal(ticket.count, 3);
  assert.equal(ticket.max, MAX_PLAYERS);
  assert.equal(ticket.game, 'impostor');
  assert.equal(ticket.gameLabel, 'Impostor');
  assert.equal(ticket.host.id, 'p-host');
  assert.equal(ticket.host.name, 'Mari');
  assert.equal(ticket.host.initials, 'Ma');
  assert.equal(ticket.host.color, PLAYER_COLORS[
    // same pure hash the avatar module uses
    (() => {
      let h = 0x811c9dc5;
      for (const ch of 'p-host') { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193); }
      return (h >>> 0) % PLAYER_COLORS.length;
    })()
  ]);
  assert.deepEqual(
    ticket.players.map((p) => [p.name, p.initials]),
    [['Mari', 'Ma'], ['Ana', 'An'], ['Zoe', 'Zo']],
  );
  assert.equal(ticket.players[0].avatar, 'cat');
  assert.equal(ticket.players[1].avatar, null);
});

test('a room that already started maps to a locked ticket ("Jugando")', () => {
  const [ticket] = buildRoomTickets({
    rooms: [room('PLAY', { state: 'playing' })],
    playersByRoom: new Map([['PLAY', [player('p1', 'Ale', ago(MIN))]]]),
    now: NOW,
    game: 'impostor',
  });
  assert.equal(ticket.state, 'locked');
  assert.equal(ticket.status, 'playing');
  assert.equal(ticket.stateLabel, 'Jugando');
  assert.equal(ticket.stubText, 'En partida');
  assert.equal(ticket.reason, 'jugando');
});

test('a lobby room with >= MAX_PLAYERS players maps to a locked ticket ("Llena")', () => {
  const many = Array.from({ length: 10 }, (_, i) =>
    player(`p${i}`, `Jugador${i}`, ago((20 - i) * 1000)),
  );
  const [ticket] = buildRoomTickets({
    rooms: [room('FULL')],
    playersByRoom: new Map([['FULL', many]]),
    now: NOW,
    game: 'impostor',
  });
  assert.equal(ticket.count, 10);
  assert.equal(ticket.state, 'locked');
  assert.equal(ticket.status, 'full');
  assert.equal(ticket.stateLabel, 'Llena');
  assert.equal(ticket.stubText, 'Llena');
  assert.equal(ticket.reason, 'llena');
  // Host is still the earliest joined_at.
  assert.equal(ticket.host.name, 'Jugador0');
});

test('a playing room with 10 players is locked as playing (state wins over capacity)', () => {
  const many = Array.from({ length: 10 }, (_, i) => player(`p${i}`, `J${i}`, ago(i * 1000)));
  const [ticket] = buildRoomTickets({
    rooms: [room('BOTH', { state: 'playing' })],
    playersByRoom: new Map([['BOTH', many]]),
    now: NOW,
  });
  assert.equal(ticket.state, 'locked');
  assert.equal(ticket.status, 'playing');
  assert.equal(ticket.stateLabel, 'Jugando');
});

test('a room with no players still renders a ticket with a safe fallback host', () => {
  const [ticket] = buildRoomTickets({
    rooms: [room('EMPTY')],
    playersByRoom: new Map(),
    now: NOW,
  });
  assert.equal(ticket.count, 0);
  assert.equal(ticket.state, 'open');
  assert.equal(ticket.host.name, 'Sin jugadores');
  assert.equal(ticket.host.initials, '?');
});

// ---- stale window + game filter -------------------------------------------

test('stale rooms are excluded by last_seen (10 minute window, boundary excluded)', () => {
  assert.equal(isRoomLive(room('fresh', { last_seen: ago(LIVE_WINDOW_MS - 1) }), NOW), true);
  assert.equal(isRoomLive(room('edge', { last_seen: ago(LIVE_WINDOW_MS) }), NOW), false);
  assert.equal(isRoomLive(room('stale', { last_seen: ago(LIVE_WINDOW_MS + 1) }), NOW), false);
  assert.equal(isRoomLive(room('none', { last_seen: null }), NOW), false);

  const tickets = buildRoomTickets({
    rooms: [
      room('FRESH', { last_seen: ago(2 * MIN) }),
      room('STALE', { last_seen: ago(11 * MIN) }),
      room('NONE', { last_seen: null }),
    ],
    playersByRoom: new Map(),
    now: NOW,
  });
  assert.deepEqual(tickets.map((t) => t.id), ['FRESH']);
});

test('only rooms of the requested game are listed; missing config.game means impostor', () => {
  const tickets = buildRoomTickets({
    rooms: [
      room('IMPO', { config: {} }),
      room('SUBA', { config: { game: 'subasta' } }),
      room('IMPO2', { config: { game: 'impostor' } }),
    ],
    playersByRoom: new Map(),
    now: NOW,
    game: 'subasta',
  });
  assert.deepEqual(tickets.map((t) => t.id), ['SUBA']);
  assert.equal(tickets[0].gameLabel, 'Subasta');
  assert.deepEqual(
    buildRoomTickets({
      rooms: [room('IMPO', { config: {} }), room('SUBA', { config: { game: 'subasta' } })],
      playersByRoom: new Map(),
      now: NOW,
      game: 'impostor',
    }).map((t) => t.id),
    ['IMPO'],
  );
});

// ---- ordering + signature --------------------------------------------------

test('ordering: open tickets first, then locked; each group freshest last_seen first, id tiebreak', () => {
  const tickets = buildRoomTickets({
    rooms: [
      room('LOCK2', { state: 'playing', last_seen: ago(1 * MIN) }),
      room('OPEN2', { last_seen: ago(1 * MIN) }),
      room('LOCK1', { state: 'playing', last_seen: ago(5 * MIN) }),
      room('OPEN1', { last_seen: ago(5 * MIN) }),
      room('OPEN1B', { last_seen: ago(5 * MIN) }),
    ],
    playersByRoom: new Map(),
    now: NOW,
  });
  assert.deepEqual(tickets.map((t) => t.id), ['OPEN2', 'OPEN1', 'OPEN1B', 'LOCK2', 'LOCK1']);
  assert.deepEqual(
    tickets.map((t) => t.state),
    ['open', 'open', 'open', 'locked', 'locked'],
  );
});

test('roomListSignature is stable across heartbeats and changes when players or state change', () => {
  const baseTickets = () =>
    buildRoomTickets({
      rooms: [room('A', { last_seen: ago(2 * MIN) })],
      playersByRoom: new Map([['A', [player('p1', 'Mari', ago(3 * MIN))]]]),
      now: NOW,
    });
  const first = baseTickets();
  const heartbeat = buildRoomTickets({
    rooms: [room('A', { last_seen: ago(1 * MIN) })],
    playersByRoom: new Map([['A', [player('p1', 'Mari', ago(3 * MIN))]]]),
    now: NOW,
  });
  assert.equal(roomListSignature(first), roomListSignature(heartbeat), 'last_seen change must not re-render');

  const joined = buildRoomTickets({
    rooms: [room('A', { last_seen: ago(1 * MIN) })],
    playersByRoom: new Map([
      ['A', [player('p1', 'Mari', ago(3 * MIN)), player('p2', 'Ana', ago(1 * MIN))]],
    ]),
    now: NOW,
  });
  assert.notEqual(roomListSignature(first), roomListSignature(joined), 'a new player must change the signature');

  const started = buildRoomTickets({
    rooms: [room('A', { state: 'playing' })],
    playersByRoom: new Map([['A', [player('p1', 'Mari', ago(3 * MIN))]]]),
    now: NOW,
  });
  assert.notEqual(roomListSignature(first), roomListSignature(started), 'state change must change the signature');
  assert.equal(roomListSignature([]), roomListSignature([]));
});

// ---- Supabase query --------------------------------------------------------

test('fetchLiveRooms queries fresh public rooms (lobby AND playing), orders players by joined_at, and maps tickets', async () => {
  const client = makeSupabase({
    rooms: [
      { ...room('OPEN', { last_seen: ago(1 * MIN) }), is_public: true },
      { ...room('PLAY', { state: 'playing', last_seen: ago(2 * MIN) }), is_public: true },
      { ...room('OTHER', { config: { game: 'subasta' }, last_seen: ago(3 * MIN) }), is_public: true },
      { ...room('STALE', { last_seen: ago(30 * MIN) }), is_public: true },
    ],
    players: [
      { ...player('p2', 'Ana', ago(2 * MIN)), room_code: 'OPEN' },
      { ...player('p1', 'Mari', ago(6 * MIN)), room_code: 'OPEN' },
      { ...player('p3', 'Ale', ago(4 * MIN)), room_code: 'PLAY' },
    ],
  });
  const tickets = await fetchLiveRooms(client, { game: 'impostor', now: NOW });

  const roomsCall = client.calls.find((c) => c.table === 'rooms');
  assert.ok(roomsCall, 'rooms query not run');
  assert.match(roomsCall.select, /config/);
  assert.ok(roomsCall.select.includes('last_seen'));
  assert.deepEqual(
    roomsCall.filters.find((f) => f[1] === 'is_public'),
    ['eq', 'is_public', true],
  );
  assert.deepEqual(
    roomsCall.filters.find((f) => f[1] === 'last_seen'),
    ['gt', 'last_seen', new Date(NOW - LIVE_WINDOW_MS).toISOString()],
  );
  assert.equal(
    roomsCall.filters.some((f) => f[1] === 'state'),
    false,
    'playing rooms must not be filtered out anymore',
  );
  assert.deepEqual(roomsCall.orders[0], ['last_seen', { ascending: false }]);
  assert.equal(roomsCall.limit, 20);

  const playersCall = client.calls.find((c) => c.table === 'players');
  assert.ok(playersCall, 'players query not run');
  assert.match(playersCall.select, /joined_at/);
  assert.match(playersCall.select, /avatar/, 'players query must load the chosen icon');
  assert.deepEqual(
    playersCall.filters.find((f) => f[0] === 'in'),
    ['in', 'room_code', ['OPEN', 'PLAY', 'OTHER']],
  );
  assert.deepEqual(playersCall.orders[0], ['joined_at', { ascending: true }]);

  assert.deepEqual(tickets.map((t) => t.id), ['OPEN', 'PLAY']);
  assert.equal(tickets[0].host.name, 'Mari');
  assert.equal(tickets[0].state, 'open');
  assert.equal(tickets[1].state, 'locked');
  assert.equal(tickets[1].status, 'playing');
});

test('fetchLiveRooms returns [] without querying players when there are no rooms', async () => {
  const client = makeSupabase({ rooms: [] });
  const tickets = await fetchLiveRooms(client, { game: 'impostor', now: NOW });
  assert.deepEqual(tickets, []);
  assert.equal(client.calls.filter((c) => c.table === 'players').length, 0);
});

test('fetchLiveRooms throws when either query reports an error', async () => {
  await assert.rejects(
    () => fetchLiveRooms(makeSupabase({ roomsError: new Error('rooms down') }), { now: NOW }),
    /rooms down/,
  );
  await assert.rejects(
    () =>
      fetchLiveRooms(
        makeSupabase({
          rooms: [{ ...room('OK'), is_public: true }],
          playersError: new Error('players down'),
        }),
        { now: NOW },
      ),
    /players down/,
  );
});

// ---- dev demo data ---------------------------------------------------------

test('demoTickets provides one open lobby, one playing and one full ticket for the game', () => {
  for (const game of ['impostor', 'subasta', 'basta']) {
    const tickets = demoTickets(game, NOW);
    assert.equal(tickets.length, 3);
    assert.ok(tickets.every((t) => t.game === game));
    assert.ok(tickets.some((t) => t.state === 'open' && t.status === 'lobby'));
    assert.ok(tickets.some((t) => t.state === 'locked' && t.status === 'playing'));
    assert.ok(tickets.some((t) => t.state === 'locked' && t.status === 'full' && t.count >= MAX_PLAYERS));
    assert.equal(tickets[0].state, 'open', 'open ticket listed first');
  }
});

test('cartelera ticket copy never mentions código or IA', () => {
  for (const game of ['impostor', 'subasta', 'basta']) {
    for (const ticket of demoTickets(game, NOW)) {
      const copy = [ticket.gameLabel, ticket.stateLabel, ticket.stubText ?? '', ticket.host.name].join(' ');
      assert.doesNotMatch(copy, /código/i);
      assert.doesNotMatch(copy, /\bIA\b/);
    }
  }
});

// ---- global mixed list (S5 / T4) ------------------------------------------

test('buildRoomTickets without game mixes impostor and subasta rooms and keeps open-first freshness ordering across games', () => {
  const tickets = buildRoomTickets({
    rooms: [
      room('IMPO_LOCK', { config: { game: 'impostor' }, state: 'playing', last_seen: ago(1 * MIN) }),
      room('SUBA_OPEN', { config: { game: 'subasta' }, last_seen: ago(1 * MIN) }),
      room('IMPO_OPEN', { config: { game: 'impostor' }, last_seen: ago(2 * MIN) }),
      room('SUBA_LOCK', { config: { game: 'subasta' }, state: 'playing', last_seen: ago(3 * MIN) }),
    ],
    playersByRoom: new Map(),
    now: NOW,
  });
  assert.deepEqual(tickets.map((t) => t.id), ['SUBA_OPEN', 'IMPO_OPEN', 'IMPO_LOCK', 'SUBA_LOCK']);
  assert.deepEqual(tickets.map((t) => t.game), ['subasta', 'impostor', 'impostor', 'subasta']);
  assert.deepEqual(tickets.map((t) => t.gameLabel), ['Subasta', 'Impostor', 'Impostor', 'Subasta']);
});

test('fetchLiveRooms without a game reads every fresh public room once (mixed impostor/subasta) and still allows per-game filtering', async () => {
  const client = makeSupabase({
    rooms: [
      { ...room('IMPO', { config: { game: 'impostor' }, last_seen: ago(1 * MIN) }), is_public: true },
      { ...room('SUBA', { config: { game: 'subasta' }, last_seen: ago(2 * MIN) }), is_public: true },
      { ...room('STALE', { last_seen: ago(30 * MIN) }), is_public: true },
    ],
    players: [
      { ...player('p2', 'Ana', ago(2 * MIN)), room_code: 'IMPO' },
      { ...player('p1', 'Mari', ago(6 * MIN)), room_code: 'IMPO' },
      { ...player('p3', 'Chuy', ago(4 * MIN)), room_code: 'SUBA' },
    ],
  });

  const mixed = await fetchLiveRooms(client, { now: NOW });
  assert.deepEqual(mixed.map((t) => t.id), ['IMPO', 'SUBA']);
  assert.deepEqual(mixed.map((t) => t.gameLabel), ['Impostor', 'Subasta']);
  assert.equal(mixed.find((t) => t.id === 'SUBA').host.name, 'Chuy');

  const roomsCall = client.calls.find((c) => c.table === 'rooms');
  assert.deepEqual(
    roomsCall.filters.find((f) => f[1] === 'is_public'),
    ['eq', 'is_public', true],
  );
  assert.equal(roomsCall.filters.some((f) => f[1] === 'state'), false);
  const playersCall = client.calls.find((c) => c.table === 'players');
  assert.deepEqual(
    playersCall.filters.find((f) => f[0] === 'in'),
    ['in', 'room_code', ['IMPO', 'SUBA']],
  );

  // Existing per-game cartelera stays available through the same read.
  const onlySubasta = await fetchLiveRooms(makeSupabase({
    rooms: client.calls.length ? [
      { ...room('IMPO', { config: { game: 'impostor' } }), is_public: true },
      { ...room('SUBA', { config: { game: 'subasta' } }), is_public: true },
    ] : [],
  }), { game: 'subasta', now: NOW });
  assert.deepEqual(onlySubasta.map((t) => t.id), ['SUBA']);
});

test('demoTickets("all") mixes Impostor, Subasta and Basta with unique room ids while per-game demos stay unchanged', () => {
  const mixed = demoTickets('all', NOW);
  assert.ok(mixed.some((t) => t.game === 'impostor'), 'missing impostor demo rooms');
  assert.ok(mixed.some((t) => t.game === 'subasta'), 'missing subasta demo rooms');
  assert.ok(mixed.some((t) => t.game === 'basta'), 'missing basta demo rooms');
  assert.equal(new Set(mixed.map((t) => t.id)).size, mixed.length, 'demo room ids must be unique');
  assert.ok(mixed.some((t) => t.game === 'subasta' && t.state === 'open' && t.status === 'lobby'));
  assert.ok(mixed.some((t) => t.game === 'subasta' && t.state === 'locked' && t.status === 'playing'));
  assert.ok(mixed.some((t) => t.game === 'subasta' && t.state === 'locked' && t.status === 'full'));
  assert.equal(mixed[0].state, 'open', 'open rooms stay first');
  assert.equal(mixed.at(-1).state, 'locked', 'locked rooms stay last');

  for (const game of ['impostor', 'subasta', 'basta']) {
    const perGame = demoTickets(game, NOW);
    assert.equal(perGame.length, 3);
    assert.ok(perGame.every((t) => t.game === game));
  }
});
