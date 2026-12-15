import { go } from '../../shared/ui.js';
import { state, loadSession } from '../../shared/state.js';
import { supabase } from '../../shared/supabase.js';
import '../../shared/screens/home.js';
import '../../shared/screens/name.js';
import '../../shared/screens/join.js';
import '../../shared/screens/lobby.js';
import './screens/config.js';
import './screens/countdown.js';
import './screens/card.js';
import './screens/vote.js';
// Loaded here because the shared lobby routes subasta rooms to subasta-game/subasta-end.
import '../subasta/screens/subasta.js';

/**
 * Resume a saved session (same browser reload): re-join idempotently and go
 * straight to the lobby instead of creating a fresh player on the home flow.
 */
async function resume() {
  const s = loadSession();
  if (!s.roomCode || !s.playerName) return go('home');

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return go('home');

  const { data: room } = await supabase
    .from('rooms')
    .select('id, host_id, state')
    .eq('id', s.roomCode)
    .maybeSingle();
  if (!room) {
    localStorage.removeItem('impostor:session');
    return go('home');
  }

  state.playerId = user.id;
  state.playerName = s.playerName;
  state.roomCode = s.roomCode;
  state.isHost = room.host_id === user.id;

  if (room.state === 'lobby') {
    await supabase.rpc('join_room', { p_code: s.roomCode, p_name: s.playerName });
    go('lobby');
  } else if (room.state === 'playing') {
    go('card');
  } else if (room.state === 'result') {
    go('result');
  } else {
    go('lobby');
  }
}

resume();
