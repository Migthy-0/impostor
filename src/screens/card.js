import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state } from '../state.js';

/** Card reveal: only the owner sees their card; can hide it again. */
registerScreen('card', () => {
  const container = el('main', { class: 'screen card-screen' });
  container.append(el('p', { class: 'hint' }, 'Cargando tu carta…'));

  const build = (hand) => {
    const card = el('div', { class: 'card face-down' });
    let revealed = false;

    const flip = () => {
      revealed = !revealed;
      card.classList.toggle('face-down', !revealed);
      card.classList.toggle('impostor', revealed && hand.is_impostor);
      card.replaceChildren();
      if (revealed) {
        card.append(
          hand.is_impostor
            ? el('span', { class: 'impostor-label' }, 'IMPOSTOR')
            : el('span', { class: 'word' }, hand.word),
        );
      } else {
        card.append(el('span', { class: 'tap-hint' }, 'Toca para revelar 🃏'));
      }
    };
    card.addEventListener('click', flip);

    container.replaceChildren(
      el('p', { class: 'hint' }, state.room?.config?.category ?? ''),
      card,
      el('button', { class: 'btn ghost', onclick: () => go('vote') }, 'Listo, a votar'),
    );
  };

  (async () => {
    const { data: hand, error } = await supabase
      .from('hands')
      .select('word, is_impostor, room_code')
      .eq('room_code', state.roomCode)
      .eq('player_id', state.playerId)
      .single();
    if (error || !hand) {
      container.replaceChildren(el('p', { class: 'hint' }, 'No se pudo cargar tu carta 😿'));
      return;
    }
    build(hand);
  })();

  return container;
});
