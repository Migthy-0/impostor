import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state } from '../state.js';
import { icons } from '../icons.js';

/** Card reveal: only the owner sees their card; can hide it again. */
registerScreen('card', () => {
  const container = el('main', { class: 'screen card-screen' });
  container.append(el('p', { class: 'hint' }, 'Cargando tu carta…'));

  const build = (hand) => {
    const card = el('div', { class: 'card face-down', role: 'button', tabindex: '0', 'aria-label': 'Toca para revelar tu carta' });
    let revealed = false;

    const paint = () => {
      card.classList.toggle('face-down', !revealed);
      card.classList.toggle('impostor', revealed && hand.is_impostor);
      card.setAttribute('aria-label', revealed ? 'Carta revelada, toca para ocultar' : 'Toca para revelar tu carta');
      card.replaceChildren();
      if (!revealed) {
        card.append(
          icons.eye('ic card-eye'),
          el('span', { class: 'tap-hint' }, 'Toca para ver tu carta'),
        );
        return;
      }
      if (hand.is_impostor) {
        card.append(
          icons.secret('ic card-glyph'),
          el('span', { class: 'impostor-label' }, 'IMPOSTOR'),
          el('span', { class: 'card-sub' }, 'No recibiste palabra — hazte pasar'),
        );
      } else {
        card.append(
          el('span', { class: 'word' }, hand.word),
          el('span', { class: 'card-sub' }, state.room?.config?.category ?? ''),
        );
      }
    };

    const flip = () => {
      revealed = !revealed;
      vibrate(revealed ? [40, 30, 90] : 30);
      paint();
    };
    card.addEventListener('click', flip);
    card.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), flip()));

    container.replaceChildren(
      el('p', { class: 'hint' }, state.room?.config?.category ?? ''),
      card,
      el('button', { class: 'btn primary', onclick: () => go('vote') }, icons.vote('ic-inline'), ' Todos listos, a votar'),
    );
    paint();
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
