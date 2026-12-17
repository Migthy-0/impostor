import { registerScreen, go, el, navigateTo, musicButton } from '../ui.js';
import { icons } from '../icons.js';
import { state } from '../state.js';
import { supabase, ensurePlayerIdentity, freshChannel } from '../supabase.js';
import {
  fetchLiveRooms,
  demoTickets,
  roomListSignature,
  GAME_LABELS,
} from '../rooms-list.js';
import { pageInterval, clearPageInterval, pageTimeout, clearPageTimeout, onPageLeave } from '../lifecycle.js';
import { roomTicket } from '../components/room-ticket.js';
import { savedIdentity, loadName, loadAvatar } from '../saved-name.js';

const ROOM_GAMES = ['impostor', 'subasta', 'basta'];

/** The game page that owns the current #app (fallback: state.game). */
function pageGame() {
  const app = typeof document !== 'undefined' ? document.querySelector?.('#app') : null;
  const fromApp = app?.getAttribute?.('data-game') ?? app?.dataset?.game;
  if (ROOM_GAMES.includes(fromApp)) return fromApp;
  if (ROOM_GAMES.includes(state.game)) return state.game;
  return 'impostor';
}

function isDemoRooms() {
  if (!import.meta.env?.DEV) return false;
  if (typeof location === 'undefined') return false;
  return new URLSearchParams(location.search).get('demo') === 'rooms';
}

/**
 * Where a chosen room should go: a saved name joins directly (one tap); without
 * a saved name the player sees the single name/icon screen once. Shared by the
 * game home and the /salas `?sala=CODE` handoff in the game boots.
 */
export function joinDestination(roomCode) {
  const code = String(roomCode ?? '').trim().toUpperCase();
  if (savedIdentity()) return { name: 'join', params: { roomCode: code } };
  return { name: 'name', params: { mode: 'join', roomCode: code } };
}

function consumeQueryParam(key) {
  if (typeof location === 'undefined') return null;
  const params = new URLSearchParams(location.search);
  const raw = params.get(key);
  if (!raw) return null;
  params.delete(key);
  const query = params.toString();
  const next = `${location.pathname}${query ? `?${query}` : ''}${location.hash ?? ''}`;
  if (typeof history !== 'undefined' && typeof history.replaceState === 'function') {
    history.replaceState(history.state ?? null, '', next);
  }
  return raw;
}

/**
 * Consume a pending room join from /salas (`?sala=CODE`) and clean it from the
 * URL so a reload resumes normally. Returns the uppercase room code, or null.
 */
export function consumeJoinRoomCode() {
  const raw = consumeQueryParam('sala');
  if (!raw) return null;
  const code = raw.trim().toUpperCase();
  return code || null;
}

/**
 * Consume a /salas identity edit handoff (`?editar=salas`): the shared name
 * screen opens in edit mode and saves back to the page that sent the player.
 */
export function consumeEditRequest() {
  const raw = consumeQueryParam('editar');
  if (!raw) return null;
  return raw === 'salas' ? 'salas' : 'home';
}

/**
 * Ghost full-screen wallpaper for the per-game home cartelera (Basta notebook /
 * Subasta lot-ticket). Only Basta and Subasta mount it; Impostor keeps its own
 * Mansión Clue background and the global /salas hub mounts none. Pure inline
 * SVG (aria-hidden, no focus), no external assets.
 */
