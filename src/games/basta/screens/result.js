import { registerScreen, go, el, topbar } from '../../../shared/ui.js';
import { supabase, freshChannel } from '../../../shared/supabase.js';
import { icons } from '../../../shared/icons.js';
import {
  state,
  leaveRoom,
  isRoomDeleted,
  startRoomHeartbeat,
  stopRoomHeartbeat,
  startHostWatch,
  stopHostWatch,
} from '../../../shared/state.js';
import { pageInterval, clearPageInterval, onPageLeave } from '../../../shared/lifecycle.js';
import { ALL } from '../categories.js';

const POLL_MS = 6000;
const LABEL_BY_KEY = new Map(ALL.map((category) => [category.key, category.label]));

function categoryLabel(key) {
  return LABEL_BY_KEY.get(key) ?? String(key);
}

function setHidden(node, hidden) {
  if (!node) return;
  node.hidden = Boolean(hidden);
  if (hidden) node.setAttribute?.('hidden', '');
  else node.removeAttribute?.('hidden');
}

function configCategories(config) {
  if (!Array.isArray(config?.basta_categories)) return [];
  return config.basta_categories.filter((key) => typeof key === 'string' && key.trim());
}

function pointsText(points) {
  return `${Number.isFinite(points) ? points : 0} pts`;
}

/**
 * Basta result screen (result): points table from basta_scores, one row per
 * player with each category's points and the total plus the player's answer.
 * Empty/race tables show a calm loading state, never an error screen.
 */
