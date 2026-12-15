import { registerScreen, go, el, navigateTo, musicButton } from '../ui.js';
import { icons } from '../icons.js';
import { state } from '../state.js';
import { supabase, ensurePlayerIdentity } from '../supabase.js';
import {
  fetchLiveRooms,
  demoTickets,
  roomListSignature,
} from '../rooms-list.js';
import { pageInterval, clearPageInterval } from '../lifecycle.js';
import { roomTicket } from '../components/room-ticket.js';
import { openRoomSheet } from '../components/room-sheet.js';

registerScreen('home', () => {
  // One-shot message (e.g. the host left): show it once, then clear it.
  const notice = state.notice;
  state.notice = null;
  const game = state.game === 'subasta' ? 'subasta' : 'impostor';

  let alive = true;
  let pollTimer = null;
  let lastSignature = null;

  const liveNum = el('span', { class: 'rooms-live__num' }, '…');
  const liveLabel = el('span', { class: 'rooms-live__label' });
  const listBody = el('div', { class: 'rooms-list__body' });
  const listSection = el(
    'section',
    { class: 'rooms-list', 'aria-label': 'Salas disponibles', 'aria-busy': 'true' },
    el('h2', { class: 'rooms-list__title' }, 'Cartelera · toca para entrar'),
    listBody,
  );
  const status = el('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' }, '');

  const setLive = (num, label) => {
    liveNum.textContent = num;
    liveLabel.replaceChildren(
      el('span', { class: 'rooms-live__dot', 'aria-hidden': 'true' }),
      el('span', {}, label),
    );
  };

  const showLoading = () => {
    lastSignature = null;
    listSection.setAttribute('aria-busy', 'true');
    setLive('…', 'buscando');
    status.textContent = 'Cargando salas…';
    listBody.replaceChildren(loadingBlock());
  };

  const showEmpty = () => {
    listSection.setAttribute('aria-busy', 'false');
    setLive('0', 'en vivo');
    status.textContent = 'No hay salas todavía. Crea la primera.';
    listBody.replaceChildren(
      el(
        'div',
        { class: 'rooms-empty' },
        el('span', { class: 'rooms-empty__ic', 'aria-hidden': 'true' }, icons.ticket('ic')),
        el('h2', {}, 'No hay salas todavía'),
        el(
          'p',
          {},
          'Crea la primera y comparte el código. ',
          el('strong', {}, 'Aparecerá aquí'),
          ' para que tus amigos entren tocando.',
        ),
      ),
    );
  };

  const showError = () => {
    listSection.setAttribute('aria-busy', 'false');
    setLive('—', 'reintenta');
    status.textContent = 'No se pudieron cargar las salas.';
    const retry = el(
      'button',
      {
        type: 'button',
        class: 'btn rooms-retry',
        onclick: () => {
          showLoading();
          load();
        },
      },
      icons.refresh('ic'),
      el('span', {}, 'Reintentar'),
    );
    listBody.replaceChildren(
      el(
        'div',
        { class: 'rooms-error' },
        el('span', { class: 'rooms-error__ic', 'aria-hidden': 'true' }, icons.alert('ic')),
        el('h2', {}, 'No se pudieron cargar las salas'),
        el('p', {}, 'Revisa tu conexión e inténtalo de nuevo.'),
        retry,
      ),
    );
  };

  const openSheet = (ticket, opener) => {
    openRoomSheet({
      root: screen,
      ticket,
      opener,
      onConfirm: (room) => {
        stop();
        go('name', { mode: 'join', roomCode: room.id });
      },
    });
  };

  const renderTickets = (tickets) => {
    listSection.setAttribute('aria-busy', 'false');
    setLive(String(tickets.length), 'en vivo');
    status.textContent = `${tickets.length} ${
      tickets.length === 1 ? 'sala abierta' : 'salas abiertas'
    }. Toca una para entrar.`;
    const list = el('ul', { class: 'rooms-tickets' });
    for (const ticket of tickets) {
      list.append(roomTicket(ticket, { onOpen: openSheet }));
    }
    listBody.replaceChildren(list);
  };

  const apply = (tickets) => {
    const signature = roomListSignature(tickets);
    if (signature === lastSignature) return;
    lastSignature = signature;
    if (!tickets.length) showEmpty();
    else renderTickets(tickets);
  };

  const stop = () => {
    alive = false;
    if (pollTimer !== null) {
      clearPageInterval(pollTimer);
      pollTimer = null;
    }
  };

  const refresh = async () => {
    if (!alive) return;
    try {
      const tickets = await fetchLiveRooms(supabase, { game });
      if (!alive) return;
      apply(tickets);
    } catch {
      // A transient poll failure keeps the painted list; next tick retries.
    }
  };

  const startPolling = (demo) => {
    if (demo || pollTimer !== null || !alive) return;
    pollTimer = pageInterval(refresh, 10000);
  };

  const isDemoRooms = () => {
    if (!import.meta.env?.DEV) return false;
    if (typeof location === 'undefined') return false;
    return new URLSearchParams(location.search).get('demo') === 'rooms';
  };

  const load = async () => {
    const demo = isDemoRooms();
    if (demo) {
      // Dev-only sample rooms (lobby, playing, full) without hitting Supabase.
      if (alive) apply(demoTickets(game));
      return;
    }
    try {
      // Anonymous auth first: the anon role cannot select rooms/players.
      await ensurePlayerIdentity();
      if (!alive) return;
      const tickets = await fetchLiveRooms(supabase, { game });
      if (!alive) return;
      apply(tickets);
    } catch {
      if (!alive) return;
      showError();
    } finally {
      startPolling(demo);
    }
  };

  const createBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn primary rooms-crear',
      onclick: () => {
        stop();
        go('name', { mode: 'host' });
      },
    },
    el('span', { class: 'rooms-crear__ic', 'aria-hidden': 'true' }, icons.plus('ic')),
    el(
      'span',
      { class: 'rooms-crear__copy' },
      el('strong', {}, 'Crear sala'),
      el('small', {}, 'Invita con un código de 4 letras'),
    ),
    icons.arrowRight('ic rooms-crear__go'),
  );

  const screen = el(
    'main',
    { class: 'screen rooms-screen' },
    el(
      'nav',
      { class: 'topbar' },
      el(
        'button',
        {
          class: 'btn ghost back',
          type: 'button',
          onclick: () => {
            stop();
            navigateTo('/');
          },
        },
        icons.leave(),
        el('span', {}, 'Salir'),
      ),
      el('span', { class: 'topbar-title' }, 'Migthy Games'),
      musicButton(),
    ),
    el(
      'div',
      { class: 'rooms-stage' },
      el(
        'section',
        { class: 'rooms-head', 'aria-labelledby': 'rooms-title' },
        el('span', { class: 'rooms-kicker' }, 'Cartelera en vivo'),
        el(
          'div',
          { class: 'rooms-head__row' },
          el('h1', { class: 'rooms-heading', id: 'rooms-title' }, 'Salas', el('br'), 'abiertas'),
          el('span', { class: 'rooms-live' }, liveNum, liveLabel),
        ),
        el('p', { class: 'rooms-head__sub' }, 'Toca una sala y entras al instante. Sin códigos.'),
      ),
      createBtn,
      notice ? el('p', { class: 'hint status-line', role: 'status' }, notice) : null,
      listSection,
    ),
    status,
  );

  showLoading();
  load();
  return screen;
});

