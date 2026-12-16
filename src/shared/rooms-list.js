/**
 * The open-rooms cartelera: pure mapping from Supabase rows to tickets, plus
 * the read-only query that feeds it.
 *
 * DOM-free on purpose: the home screen renders the tickets, tests exercise the
 * rules (open/playing/full, host, stale window, ordering, signature) in Node
 * with a fake supabase client.
 */
import { colorFor } from './avatar.js';
import { normalizeAvatar } from './avatars.js';

/** UI cap advertised on the entry screen. The database does not enforce it yet. */
export const MAX_PLAYERS = 10;
/** Host heartbeat tolerance: a room whose last_seen is older is abandoned. */
export const LIVE_WINDOW_MS = 10 * 60 * 1000;
export const ROOM_LIST_LIMIT = 20;

export const GAME_LABELS = {
  impostor: 'Impostor',
  subasta: 'Subasta',
  basta: 'Basta',
};

export function gameOfRoom(room) {
  return room?.config?.game ?? 'impostor';
}

function capitalize(word) {
  if (!word) return '';
  return word[0].toLocaleUpperCase('es') + word.slice(1).toLocaleLowerCase('es');
}

/**
 * Two-character avatar fallback for a player without a gallery icon: initials
 * for a two-word name ("Ana María" → "AM"), first two letters otherwise
 * ("Mari" → "Ma"). Empty names keep a visible placeholder.
 */
export function initialsFor(name) {
  const clean = String(name ?? '').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return ([...parts[0]][0] + [...parts[1]][0]).toLocaleUpperCase('es');
  }
  return capitalize([...clean].slice(0, 2).join(''));
}

/** A room is listed only while its host heartbeat is inside the window. */
export function isRoomLive(room, now = Date.now(), windowMs = LIVE_WINDOW_MS) {
  const seen = Date.parse(room?.last_seen ?? '');
  return Number.isFinite(seen) && seen > now - windowMs;
}

function joinedAtTime(player) {
  const t = Date.parse(player?.joined_at ?? '');
  return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
}

function playerTicket(player) {
  const name = String(player?.name ?? '').trim();
  return {
    id: player?.id ?? '',
    name,
    initials: initialsFor(name),
    avatar: normalizeAvatar(player?.avatar),
    color: colorFor(player?.id ?? ''),
  };
}

function ticketForRoom(room, players, now, windowMs) {
  if (!room || !isRoomLive(room, now, windowMs)) return null;

  const ordered = [...(players ?? [])].sort((a, b) => joinedAtTime(a) - joinedAtTime(b));
  const ticketsPlayers = ordered.map(playerTicket);
  const host = ticketsPlayers[0] ?? null;
  const count = ticketsPlayers.length;

  // A room already in play is locked as "Jugando" even when it is also full:
  // the visible reason answers "why can't I enter?" with what is happening.
  let status = 'lobby';
  if (room.state !== 'lobby') status = 'playing';
  else if (count >= MAX_PLAYERS) status = 'full';

  const state = status === 'lobby' ? 'open' : 'locked';
  const stateLabel = status === 'playing' ? 'Jugando' : status === 'full' ? 'Llena' : 'En lobby';
  const stubText = status === 'playing' ? 'En partida' : status === 'full' ? 'Llena' : null;
  const reason = status === 'playing' ? 'jugando' : status === 'full' ? 'llena' : null;
  const game = gameOfRoom(room);

  return {
    id: room.id,
    game,
    gameLabel: GAME_LABELS[game] ?? 'Impostor',
    state,
    status,
    stateLabel,
    stubText,
    reason,
    host: host ?? {
      id: '',
      name: 'Sin jugadores',
      initials: '?',
      avatar: null,
      color: colorFor(''),
    },
    players: ticketsPlayers,
    count,
    max: MAX_PLAYERS,
    lastSeen: room.last_seen ?? null,
    createdAt: room.created_at ?? null,
  };
}

/**
 * Map raw rooms + players to the ordered ticket list.
 *
 * @param {object} opts
 * @param {Array} [opts.rooms]
 * @param {Map<string, Array>|Record<string, Array>} [opts.playersByRoom]
 * @param {number} [opts.now]
 * @param {number} [opts.windowMs]
 * @param {string} [opts.game] only rooms of this game (missing config.game = impostor)
 */
export function buildRoomTickets({
  rooms = [],
  playersByRoom = new Map(),
  now = Date.now(),
  windowMs = LIVE_WINDOW_MS,
  game,
} = {}) {
  const playersFor = (id) =>
    playersByRoom instanceof Map ? (playersByRoom.get(id) ?? []) : (playersByRoom?.[id] ?? []);

  const tickets = [];
  for (const room of rooms ?? []) {
    if (game && gameOfRoom(room) !== game) continue;
    const ticket = ticketForRoom(room, playersFor(room?.id), now, windowMs);
    if (ticket) tickets.push(ticket);
  }

  const seen = (t) => {
    const t0 = Date.parse(t.lastSeen ?? '');
    return Number.isFinite(t0) ? t0 : 0;
  };
  tickets.sort((a, b) => {
    const rank = (a.state === 'open' ? 0 : 1) - (b.state === 'open' ? 0 : 1);
    if (rank !== 0) return rank;
    const fresh = seen(b) - seen(a);
    if (fresh !== 0) return fresh;
    return String(a.id).localeCompare(String(b.id));
  });
  return tickets;
}

