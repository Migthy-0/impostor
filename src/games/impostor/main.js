import { go } from '../../shared/ui.js';
import { state, loadSession } from '../../shared/state.js';
import { supabase } from '../../shared/supabase.js';
import { mountVersionBadge } from '../../shared/app-version.js';
import { consumeJoinRoomCode, consumeEditRequest, joinDestination } from '../../shared/screens/home.js';
import '../../shared/screens/name.js';
import '../../shared/screens/join.js';
import '../../shared/screens/lobby.js';
import './screens/config.js';
import './screens/countdown.js';
import './screens/card.js';
import './screens/vote.js';
// Loaded here because the shared lobby routes subasta rooms to subasta-game/subasta-end.
import '../subasta/screens/subasta.js';
import './mansion-clue.css';

const GAME = 'impostor';
let startedRoot = null;

const onPage = (root) => document.querySelector(`#app[data-game="${GAME}"]`) === root;

/**
 * Resume a saved session (same browser reload): re-join idempotently and go
 * straight to the lobby instead of creating a fresh player on the home flow.
 * A session that belongs to another game is left alone: never drop the player
 * into the wrong game.
 */
async function resume(root) {
  const s = loadSession();
  if (!s.roomCode || !s.playerName) return go('home');

  const { data: { user } } = await supabase.auth.getUser();
  if (!onPage(root)) return;
  if (!user) return go('home');

  const { data: room } = await supabase
    .from('rooms')
    .select('id, host_id, state, config')
    .eq('id', s.roomCode)
    .maybeSingle();
  if (!onPage(root)) return;
  if (!room) {
    localStorage.removeItem('impostor:session');
    return go('home');
  }

  const roomGame = room.config?.game ?? GAME;
  if (roomGame !== GAME) {
    state.game = GAME;
    return go('home');
  }
  state.game = roomGame;

  state.playerId = user.id;
  state.playerName = s.playerName;
  state.roomCode = s.roomCode;
  state.isHost = room.host_id === user.id;

  if (room.state === 'lobby') {
    await supabase.rpc('join_room', { p_code: s.roomCode, p_name: s.playerName });
    if (!onPage(root)) return;
    go('lobby');
  } else if (room.state === 'playing') {
    go('card');
  } else if (room.state === 'result') {
    go('result');
  } else {
    go('lobby');
  }
}

/** Start the Impostor page: called on first load and on every ClientRouter arrival. */
export async function start() {
  const root = document.querySelector(`#app[data-game="${GAME}"]`);
  if (!root || root === startedRoot) return;
  startedRoot = root;
  mountVersionBadge();
  state.game = GAME;
  const joinCode = consumeJoinRoomCode();
  if (joinCode) {
    const destination = joinDestination(joinCode);
    go(destination.name, destination.params);
    return;
  }
  const editReturn = consumeEditRequest();
  if (editReturn) {
    go('name', { mode: 'edit', returnTo: editReturn });
    return;
  }
  await resume(root);
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('astro:page-load', () => { start(); });
}
