import { supabase } from './supabase.js';

/** Shared in-memory session state; single source of truth for the UI. */
export const state = {
  playerId: null,
  playerName: null,
  roomCode: null,
  isHost: false,
  room: null, // latest room row from Supabase
  roomPlayers: [], // players list of the current room
  channel: null, // realtime channel for the current room
};

export function resetSession() {
  state.playerId = null;
  state.playerName = null;
  state.roomCode = null;
  state.isHost = false;
  state.room = null;
  state.roomPlayers = [];
  if (state.channel) {
    state.channel.unsubscribe();
    state.channel = null;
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
  heartbeat = setInterval(beat, 30_000);
}

export function stopRoomHeartbeat() {
  if (heartbeat) {
    clearInterval(heartbeat);
    heartbeat = null;
  }
}