/**
 * Stable diff key for the poll: ignores last_seen heartbeats so a quiet room
 * does not repaint (and re-animate) on every fallback poll, but changes when the room
 * starts, fills up, or a player joins/leaves/renames.
 */
export function roomListSignature(tickets = []) {
  return JSON.stringify(
    (tickets ?? []).map((t) => [
      t.id,
      t.game,
      t.state,
      t.status,
      t.count,
      t.host?.id ?? '',
      t.host?.name ?? '',
      (t.players ?? []).map((p) => [p.id, p.name, p.avatar ?? null]),
    ]),
  );
}

/**
 * Read the live public rooms: fresh host heartbeat, lobby or already playing,
 * plus their players ordered by joined_at (the first one is the host). Omit
 * `game` for the global mixed list; pass it to keep a per-game cartelera.
 * Read-only; throws on query errors so the caller can show the error state.
 */
export async function fetchLiveRooms(
  supabase,
  { game, now = Date.now(), windowMs = LIVE_WINDOW_MS, limit = ROOM_LIST_LIMIT } = {},
) {
  const fresh = new Date(now - windowMs).toISOString();
  const { data: rooms, error } = await supabase
    .from('rooms')
    .select('id, state, config, last_seen, created_at')
    .eq('is_public', true)
    .gt('last_seen', fresh)
    .order('last_seen', { ascending: false })
    .limit(limit);
  if (error) throw error;

  const liveRooms = (rooms ?? []).filter((r) => isRoomLive(r, now, windowMs));
  if (!liveRooms.length) return [];

  const codes = liveRooms.map((r) => r.id);
  const { data: players, error: playersError } = await supabase
    .from('players')
    .select('room_code, id, name, avatar, joined_at')
    .in('room_code', codes)
    .order('joined_at', { ascending: true });
  if (playersError) throw playersError;

  const byRoom = new Map();
  for (const p of players ?? []) {
    if (!byRoom.has(p.room_code)) byRoom.set(p.room_code, []);
    byRoom.get(p.room_code).push(p);
  }

  return buildRoomTickets({ rooms: liveRooms, playersByRoom: byRoom, now, windowMs, game });
}

/**
 * Dev-only (?demo=rooms) sample rooms: one open lobby, one playing and one
 * full, built through the same mapping so the demo exercises the real rules.
 */
export function demoTickets(game = 'impostor', now = Date.now()) {
  const isoAgo = (minutes) => new Date(now - minutes * 60 * 1000).toISOString();
  const names = [
    'Mari', 'Ana', 'Luis', 'Chuy', 'Pau', 'Dani', 'Sofi', 'Beto', 'Leo', 'Ema',
    'Ale', 'Rita', 'Toño', 'Vero', 'Noe',
  ];
  const makePlayers = (roomCode, count, baseMinutes, offset = 0) =>
    Array.from({ length: count }, (_, i) => ({
      room_code: roomCode,
      id: `${roomCode}-${i}`,
      name: names[offset + i],
      avatar: null,
      joined_at: isoAgo(baseMinutes - i * 0.01),
    }));

  const gameSet = (roomGame, { codes, offsets, minuteShift = 0 }) => {
    const [openCode, playCode, fullCode] = codes;
    const rooms = [
      {
        id: openCode,
        state: 'lobby',
        config: { game: roomGame },
        last_seen: isoAgo(0.5 + minuteShift),
        created_at: isoAgo(4 + minuteShift),
        is_public: true,
      },
      {
        id: playCode,
        state: 'playing',
        config: { game: roomGame },
        last_seen: isoAgo(1.5 + minuteShift),
        created_at: isoAgo(6 + minuteShift),
        is_public: true,
      },
      {
        id: fullCode,
        state: 'lobby',
        config: { game: roomGame },
        last_seen: isoAgo(2.5 + minuteShift),
        created_at: isoAgo(8 + minuteShift),
        is_public: true,
      },
    ];
    const byRoom = new Map([
      [openCode, makePlayers(openCode, 4, 4 + minuteShift, offsets[0])],
      [playCode, makePlayers(playCode, 6, 6 + minuteShift, offsets[1])],
      [fullCode, makePlayers(fullCode, MAX_PLAYERS, 8 + minuteShift, offsets[2])],
    ]);
    return { rooms, byRoom };
  };

  if (game === 'all') {
    const impostor = gameSet('impostor', { codes: ['D3MO', 'PL4Y', 'F1LL'], offsets: [0, 10, 5] });
    const subasta = gameSet('subasta', {
      codes: ['S3MO', 'SL4Y', 'SF1LL'],
      offsets: [3, 9, 4],
      minuteShift: 0.25,
    });
    const basta = gameSet('basta', {
      codes: ['B4ST', 'BL4Y', 'BF1LL'],
      offsets: [5, 11, 6],
      minuteShift: 0.5,
    });
    return buildRoomTickets({
      rooms: [...impostor.rooms, ...subasta.rooms, ...basta.rooms],
      playersByRoom: new Map([
        ...impostor.byRoom,
        ...subasta.byRoom,
        ...basta.byRoom,
      ]),
      now,
    });
  }

  const set = gameSet(game, { codes: ['D3MO', 'PL4Y', 'F1LL'], offsets: [0, 10, 5] });
  return buildRoomTickets({ rooms: set.rooms, playersByRoom: set.byRoom, now, game });
}
