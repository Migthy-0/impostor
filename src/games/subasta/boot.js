import '../../shared/ui.js';
import '../../shared/state.js';
import { consumeJoinRoomCode, consumeEditRequest, joinDestination } from '../../shared/screens/home.js';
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

  if (import.meta.env.DEV) {
    const params = new URLSearchParams(location.search);
    const demoParam = params.get('demo');
    if (demoParam && demoParam !== 'rooms') {
    // Standalone demo data (design/estilo-cartelera/05) for UI testing.
    // `?demo=rooms` belongs to the salas cartelera on the home screen instead.
    const demoPlayers = [
      { id: 'alex', name: 'Alex' },
      { id: 'mari', name: 'Mari' },
      { id: 'chuy', name: 'Chuy' },
      { id: 'pau', name: 'Pau' },
    ];
    const demoItems = [
      { name: 'Androide 18', note: 'Fría, letal y con estilo.' },
      { name: 'Goten', note: 'El peque que pelea en serio.' },
      { name: 'Videl', note: 'Pelea sin poderes y sin miedo.' },
      { name: 'Mr. Satán', note: 'El campeón del mundo, según él.' },
      { name: 'Gokú', note: 'El protagonista. Todos lo quieren.' },
      { name: 'Vegeta', note: 'El orgullo saiyajin.' },
      { name: 'Trunks', note: 'Futuro prometedor, corte dudoso.' },
      { name: 'Gohan', note: 'El hijo de Gokú. Estudioso y valiente.' },
      { name: 'Piccoro', note: 'De villano a niñera.' },
      { name: 'Krilin', note: 'Leal, pero muere seguido.' },
      { name: 'Yamcha', note: 'Muere hasta en el menú.' },
      { name: 'Maestro Roshi', note: 'Sabio, pero con fama dudosa.' },
    ];
    const theme = 'Personajes de Dragon Ball';
    if (params.get('estado') === 'mesa') {
      const mesaItems = [
        ...demoItems,
        { name: 'Bulma', note: 'El cerebro del equipo.' },
        { name: 'Chaoz', note: 'Más pequeño que su relevancia.' },
        { name: 'Yajirobe', note: 'Come primero, pelea después.' },
        { name: 'Freezer', note: 'El villano favorito.' },
      ];
      const winners = [
        ['pau', 5], ['pau', 5], ['pau', 5], ['pau', 5],
        ['mari', 4], ['mari', 4], ['mari', 4], ['mari', 4],
        ['alex', 2], ['alex', 2], ['alex', 2], ['alex', 2],
        ['chuy', 0], ['chuy', 0], ['chuy', 0], ['chuy', 0],
      ];
      const demoLots = mesaItems.map((item, index) => ({
        index,
        name: item.name,
        winner_id: winners[index][0],
        price: winners[index][1],
        auto: winners[index][1] === 0,
      }));
      go('subasta-game', { roomCode: 'DEMO', players: demoPlayers, items: mesaItems, theme, demoLots });
      } else {
        go('subasta-game', { roomCode: 'DEMO', players: demoPlayers, items: demoItems, theme });
      }
      return;
    }
  }
  await resume(root);
}

if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
  document.addEventListener('astro:page-load', () => { start(); });
}