const WALLPAPER_ART = {
  basta: `<svg viewBox="0 0 390 844" preserveAspectRatio="none" fill="none" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <pattern id="basta-ruled" width="390" height="26" patternUnits="userSpaceOnUse">
        <line x1="20" y1="26" x2="370" y2="26" stroke="#4dc9ff" stroke-opacity="0.055"/>
      </pattern>
    </defs>
    <rect x="0" y="72" width="390" height="772" fill="url(#basta-ruled)"/>
    <line x1="56" y1="72" x2="56" y2="820" stroke="#4dc9ff" stroke-opacity="0.05"/>
    <g font-family="system-ui, -apple-system, sans-serif" fill="#4dc9ff" opacity="0.05" font-weight="800">
      <text x="66" y="98" font-size="12">Nombre</text>
      <text x="66" y="150" font-size="12">Flor o fruto</text>
      <text x="66" y="202" font-size="12">Animal</text>
      <text x="66" y="254" font-size="12">Ciudad</text>
      <text x="66" y="306" font-size="12">Cosa</text>
      <text x="66" y="358" font-size="12">Color</text>
    </g>
    <g font-family="system-ui, -apple-system, sans-serif" font-weight="900" fill="none" stroke="#4dc9ff" stroke-opacity="0.06" stroke-width="1.5">
      <text x="206" y="470" font-size="120" transform="rotate(-9 206 470)">A</text>
      <text x="52" y="620" font-size="120" transform="rotate(7 52 620)">Ñ</text>
      <text x="220" y="740" font-size="120" transform="rotate(-6 220 740)">B</text>
    </g>
  </svg>`,
  subasta: `<svg viewBox="0 0 390 844" preserveAspectRatio="none" fill="none" xmlns="http://www.w3.org/2000/svg">
    <g stroke="#f7c948" stroke-opacity="0.07" stroke-width="1.5" stroke-dasharray="4 7">
      <line x1="0" y1="150" x2="390" y2="150"/>
      <line x1="0" y1="320" x2="390" y2="320"/>
      <line x1="0" y1="490" x2="390" y2="490"/>
      <line x1="0" y1="660" x2="390" y2="660"/>
      <line x1="0" y1="812" x2="390" y2="812"/>
    </g>
    <line x1="306" y1="0" x2="306" y2="844" stroke="#f7c948" stroke-opacity="0.05" stroke-dasharray="4 7"/>
    <g font-family="system-ui, -apple-system, sans-serif" fill="#f7c948" opacity="0.05" font-weight="800">
      <rect x="42" y="196" width="96" height="26" rx="5"/>
      <text x="90" y="213" text-anchor="middle" font-size="11" fill="#f7c948">LOTE 12</text>
      <rect x="220" y="364" width="96" height="26" rx="5"/>
      <text x="268" y="381" text-anchor="middle" font-size="11" fill="#f7c948">LOTE 07</text>
      <rect x="42" y="534" width="96" height="26" rx="5"/>
      <text x="90" y="551" text-anchor="middle" font-size="11" fill="#f7c948">LOTE 21</text>
    </g>
    <g stroke="#f7c948" fill="none" stroke-opacity="0.06">
      <circle cx="120" cy="420" r="30"/><circle cx="120" cy="420" r="20"/>
      <circle cx="290" cy="610" r="30"/><circle cx="290" cy="610" r="20"/>
      <circle cx="80" cy="720" r="30"/><circle cx="80" cy="720" r="20"/>
    </g>
    <g font-family="system-ui, -apple-system, sans-serif" fill="#f7c948" opacity="0.07" font-weight="900">
      <text x="120" y="428" text-anchor="middle" font-size="24">$</text>
      <text x="290" y="618" text-anchor="middle" font-size="24">$</text>
      <text x="80" y="728" text-anchor="middle" font-size="24">$</text>
    </g>
  </svg>`,
};

function wallpaperArt(game) {
  const raw = WALLPAPER_ART[game];
  if (!raw) return null;
  const tpl = document.createElement('template');
  tpl.innerHTML = raw.trim();
  const svg = tpl.content?.firstElementChild ?? null;
  if (svg) {
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('data-wallpaper', game);
  }
  return svg;
}

