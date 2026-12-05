import { registerScreen, go, el, topbar } from '../ui.js';
import { supabase } from '../supabase.js';
import { state, leaveRoom, isRoomDeleted, startRoomHeartbeat, startHostWatch } from '../state.js';
import { icons, CATEGORY_ICONS } from '../icons.js';
import { buildQuery, buildUrl, parseInfo, titleMatches, firstSentence } from '../wiki-info.js';
import { describeWord } from '../descriptions.js';
import { englishName, fandomUrl, parseFandomImage } from '../fandom-image.js';

/** Card reveal: only the owner sees their card; can hide it again. */
registerScreen('card', () => {
  const container = el('main', { class: 'screen card-screen' });
  container.append(el('p', { class: 'hint' }, 'Cargando tu carta…'));
  let sheet = null;
  let infoAbort = null;
  const onSheetKey = (e) => e.key === 'Escape' && closeSheet();
  /** Single teardown for the info sheet: DOM, key listener and pending fetch. */
  const closeSheet = () => {
    document.removeEventListener('keydown', onSheetKey);
    infoAbort?.abort();
    infoAbort = null;
    sheet?.remove();
    sheet = null;
  };
  const leave = () => {
    closeSheet();
    leaveRoom().finally(() => go('home'));
  };
  const infoCache = new Map();
  const loadInfo = async (word) => {
    if (infoCache.has(word)) return infoCache.get(word);
    const ctrl = new AbortController();
    infoAbort = ctrl;
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const getJson = async (url) => {
      try {
        const res = await fetch(url, { signal: ctrl.signal });
        return res.ok ? await res.json() : null;
      } catch {
        return null;
      }
    };
    try {
      const category = state.room?.config?.category;
      const fUrl = fandomUrl(word, category);
      const own = describeWord(word);
      let image = null;
      let text = own ?? '';
      let url = '';
      if (fUrl) {
        // Franchise word: the official picture from the fandom wiki. Wikipedia
        // is skipped because its lead image for a character is often unrelated.
        const fandom = await getJson(fUrl);
        image = fandom ? parseFandomImage(fandom) : null;
      } else {
        const wiki = parseInfo(await getJson(buildUrl(buildQuery(word, category))));
        // Only trust the article when it is about this very word.
        if (wiki && titleMatches(word, wiki.title, [englishName(word)])) {
          image = wiki.image;
          if (!own) {
            text = firstSentence(wiki.extract);
            url = wiki.url;
          }
        }
      }
      const info = image || text ? { title: word, extract: text, image, url } : null;
      if (!ctrl.signal.aborted) infoCache.set(word, info);
      return info;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const openSheet = (word) => {
    closeSheet();
    const body = el('div', { class: 'info-body' }, el('p', { class: 'hint' }, 'Buscando…'));
    const overlay = el('div', { class: 'info-overlay', onclick: (e) => e.target === overlay && closeSheet() },
      el('div', { class: 'info-sheet', role: 'dialog', 'aria-label': 'Información' },
        el('button', { class: 'icon-btn info-close', type: 'button', 'aria-label': 'Cerrar', onclick: closeSheet }, '✕'),
        body,
      ),
    );
    sheet = overlay;
    document.body.append(overlay);
    document.addEventListener('keydown', onSheetKey);
    loadInfo(word).then((info) => {
      if (sheet !== overlay) return;
      if (!info) {
        body.replaceChildren(el('p', { class: 'hint' }, 'No encontré información de esto.'));
        return;
      }
      body.replaceChildren(
        ...(info.image ? [el('img', { class: 'info-img', src: info.image, alt: info.title, referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() })] : []),
        el('h3', {}, info.title || word),
        info.extract ? el('p', {}, info.extract) : el('p', { class: 'hint' }, 'No encontré una descripción en español.'),
        ...(info.url ? [el('a', { class: 'info-src', href: info.url, target: '_blank', rel: 'noopener' }, 'Fuente: Wikipedia')] : []),
      );
    });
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
          el('button', {
            class: 'eye-btn',
            type: 'button',
            'aria-label': 'Ver qué es esto',
            onclick: (e) => {
              e.stopPropagation();
              openSheet(hand.word);
            },
            onkeydown: (e) => e.stopPropagation(),
          }, icons.eye('ic')),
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
          closeSheet();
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
          closeSheet();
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

  // Heartbeat for the host; joiners notice a host that vanished without Salir.
  if (state.isHost) startRoomHeartbeat(state.roomCode);
  else {
    startHostWatch(state.roomCode, () => {
      
      state.notice = 'El host salió de la sala.';
      leaveRoom().finally(() => go('home'));
    });
  }

  return container;
});
