import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state } from '../state.js';

/** Live lobby: realtime subscriptions on the room row and the players table. */
registerScreen('lobby', () => {
  const code = state.roomCode;
  const list = el('ul', { class: 'players' });
  let roomRow = null;
  let playerRows = [];

  const render = () => {
    state.room = roomRow;
    state.roomPlayers = playerRows;
    list.replaceChildren(
      ...playerRows.map((p) => el('li', {}, p.name, p.id === roomRow?.host_id ? ' 👑' : '')),
    );
  };

  const channel = supabase
    .channel(`room:${code}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${code}` },
      (payload) => {
        roomRow = payload.new;
        if (roomRow.state === 'playing') go('countdown', { startedAt: roomRow.started_at });
        else if (roomRow.state === 'result') go('result');
        render();
      },
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'players', filter: `room_code=eq.${code}` },
      async () => {
        ({ data: playerRows } = await supabase
          .from('players')
          .select('id, name')
          .eq('room_code', code)
          .order('joined_at'));
        render();
      },
    )
    .subscribe();
  state.channel = channel;

  // Initial fetch of both sources.
  (async () => {
    const [{ data: room }, { data: players }] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', code).single(),
      supabase.from('players').select('id, name').eq('room_code', code).order('joined_at'),
    ]);
    roomRow = room;
    playerRows = players ?? [];
    render();
    if (room?.state === 'playing') go('countdown', { startedAt: room.started_at });
  })();

  const startBtn = state.isHost
    ? el('button', { class: 'btn primary', onclick: () => go('config') }, 'Configurar y iniciar')
    : el('p', { class: 'hint' }, 'Esperando al host…');

  return el(
    'main',
    { class: 'screen lobby' },
    el('p', { class: 'hint' }, 'Comparte este código'),
    el('h1', { class: 'room-code' }, code),
    list,
    startBtn,
  );
});