/** Skeleton of three tickets while the identity and the room list load. */
function loadingBlock() {
  const skeleton = () =>
    el(
      'li',
      {},
      el(
        'div',
        { class: 'rooms-sk-ticket' },
        el('span', { class: 'rooms-sk-band' }),
        el(
          'div',
          { class: 'rooms-sk-main' },
          el('span', { class: 'rooms-sk rooms-sk-badge' }),
          el('span', { class: 'rooms-sk rooms-sk-host' }),
          el(
            'span',
            { class: 'rooms-sk-row' },
            el('span', { class: 'rooms-sk rooms-sk-av' }),
            el('span', { class: 'rooms-sk rooms-sk-av' }),
            el('span', { class: 'rooms-sk rooms-sk-av' }),
            el('span', { class: 'rooms-sk rooms-sk-av' }),
          ),
        ),
        el(
          'div',
          { class: 'rooms-sk-stub' },
          el('span', { class: 'rooms-sk rooms-sk-count' }),
          el('span', { class: 'rooms-sk rooms-sk-enter' }),
        ),
      ),
    );

  return el(
    'div',
    { class: 'rooms-loading' },
    el(
      'p',
      { class: 'rooms-loading__note' },
      icons.loader('ic'),
      'Buscando salas abiertas…',
    ),
    el('ul', { class: 'rooms-tickets', 'aria-hidden': 'true' }, skeleton(), skeleton(), skeleton()),
  );
}