registerScreen('basta-result', () => {
  const code = state.roomCode;
  let roomRow = state.room ?? null;
  let gone = false;
  let channel = null;
  let pollTimer = null;
  let scores = [];
  let hasScores = false;
  let fetching = false;
  let lastConfigSig = '';

  // ---- Topbar -------------------------------------------------------------

  const bar = topbar(() => leaveToLobby(), 'Salir de la sala');
  bar.insertBefore(el('span', { class: 'topbar-title' }, 'Basta'), bar.children[1] ?? null);

  // ---- Header + table container -------------------------------------------

  const head = el(
    'section',
    { class: 'basta-result-head', 'aria-labelledby': 'basta-result-title' },
    el('span', { class: 'basta-kicker' }, 'Puntos'),
    el('h1', { class: 'basta-result-title', id: 'basta-result-title' }, 'Fin de la partida'),
    el('p', { class: 'basta-result-sub' }, 'Así quedaron los puntos de la ronda.'),
  );

  const emptyNote = el(
    'p',
    { class: 'basta-result-empty', role: 'status', 'aria-live': 'polite' },
    'Cargando puntos…',
  );
  const thead = el('thead');
  const tbody = el('tbody');
  const table = el('table', { class: 'basta-scores-table' }, thead, tbody);
  const scroll = el('div', { class: 'basta-scores-scroll' }, table);
  setHidden(scroll, true);

  const statusMsg = el('p', {
    class: 'sr-only',
    role: 'status',
    'aria-live': 'polite',
  }, '');

  function currentConfig() {
    const config = roomRow?.config ?? state.room?.config ?? {};
    return config && typeof config === 'object' ? config : {};
  }

  function categoryKeys(rows) {
    const fromConfig = configCategories(currentConfig());
    if (fromConfig.length > 0) return fromConfig;
    const seen = [];
    for (const row of rows) {
      const category = typeof row?.category === 'string' ? row.category : '';
      if (category && !seen.includes(category)) seen.push(category);
    }
    return seen;
  }

  function paintScores(rows) {
    const list = Array.isArray(rows) ? rows : [];
    scores = list;
    if (list.length === 0) {
      hasScores = false;
      emptyNote.textContent = 'Los puntos aparecerán en un momento.';
      setHidden(emptyNote, false);
      setHidden(scroll, true);
      thead.replaceChildren();
      tbody.replaceChildren();
      return;
    }

    hasScores = true;
    setHidden(emptyNote, true);
    setHidden(scroll, false);
    const keys = categoryKeys(list);
    lastConfigSig = keys.join('|');

    const headerCells = [
      el('th', { class: 'basta-score-head-cell', scope: 'col' }, 'Jugador'),
      ...keys.map((key) =>
        el('th', { class: 'basta-score-head-cell', scope: 'col', 'data-cat': key }, categoryLabel(key)),
      ),
      el('th', { class: 'basta-score-head-cell basta-score-head-total', scope: 'col' }, 'Total'),
    ];
    thead.replaceChildren(el('tr', { class: 'basta-score-head' }, ...headerCells));

    const players = new Map();
    for (const row of list) {
      const id = String(row?.player_id ?? '');
      if (!players.has(id)) {
        players.set(id, {
          id,
          name: typeof row?.name === 'string' && row.name.trim() ? row.name : 'Jugador',
          cells: new Map(),
        });
      }
      if (typeof row?.category === 'string') {
        players.get(id).cells.set(row.category, row);
      }
    }

    const bodyRows = [];
    for (const player of players.values()) {
      let total = 0;
      const cells = [];
      for (const key of keys) {
        const cell = player.cells.get(key);
        const points = Number.isFinite(Number(cell?.points)) ? Number(cell.points) : 0;
        total += points;
        const answer = typeof cell?.answer === 'string' ? cell.answer.trim() : '';
        cells.push(
          el(
            'td',
            { class: 'basta-score-cell', 'data-cat': key },
            el('span', { class: 'basta-score-answer' }, answer || '—'),
            el('span', { class: 'basta-score-points' }, pointsText(points)),
          ),
        );
      }
      bodyRows.push(
        el(
          'tr',
          { class: 'basta-score-row', 'data-player': player.id },
          el('th', { class: 'basta-score-name', scope: 'row' }, player.name),
          ...cells,
          el('td', { class: 'basta-score-total' }, pointsText(total)),
        ),
      );
    }
    tbody.replaceChildren(...bodyRows);
  }

  async function refreshScores() {
    if (gone || !code || fetching) return;
    fetching = true;
    try {
      const { data, error } = await supabase.rpc('basta_scores', { p_code: code });
      if (gone) return;
      if (error) {
        if (!hasScores) {
          emptyNote.textContent = 'Cargando puntos…';
          setHidden(emptyNote, false);
          setHidden(scroll, true);
        }
        return;
      }
      paintScores(Array.isArray(data) ? data : []);
    } catch {
      if (!gone && !hasScores) {
        emptyNote.textContent = 'Cargando puntos…';
        setHidden(emptyNote, false);
        setHidden(scroll, true);
      }
    } finally {
      fetching = false;
    }
  }

  // ---- Navigation, realtime, polling and cleanup --------------------------

  function cleanup() {
    if (pollTimer !== null) {
      clearPageInterval(pollTimer);
      pollTimer = null;
    }
    const ch = channel;
    channel = null;
    try {
      ch?.unsubscribe?.();
    } catch {
      // A channel already torn down is fine.
    }
    if (state.channel === ch) state.channel = null;
    stopRoomHeartbeat();
    stopHostWatch();
  }

  function routeLobby() {
    if (gone) return;
    gone = true;
    cleanup();
    go('lobby', {});
  }

  function routePlay() {
    if (gone) return;
    gone = true;
    cleanup();
    go('basta-play', {});
  }

  function routeHomeGone() {
    if (gone) return;
    gone = true;
    cleanup();
    state.notice = 'El host salió de la sala.';
    leaveRoom().finally(() => go('home'));
  }

  function leaveToLobby() {
    if (gone) return;
    gone = true;
    cleanup();
    leaveRoom().finally(() => go('home'));
  }

  function handleRoom(row) {
    if (gone || !row) return;
    roomRow = { ...(roomRow ?? state.room ?? {}), ...row };
    state.room = { ...(state.room ?? {}), ...roomRow };
    if (row.host_id && state.playerId) {
      state.isHost = row.host_id === state.playerId;
    }
    if (row.state === 'playing') {
      routePlay();
      return;
    }
    if (row.state === 'lobby') {
      routeLobby();
      return;
    }
    if (row.state === 'result') {
      const keys = configCategories(currentConfig()).join('|');
      if (hasScores && keys !== lastConfigSig) {
        paintScores(scores);
      } else if (!hasScores) {
        refreshScores();
      }
    }
  }

  async function pollTick() {
    if (gone) {
      cleanup();
      return;
    }
    const { data: row, error } = await supabase
      .from('rooms')
      .select('state, config')
      .eq('id', code)
      .maybeSingle();
    if (gone) return;
    if (error) return;
    if (!row) {
      routeHomeGone();
      return;
    }
    handleRoom(row);
  }

  function startRealtime() {
    if (!code) return;
    try {
      channel = freshChannel(`basta-result:${code}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${code}` },
          (payload) => {
            if (gone) return;
            if (isRoomDeleted(payload)) {
              routeHomeGone();
              return;
            }
            handleRoom(payload.new);
          },
        )
        .subscribe();
      state.channel = channel;
    } catch {
      // Poll fallback below keeps the room in sync.
    }
    if (state.isHost) {
      startRoomHeartbeat(code);
    } else {
      startHostWatch(code, () => {
        if (gone) return;
        routeHomeGone();
      });
    }
    pollTimer = pageInterval(pollTick, POLL_MS);
  }

  async function init() {
    if (!code) {
      routeHomeGone();
      return;
    }
    const { data: row, error } = await supabase
      .from('rooms')
      .select('state, config')
      .eq('id', code)
      .maybeSingle();
    if (gone) return;
    if (!error) {
      if (!row) {
        routeHomeGone();
        return;
      }
      handleRoom(row);
      return;
    }
    if ((roomRow?.state ?? state.room?.state) === 'result') refreshScores();
  }

  onPageLeave(cleanup);
  startRealtime();
  init();

  return el(
    'main',
    { class: 'screen basta-result-screen', 'data-game': 'basta' },
    bar,
    el('div', { class: 'stage basta-result-stage' }, head, emptyNote, scroll),
    statusMsg,
  );
});
