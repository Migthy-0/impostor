import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state } from '../state.js';

/** Vote phase: everyone votes for another player by name; result highlighted. */
registerScreen('vote', () => {
  const players = state.room?.players?.filter((p) => p.id !== state.playerId) ?? [];
  const list = el('div', { class: 'vote-list' });

  for (const p of players) {
    list.append(
      el('button', {
        class: 'btn vote-btn',
        onclick: () => castVote(p.id),
      }, p.name),
    );
  }

  async function castVote(targetId) {
    await supabase.from('votes').insert({
      room_code: state.roomCode,
      voter: state.playerId,
      target: targetId,
    });
    // Host tallies once all votes are in (Edge Function count-votes in T6 polish).
    go('result');
  }

  return el(
    'main',
    { class: 'screen vote' },
    el('h2', {}, '¿Quién es el impostor?'),
    list,
  );
});

registerScreen('result', () => {
  const box = el('div', { class: 'result' }, 'Esperando resultado…');
  // Placeholder until the tally Edge Function lands (task T6).
  return el('main', { class: 'screen result-screen' }, el('h2', {}, 'Resultado'), box);
});
