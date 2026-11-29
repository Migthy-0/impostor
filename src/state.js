/** Shared in-memory session state; single source of truth for the UI. */
export const state = {
  playerId: null,
  playerName: null,
  roomCode: null,
  isHost: false,
  room: null, // latest room row from Supabase
  channel: null, // realtime channel for the current room
};

export function resetSession() {
  state.playerId = null;
  state.playerName = null;
  state.roomCode = null;
  state.isHost = false;
  state.room = null;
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
