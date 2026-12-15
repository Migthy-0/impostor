import '../../shared/ui.js';
import '../../shared/state.js';
import '../../shared/screens/home.js';
import '../../shared/screens/name.js';
import '../../shared/screens/join.js';
import '../../shared/screens/lobby.js';
import './screens/subasta.js';
import './screens/subasta-config.js';
import { state, loadSession } from '../../shared/state.js';
import { supabase } from '../../shared/supabase.js';
import { go } from '../../shared/ui.js';
import { mountVersionBadge } from '../../shared/app-version.js';

const GAME = 'subasta';
let startedRoot = null;

const onPage = (root) => document.querySelector(`#app[data-game="${GAME}"]`) === root;

/** Same survival rule as the Impostor page: a reload re-joins the room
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

  if (room.state === 'playing') go('subasta-game');
  else if (room.state === 'result') go('subasta-end', { fromRoom: true });
  else {
    await supabase.rpc('join_room', { p_code: s.roomCode, p_name: s.playerName });
    if (!onPage(root)) return;
    go('lobby');
  }
}

/** Start the Subasta page: called on first load and on every ClientRouter arrival. */
export async function start() {
  const root = document.querySelector(`#app[data-game="${GAME}"]`);
  if (!root || root === startedRoot) return;
  startedRoot = root;
  mountVersionBadge();
  state.game = GAME;

  const demoParam = new URLSearchParams(location.search).get('demo');
  if (demoParam && demoParam !== 'rooms') {
    // Standalone demo data (Dragon Ball Z) for UI testing. `?demo=rooms`
    // belongs to the salas cartelera on the home screen instead.
    const demoPlayers = [
      { id: 'mama', name: 'Mamá' },
      { id: 'papa', name: 'Papá' },
      { id: 'ale', name: 'Ale' },
    ];
    const demoItems = [
      { name: 'Goku', note: 'El protagonista. Todos lo quieren.', tier: 'popular' },
      { name: 'Vegeta', note: 'El orgullo saiyajin.', tier: 'popular' },
      { name: 'Uulong', note: 'Un cerdo que se transforma.', tier: 'sabotaje' },
      { name: 'Krilin', note: 'Leal, pero muere seguido.', tier: 'medio' },
      { name: 'Bulma', note: 'El cerebro del equipo.', tier: 'medio' },
      { name: 'Mr. Popo', note: 'Misterioso… mejor no preguntar.', tier: 'sabotaje' },
      { name: 'Piccolo', note: 'De villano a niñera.', tier: 'medio' },
      { name: 'Trunks', note: 'Futuro prometedor, corte dudoso.', tier: 'medio' },
      { name: 'Freezer', note: 'El villano favorito.', tier: 'popular' },
      { name: 'Yamcha', note: 'Muere hasta en el menú.', tier: 'sabotaje' },
      { name: 'Gohan', note: 'El niño que supera a todos.', tier: 'popular' },
      { name: 'Chaoz', note: 'Más pequeño que su relevancia.', tier: 'sabotaje' },
    ];
    go('subasta-game', { roomCode: 'DEMO', players: demoPlayers, items: demoItems });
  } else {
    await resume(root);
  }
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('astro:page-load', () => { start(); });
}
