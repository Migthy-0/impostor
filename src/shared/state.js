import { supabase } from './supabase.js';
import { createPresenceTracker } from './presence.js';
import { pageInterval, clearPageInterval } from './lifecycle.js';

/** Shared in-memory session state; single source of truth for the UI. */
export const state = {
  playerId: null,
  playerName: null,
  playerAvatar: null, // gallery id picked on the name screen (null = colored dot)
  roomCode: null,
  isHost: false,
  game: null, // 'impostor' | 'subasta' — set from the entry page / room config
  room: null, // latest room row from Supabase
  roomPlayers: [], // players list of the current room
  channel: null, // realtime channel for the current room
  roundStartedAt: null, // rooms.started_at of the round this client is playing (re-deal detector)
  notice: null, // one-shot message for the home screen (NOT cleared by resetSession)
};

export function resetSession() {
  state.playerId = null;
  state.playerName = null;
  state.playerAvatar = null;
  state.roomCode = null;
  state.isHost = false;
  state.game = null;
  state.room = null;
  state.roomPlayers = [];
  state.roundStartedAt = null;
  if (state.channel) {
    state.channel.unsubscribe();
    state.channel = null;
  }
}

/**
 * A client that mounts mid-game (e.g. after a reload) does not know which
 * round it is in: read rooms.started_at once so the first realtime event is
 * not misread. Never throws; an unknown value is adopted from the first event.
 */
export async function ensureRoundStartedAt() {
  if (state.roundStartedAt || !state.roomCode) return;
  try {
    const { data } = await supabase
      .from('rooms')
      .select('started_at')
      .eq('id', state.roomCode)
      .maybeSingle();
    if (!state.roundStartedAt && typeof data?.started_at === 'string' && data.started_at) {
      state.roundStartedAt = data.started_at;
    }
  } catch {
    // ignore: the first event will be adopted instead
  }
}

const ROOM_KEY = 'impostor:session';

export function saveSession() {
  localStorage.setItem(
    ROOM_KEY,
    JSON.stringify({
      playerId: state.playerId,
      playerName: state.playerName,
      roomCode: state.roomCode,
      isHost: state.isHost,
    }),
  );
}

export function loadSession() {
  try {
    return JSON.parse(localStorage.getItem(ROOM_KEY)) ?? {};
  } catch {
    return {};
  }
}

/**
 * Leave the current room for real: the host DESTROYS the whole room (FK
 * cascade wipes players/hands/votes and realtime evicts the joiners), a
 * joiner just removes themselves. Then everything resets to home state.
 */
export async function leaveRoom() {
  const code = state.roomCode;
  const wasHost = state.isHost;
  const pid = state.playerId;
  if (state.channel) {
    state.channel.unsubscribe();
    state.channel = null;
  }
  try {
    if (code && pid) {
      if (wasHost) {
        await supabase.from('rooms').delete().eq('id', code);
      } else {
        await supabase.from('players').delete().eq('room_code', code).eq('id', pid);
      }
    }
  } finally {
    localStorage.removeItem(ROOM_KEY);
    resetSession();
  }
}

/** True when a rooms postgres_changes payload says the room is gone. */
export function isRoomDeleted(payload) {
  return payload?.eventType === 'DELETE' || (!!payload?.old && !payload?.new);
}

/**
 * The host proves the room is alive: closing the tab never runs the "leave"
 * action, so without a heartbeat an abandoned room stays listed as joinable.
 */
let heartbeat = null;

export function startRoomHeartbeat(code) {
  stopRoomHeartbeat();
  const beat = () =>
    supabase
      .from('rooms')
      .update({ last_seen: new Date().toISOString() })
      .eq('id', code)
      .then(() => {}, () => {});
  beat();
  heartbeat = pageInterval(beat, 30_000);
}

export function stopRoomHeartbeat() {
  if (heartbeat) {
    clearPageInterval(heartbeat);
    heartbeat = null;
  }
}

/**
 * Joiners watch the host: if `rooms.last_seen` stops changing (host tab
 * closed without pressing Salir) or the room row vanished, call onGone once.
 * Network errors are ignored: a failed request never kicks anyone.
 */
let hostWatch = null;

export function startHostWatch(code, onGone) {
  stopHostWatch();
  const tracker = createPresenceTracker({ staleAfterMs: 120_000 });
  let fired = false;
  const fire = () => {
    if (fired) return;
    fired = true;
    stopHostWatch();
    onGone();
  };
  const check = async () => {
    try {
      const { data, error } = await supabase
        .from('rooms')
        .select('last_seen')
        .eq('id', code)
        .maybeSingle();
      if (error) return;
      if (!data) return fire();
      if (tracker.observe(data.last_seen, Date.now()) === 'gone') fire();
    } catch {
      // ignore: offline is not the host leaving
    }
  };
  hostWatch = pageInterval(check, 30_000);
}

export function stopHostWatch() {
  if (hostWatch) {
    clearPageInterval(hostWatch);
    hostWatch = null;
  }
}