function buildRoomsScreen({
  scope = 'global',
  game = null,
  showCreate = false,
  showFilters = scope === 'global',
  showAllLink = false,
  topbarTitle = null,
  heading = null,
  sub = 'Toca una sala para entrar.',
  onJoin,
  onCreate,
  onEdit,
} = {}) {
  const gameLabel = game ? (GAME_LABELS[game] ?? game) : null;
  // Per-game ghost wallpaper (Basta/Subasta only; Impostor and the global hub
  // mount none). Rendered behind the stage so it never intercepts clicks.
  const wallpaper = wallpaperArt(game);
  // One-shot message (e.g. the host left): show it once, then clear it.
  const notice = state.notice;
  state.notice = null;

  // The saved identity is only shown when this device already has a name; the
  // chip is the way back to the name/icon screen without adding a join step.
  const identity = savedIdentity();
  const identityRow = identity
    ? el(
        'div',
        { class: 'rooms-identity' },
        el(
          'span',
          { class: 'rooms-identity__who' },
          el(
            'span',
            { class: 'player-avatar rooms-identity__avatar', 'aria-hidden': 'true' },
            icons.avatar(identity.avatar, 'ic'),
          ),
          el(
            'span',
            { class: 'rooms-identity__copy' },
            el('span', { class: 'rooms-identity__label' }, 'Jugando como'),
            el('strong', { class: 'rooms-identity__name' }, identity.name),
          ),
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'rooms-identity__change',
            onclick: () => {
              stop();
              onEdit?.();
            },
          },
          'Cambiar',
        ),
      )
    : null;

  let alive = true;
  let pollTimer = null;
  let lastSignature = null;
  let filter = 'all';
  let currentTickets = [];
  let entering = false;
  let channel = null;
  let refreshTimer = null;
  let channelDropped = false;
  let listenersBound = false;

  const listBody = el('div', { class: 'rooms-list__body' });
  const listSection = el(
    'section',
    { class: 'rooms-list', 'aria-label': 'Salas abiertas', 'aria-busy': 'true' },
    el('h2', { class: 'rooms-list__title' }, 'Toca para entrar'),
    listBody,
  );
  const status = el('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' }, '');

  // ---- Filtros de la cartelera global (Todas / Impostor / Subasta / Basta) --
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

  const filters = showFilters
    ? el(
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
        makeChip('basta', 'Basta', 'basta'),
      )
    : null;

  const updateFilters = (tickets) => {
    if (!filters) return;
    const counts = { all: tickets.length, impostor: 0, subasta: 0, basta: 0 };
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
    filters?.setAttribute('hidden', '');
    status.textContent = 'Cargando salas…';
    listBody.replaceChildren(loadingBlock());
  };

  const showEmpty = (gameLabelForFilter = null) => {
    listSection.setAttribute('aria-busy', 'false');
    if (gameLabelForFilter) {
      status.textContent = `No hay salas de ${gameLabelForFilter} abiertas.`;
      listBody.replaceChildren(
        el(
          'div',
          { class: 'rooms-empty' },
          el('span', { class: 'rooms-empty__ic', 'aria-hidden': 'true' }, icons.ticket('ic')),
          el('h2', {}, `No hay salas de ${gameLabelForFilter}`),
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
    filters?.setAttribute('hidden', '');
    currentTickets = [];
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

  const openTicket = (ticket) => {
    // One tap enters; a double tap must not navigate/join twice.
    if (entering) return;
    entering = true;
    stop();
    onJoin(ticket);
  };

  const renderTickets = (tickets) => {
    listSection.setAttribute('aria-busy', 'false');
    status.textContent = `${tickets.length} ${
      tickets.length === 1 ? 'sala abierta' : 'salas abiertas'
    }. Toca una para entrar.`;
    const list = el('ul', { class: 'rooms-tickets' });
    for (const ticket of tickets) {
      list.append(roomTicket(ticket, { onOpen: openTicket }));
    }
    listBody.replaceChildren(list);
  };

  // Game home: only this game's rooms, no chips. Global salas: chips filter locally.
  const renderList = () => {
    updateFilters(currentTickets);
    if (!currentTickets.length) {
      filters?.setAttribute('hidden', '');
      showEmpty();
      return;
    }
    filters?.removeAttribute('hidden');
    const visible =
      scope === 'global' && filter !== 'all'
        ? currentTickets.filter((ticket) => ticket.game === filter)
        : currentTickets;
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

  const onVisibilityChange = () => {
    if (!alive) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    refresh();
  };
  const onWindowFocus = () => {
    if (alive) refresh();
  };
  const onWindowOnline = () => {
    if (alive) refresh();
  };
  const bindRefreshListeners = () => {
    if (listenersBound) return;
    listenersBound = true;
    document.addEventListener?.('visibilitychange', onVisibilityChange);
    if (typeof window !== 'undefined') {
      window.addEventListener?.('focus', onWindowFocus);
      window.addEventListener?.('online', onWindowOnline);
    }
  };
  const unbindRefreshListeners = () => {
    if (!listenersBound) return;
    listenersBound = false;
    document.removeEventListener?.('visibilitychange', onVisibilityChange);
    if (typeof window !== 'undefined') {
      window.removeEventListener?.('focus', onWindowFocus);
      window.removeEventListener?.('online', onWindowOnline);
    }
  };

  const stop = () => {
    alive = false;
    if (pollTimer !== null) {
      clearPageInterval(pollTimer);
      pollTimer = null;
    }
    if (refreshTimer !== null) {
      clearPageTimeout(refreshTimer);
      refreshTimer = null;
    }
    unbindRefreshListeners();
    channel?.unsubscribe?.();
    channel = null;
  };

  const refresh = async () => {
    if (!alive) return;
    try {
      const tickets = await fetchLiveRooms(supabase, scope === 'game' ? { game } : {});
      if (!alive) return;
      apply(tickets);
    } catch {
      // A transient poll failure keeps the painted list; next tick retries.
    }
  };

  const scheduleRefresh = () => {
    if (!alive) return;
    if (refreshTimer !== null) clearPageTimeout(refreshTimer);
    refreshTimer = pageTimeout(() => {
      refreshTimer = null;
      refresh();
    }, 300);
  };

  const startRealtime = () => {
    if (channel || !alive) return;
    bindRefreshListeners();
    channel = freshChannel('rooms-list')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rooms' },
        scheduleRefresh,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'players' },
        scheduleRefresh,
      )
      .subscribe((status) => {
        if (!alive) return;
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          channelDropped = true;
        } else if (status === 'SUBSCRIBED' && channelDropped) {
          channelDropped = false;
          refresh();
        }
      });
  };

  const startPolling = (demo) => {
    if (demo || pollTimer !== null || !alive) return;
    // Realtime is the fast path; this slower poll is the net underneath it.
    pollTimer = pageInterval(refresh, 30000);
  };

  const load = async () => {
    const demo = isDemoRooms();
    if (demo) {
      // Dev-only sample rooms without Supabase.
      if (alive) apply(demoTickets(scope === 'game' ? game : 'all'));
      return;
    }
    bindRefreshListeners();
    try {
      // Anonymous auth first: the anon role cannot select rooms/players.
      await ensurePlayerIdentity();
      if (!alive) return;
      startRealtime();
      const tickets = await fetchLiveRooms(supabase, scope === 'game' ? { game } : {});
      if (!alive) return;
      apply(tickets);
    } catch {
      if (!alive) return;
      showError();
    } finally {
      startPolling(demo);
    }
  };

  const createBtn = showCreate
    ? el(
        'button',
        {
          type: 'button',
          class: 'btn primary rooms-crear',
          onclick: () => {
            if (entering) return;
            entering = true;
            stop();
            onCreate?.();
          },
        },
        el('span', { class: 'rooms-crear__ic', 'aria-hidden': 'true' }, icons.plus('ic')),
        el('span', { class: 'rooms-crear__copy' }, el('strong', {}, 'Crear sala')),
        icons.arrowRight('ic rooms-crear__go'),
      )
    : null;

  const allLink = showAllLink
    ? el(
        'a',
        { class: 'rooms-all-link', href: '/salas/' },
        el('span', {}, 'Ver todas las salas'),
        icons.arrowRight('ic'),
      )
    : null;

  const topbar = topbarTitle
    ? el(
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
          icons.arrowLeft(),
          el('span', {}, 'Juegos'),
        ),
        el('span', { class: 'topbar-title' }, topbarTitle),
        musicButton(),
      )
    : null;

  const screen = el(
    'main',
    {
      class: `screen rooms-screen${scope === 'global' ? ' rooms-hub' : ''}`,
      'data-scope': scope,
      ...(game ? { 'data-game': game } : {}),
    },
    wallpaper ? el('div', { class: 'rooms-wallpaper', 'aria-hidden': 'true' }, wallpaper) : null,
    topbar,
    el(
      'div',
      { class: 'rooms-stage' },
      identityRow,
      el(
        'section',
        {
          class: 'rooms-head',
          ...(heading ? { 'aria-labelledby': 'rooms-title' } : {}),
        },
        el('span', { class: 'rooms-kicker' }, 'Noche de juegos'),
        heading
          ? el(
              'div',
              { class: 'rooms-head__row' },
              el(
                'h1',
                { class: 'rooms-heading', id: 'rooms-title' },
                ...(Array.isArray(heading) ? heading : [heading]),
              ),
            )
          : null,
        el('p', { class: 'rooms-head__sub' }, sub),
      ),
      createBtn,
      allLink,
      notice ? el('p', { class: 'hint status-line', role: 'status' }, notice) : null,
      filters,
      listSection,
    ),
    status,
  );

  onPageLeave(stop);
  showLoading();
  load();
  return screen;
}

