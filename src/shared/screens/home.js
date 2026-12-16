import { registerScreen, go, el, navigateTo, musicButton } from '../ui.js';
import { icons } from '../icons.js';
import { state } from '../state.js';
import { supabase, ensurePlayerIdentity } from '../supabase.js';
import {
  fetchLiveRooms,
  demoTickets,
  roomListSignature,
  GAME_LABELS,
} from '../rooms-list.js';
import { pageInterval, clearPageInterval } from '../lifecycle.js';
import { roomTicket } from '../components/room-ticket.js';
import { openRoomSheet } from '../components/room-sheet.js';

registerScreen('home', () => {
  // One-shot message (e.g. the host left): show it once, then clear it.
  const notice = state.notice;
  state.notice = null;

  let alive = true;
  let pollTimer = null;
  let lastSignature = null;
  let filter = 'all';
  let currentTickets = [];

  const liveNum = el('span', { class: 'rooms-live__num' }, '…');
  const liveLabel = el('span', { class: 'rooms-live__label' });
  const listBody = el('div', { class: 'rooms-list__body' });
  const listSection = el(
    'section',
    { class: 'rooms-list', 'aria-label': 'Salas abiertas', 'aria-busy': 'true' },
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

  // ---- Filtros de la mesa global (Todas / Impostor / Subasta) --------------
  const chipState = new Map();

  const setFilter = (key) => {
    filter = key;
    for (const [chipKey, entry] of chipState) {
      entry.button.setAttribute('aria-pressed', chipKey === key ? 'true' : 'false');
    }
    if (currentTickets.length) renderList();
  };

  const makeChip = (key, label, dot = null) => {
    const count = el('span', { class: 'rooms-chip__count' }, '0');
    const button = el(
      'button',
      {
        type: 'button',
        class: `rooms-chip${dot ? ` rooms-chip--${dot}` : ''}`,
        'data-filter': key,
        'aria-pressed': key === filter ? 'true' : 'false',
        onclick: () => setFilter(key),
      },
      dot ? el('span', { class: 'rooms-chip__dot', 'aria-hidden': 'true' }) : null,
      el('span', { class: 'rooms-chip__label' }, label),
      count,
    );
    chipState.set(key, { button, count });
    return button;
  };

  const filters = el(
    'div',
    {
      class: 'rooms-filters',
      role: 'group',
      'aria-label': 'Filtrar salas por juego',
      hidden: true,
    },
    makeChip('all', 'Todas'),
    makeChip('impostor', 'Impostor', 'impostor'),
    makeChip('subasta', 'Subasta', 'subasta'),
  );

  const updateFilters = (tickets) => {
    const counts = { all: tickets.length, impostor: 0, subasta: 0 };
    for (const ticket of tickets) {
      if (Object.hasOwn(counts, ticket.game)) counts[ticket.game] += 1;
    }
    for (const [key, entry] of chipState) {
      entry.count.textContent = String(counts[key] ?? 0);
    }
  };

  const showLoading = () => {
    lastSignature = null;
    currentTickets = [];
    listSection.setAttribute('aria-busy', 'true');
    filters.setAttribute('hidden', '');
    setLive('…', 'buscando');
    status.textContent = 'Cargando salas…';
    listBody.replaceChildren(loadingBlock());
  };

  const showEmpty = (gameLabel = null) => {
    listSection.setAttribute('aria-busy', 'false');
    setLive('0', 'en vivo');
    if (gameLabel) {
      status.textContent = `No hay salas de ${gameLabel} abiertas.`;
      listBody.replaceChildren(
        el(
          'div',
          { class: 'rooms-empty' },
          el('span', { class: 'rooms-empty__ic', 'aria-hidden': 'true' }, icons.ticket('ic')),
          el('h2', {}, `No hay salas de ${gameLabel}`),
          el(
            'p',
            {},
            'Prueba con el otro juego o ',
            el('strong', {}, 'crea la primera'),
            '.',
          ),
        ),
      );
      return;
    }
    status.textContent = 'Nadie ha abierto sala todavía. Crea la primera.';
    listBody.replaceChildren(
      el(
        'div',
        { class: 'rooms-empty' },
        el('span', { class: 'rooms-empty__ic', 'aria-hidden': 'true' }, icons.ticket('ic')),
        el('h2', {}, 'Nadie ha abierto sala todavía'),
        el(
          'p',
          {},
          'Crea la primera. ',
          el('strong', {}, 'Aparecerá aquí'),
          ' para que tus amigos entren tocando.',
        ),
      ),
    );
  };

  const showError = () => {
    listSection.setAttribute('aria-busy', 'false');
    filters.setAttribute('hidden', '');
    currentTickets = [];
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

  // Renders the global list or the currently selected per-game cartelera.
  const renderList = () => {
    updateFilters(currentTickets);
    if (!currentTickets.length) {
      filters.setAttribute('hidden', '');
      showEmpty();
      return;
    }
    filters.removeAttribute('hidden');
    const visible =
      filter === 'all'
        ? currentTickets
        : currentTickets.filter((ticket) => ticket.game === filter);
    if (!visible.length) {
      showEmpty(GAME_LABELS[filter] ?? filter);
      return;
    }
    renderTickets(visible);
  };

  const apply = (tickets) => {
    const next = tickets ?? [];
    const signature = roomListSignature(next);
    if (signature === lastSignature) return;
    lastSignature = signature;
    currentTickets = next;
    renderList();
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
      const tickets = await fetchLiveRooms(supabase);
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
      // Dev-only sample rooms (both games, lobby/playing/full) without Supabase.
      if (alive) apply(demoTickets('all'));
      return;
    }
    try {
      // Anonymous auth first: the anon role cannot select rooms/players.
      await ensurePlayerIdentity();
      if (!alive) return;
      const tickets = await fetchLiveRooms(supabase);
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
    el('span', { class: 'rooms-crear__copy' }, el('strong', {}, 'Crear sala')),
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
      el('span', { class: 'topbar-title' }, 'Mesa global'),
      musicButton(),
    ),
    el(
      'div',
      { class: 'rooms-stage' },
      el(
        'section',
        { class: 'rooms-head', 'aria-labelledby': 'rooms-title' },
        el('span', { class: 'rooms-kicker' }, 'Noche de juegos'),
        el(
          'div',
          { class: 'rooms-head__row' },
          el('h1', { class: 'rooms-heading', id: 'rooms-title' }, '¿A qué', el('br'), 'jugamos?'),
          el('span', { class: 'rooms-live' }, liveNum, liveLabel),
        ),
        el('p', { class: 'rooms-head__sub' }, 'Toca una sala para entrar.'),
      ),
      createBtn,
      notice ? el('p', { class: 'hint status-line', role: 'status' }, notice) : null,
      filters,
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
