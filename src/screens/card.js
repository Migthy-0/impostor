import { registerScreen, go, el, topbar } from '../ui.js';
import { supabase } from '../supabase.js';
import { state, leaveRoom, isRoomDeleted } from '../state.js';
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
      card.classList.toggle('card-revealed', revealed);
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
      el('button', {
        class: 'btn primary',
        onclick: () => {
          roomWatch?.unsubscribe();
          go('vote');
        },
      }, icons.vote('ic-inline'), ' Todos listos, a votar'),
    );
    paint();

    // The host closed the room: nobody is left to play with, back to start.
    const roomWatch = supabase
      .channel(`cardwatch:${state.roomCode}`)
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'rooms', filter: `id=eq.${state.roomCode}` },
        () => {
          roomWatch.unsubscribe();
          leaveRoom().finally(() => go('home'));
        },
      )
      .subscribe();
    state.channel = roomWatch;
  };

  // Among Us rule: an expelled player no longer plays. No card, no vote
  // button; they watch and follow the room to the final result.
  const buildExpelled = () => {
    container.replaceChildren(
      topbar(leave, 'Salir'),
      el('div', { class: 'verdict lose' },
        icons.ghost('ic verdict-glyph'),
        el('h3', {}, 'Fuiste expulsado'),
      ),
      el('p', { class: 'verdict-kicker' }, 'Ya no juegas esta ronda. Mira cómo sigue la partida.'),
      el('p', { class: 'waiting-chip' }, icons.timer('ic-inline pulse-soft'), ' Esperando el resultado…'),
    );
    const watched = supabase
      .channel(`expelled:${state.roomCode}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${state.roomCode}` },
        (payload) => {
          if (isRoomDeleted(payload)) {
            watched.unsubscribe();
            go('home');
            return;
          }
          const next = payload.new?.state;
          if (next === 'result') {
            watched.unsubscribe();
            go('result');
          } else if (next === 'lobby') {
            watched.unsubscribe();
            go('lobby');
          }
        },
      )
      .subscribe();
    state.channel = watched;
  };

  const categoryLabel = () => {
    const id = state.room?.config?.category;
    if (id === 'custom') return state.room?.config?.custom_category ?? '';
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
    if ((room?.config?.eliminated ?? []).includes(state.playerId)) {
      buildExpelled();
      return;
    }
    if (error || !hand) {
      container.replaceChildren(el('p', { class: 'hint' }, 'No se pudo cargar tu carta 😿'));
      return;
    }
    build(hand);
  })();

  return container;
});