registerScreen('home', () => {
  const game = pageGame();
  // Keep the page's game authoritative for Create sala after leaving a room.
  state.game = game;
  const label = GAME_LABELS[game] ?? game;
  return buildRoomsScreen({
    scope: 'game',
    game,
    showCreate: true,
    showAllLink: true,
    topbarTitle: label,
    onJoin: (room) => {
      const destination = joinDestination(room.id);
      go(destination.name, destination.params);
    },
    onCreate: async () => {
      const name = String(loadName() ?? '').trim();
      if (!name) {
        go('name', { mode: 'host' });
        return;
      }
      try {
        // Loaded on demand so the home screen stays light when the phone has
        // no saved name and simply opens the name screen.
        const { hostRoom } = await import('./join.js');
        const result = await hostRoom({ playerName: name, avatar: loadAvatar(), game });
        if (!result.ok) {
          go('name', { mode: 'host', message: result.message });
          return;
        }
        go('lobby');
      } catch {
        go('name', { mode: 'host', message: 'No se pudo crear la sala. Intenta de nuevo.' });
      }
    },
    onEdit: () => go('name', { mode: 'edit' }),
  });
});

/** Mount the global cartelera on the hub's /salas page. */
export function mountSalas(root) {
  const screen = buildRoomsScreen({
    scope: 'global',
    heading: ['¿A qué', el('br'), 'jugamos?'],
    onEdit: () => navigateTo('/impostor/?editar=salas'),
    onJoin: (room) => {
      const params = new URLSearchParams();
      params.set('sala', room.id);
      if (isDemoRooms()) params.set('demo', 'rooms');
      navigateTo(`/${room.game}/?${params.toString()}`);
    },
  });
  root.replaceChildren(screen);
  return screen;
}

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
