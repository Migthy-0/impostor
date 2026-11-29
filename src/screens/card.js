import { registerScreen, go, el, topbar } from '../ui.js';
import { supabase } from '../supabase.js';
import { state, leaveRoom } from '../state.js';
import { icons, CATEGORY_ICONS } from '../icons.js';
import { CATEGORIES } from '../wordpacks.js';

/** Card reveal: only the owner sees their card; can hide it again. */
registerScreen('card', () => {
  const container = el('main', { class: 'screen card-screen' });
  container.append(el('p', { class: 'hint' }, 'Cargando tu carta…'));
  const leave = () => {
    leaveRoom().finally(() => go('home'));
  };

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
          el('span', { class: 'card-sub' }, 'No tienes palabra — inventa y que no te descubran'),
        );
      } else {
        card.append(
          el('span', { class: 'word' }, hand.word),
          el('span', { class: 'card-sub' }, categoryLabel() || 'Categoría desconocida'),
        );
      }
    };

    const flip = () => {
      revealed = !revealed;
      navigator.vibrate?.(revealed ? [40, 30, 90] : 30);
      paint();
    };
    card.addEventListener('click', flip);
    card.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), flip()));

    container.replaceChildren(
      topbar(leave, 'Salir'),
      el('p', { class: 'hint' }, `Carta de ${state.playerName ?? 'ti'} · sala ${state.roomCode ?? ''}`),
      card,
      el('button', { class: 'btn primary', onclick: () => go('vote') }, icons.vote('ic-inline'), ' Todos listos, a votar'),
    );
    paint();
  };

  const categoryLabel = () => {
    const id = state.room?.config?.category;
    return CATEGORIES.find((c) => c.id === id)?.name ?? '';
  };

  (async () => {
    const [{ data: hand, error }, { data: room }] = await Promise.all([
      supabase
        .from('hands')
        .select('word, is_impostor, room_code')
        .eq('room_code', state.roomCode)
        .eq('player_id', state.playerId)
        .single(),
      supabase.from('rooms').select('config').eq('id', state.roomCode).single(),
    ]);
    if (room?.config) state.room = { ...state.room, config: room.config };
    if (error || !hand) {
      container.replaceChildren(el('p', { class: 'hint' }, 'No se pudo cargar tu carta 😿'));
      return;
    }
    build(hand);
  })();

  return container;
});
