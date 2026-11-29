import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state } from '../state.js';

/** Card reveal: only the owner sees their card; can hide it again. */
registerScreen('card', async () => {
  const { data: hand, error } = await supabase
    .from('hands')
    .select('word, is_impostor')
    .eq('room_code', state.roomCode)
    .eq('player_id', state.playerId)
    .single();
  if (error) return el('main', { class: 'screen' }, 'No se pudo cargar tu carta 😿');

  const card = el('div', { class: 'card face-down' });
  let revealed = false;

  const flip = () => {
    revealed = !revealed;
    card.classList.toggle('face-down', !revealed);
    card.classList.toggle('impostor', revealed && hand.is_impostor);
    card.replaceChildren(
      revealed
        ? el('div', { class: 'card-content' },
            hand.is_impostor ? el('span', { class: 'impostor-label' }, 'IMPOSTOR') : el('span', { class: 'word' }, hand.word))
        : el('span', { class: 'tap-hint' }, 'Toca para revelar 🃏'),
    );
  };
  card.addEventListener('click', flip);

  return el(
    'main',
    { class: 'screen card-screen' },
    el('p', { class: 'hint' }, state.room?.config?.category ?? ''),
    card,
    el('button', { class: 'btn ghost', onclick: () => go('vote') }, 'Listo, a votar'),
  );
});
