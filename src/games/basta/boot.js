import '../../shared/ui.js';
import '../../shared/state.js';
import { consumeJoinRoomCode, consumeEditRequest, joinDestination } from '../../shared/screens/home.js';
import '../../shared/screens/name.js';
import '../../shared/screens/join.js';
import '../../shared/screens/lobby.js';
import './screens/config.js';
import './screens/game.js';
import './screens/play.js';
import './screens/result.js';
import { state, loadSession } from '../../shared/state.js';
import { supabase } from '../../shared/supabase.js';
import { go } from '../../shared/ui.js';
import { mountVersionBadge } from '../../shared/app-version.js';

const GAME = 'basta';
let startedRoot = null;

const onPage = (root) => document.querySelector(`#app[data-game="${GAME}"]`) === root;

/** Basta leaves the lobby for the letter screen as soon as a letter is rolled. */
function hasBastaLetter(config) {
  const letter = String(config?.basta_letter ?? '').trim();
  return /^[A-ZÑ]$/i.test(letter);
}

/** Same survival rule as the Impostor/Subasta pages: a reload re-joins the room
 *  and lands where the game is, instead of dropping the player out. */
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

  if (room.state === 'playing') go('basta-play');
  else if (room.state === 'result') go('basta-result');
  else {
    await supabase.rpc('join_room', { p_code: s.roomCode, p_name: s.playerName });
    if (!onPage(root)) return;
    if (room.state === 'lobby' && hasBastaLetter(room.config)) go('basta-game');
    else go('lobby');
  }
}

/** Start the Basta page: called on first load and on every ClientRouter arrival. */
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
