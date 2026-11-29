import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state } from '../state.js';

export function subscribeRoom(code, onRoom) {
  if (state.channel) state.channel.unsubscribe();
  state.channel = supabase
    .channel(`room:${code}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${code}` },
      (payload) => onRoom(payload.new),
    )
    .subscribe();
}

registerScreen('lobby', () => {
  const list = el('ul', { class: 'players' });

  const render = (room) => {
    state.room = room;
    list.replaceChildren(
      ...room.players.map((p) =>
        el('li', {}, p.name, p.id === room.host_id ? ' 👑' : ''),
      ),
    );
    if (room.state === 'starting') go('countdown');
  };

  const code = state.roomCode;
  el('h2', {}, 'Sala');
  const heading = el('h1', { class: 'room-code' }, code);

  subscribeRoom(code, render);

  const startBtn = state.isHost
    ? el('button', { class: 'btn primary', onclick: () => go('config') }, 'Configurar y iniciar')
    : el('p', { class: 'hint' }, 'Esperando al host…');

  // initial fetch
  supabase.from('rooms').select('*').eq('id', code).single().then(({ data }) => data && render(data));

  return el(
    'main',
    { class: 'screen lobby' },
    el('p', { class: 'hint' }, 'Comparte este código'),
    heading,
    list,
    startBtn,
  );
});
