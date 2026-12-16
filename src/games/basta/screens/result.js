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
import { MODES, DEFAULT_MODE, isMode } from '../modes.js';

const POLL_MS = 6000;
const MAX_COLUMNS = 4;
const LABEL_BY_KEY = new Map(ALL.map((category) => [category.key, category.label]));
const PROTOCOL_ERROR = 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.';
const NEXT_ROUND_GENERIC = 'No se pudo iniciar otra ronda. Inténtalo de nuevo.';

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

function normalizeLetter(value) {
  if (typeof value !== 'string') return '';
  const letter = value.trim().toUpperCase();
  return /^[A-ZÑ]$/.test(letter) ? letter : '';
}

function pointsOf(cell) {
  return Number.isFinite(Number(cell?.points)) ? Number(cell.points) : 0;
}

function pointsClass(points) {
  if (points >= 50) return 'basta-pt-50';
  if (points >= 25) return 'basta-pt-25';
  return 'basta-pt-0';
}

function pointsText(points) {
  return `${points} ${points === 1 ? 'punto' : 'puntos'}`;
}

/** Friendly Spanish for basta_next_round failures; never exposes «host» or raw server text. */
function nextRoundErrorMessage(message) {
  const clean = String(message ?? '').trim();
  if (/^Hay una versión nueva del juego/i.test(clean)) return PROTOCOL_ERROR;
  if (/no existe la sala/i.test(clean)) return 'La sala ya no existe.';
  if (/todav[íi]a no termina/i.test(clean)) return 'La ronda todavía no termina.';
  if (/host|otra ronda/i.test(clean)) return 'Solo quien creó la sala puede iniciar otra ronda.';
  return NEXT_ROUND_GENERIC;
}

/**
 * Basta result screen (result): stacked points table from basta_scores
 * (categories as rows, one column per player with points and the answer as a
 * small caption, totals row at the bottom). The room creator can start
 * another round (basta_next_round → lobby); guests wait calmly and are routed
 * automatically when the room flips back to lobby. Empty/race tables stay calm.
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
  let nextBusy = false;

  const initialConfig = roomRow?.config ?? state.room?.config ?? {};
  let modeKey = isMode(initialConfig.basta_mode) ? initialConfig.basta_mode : DEFAULT_MODE;
  let letter = normalizeLetter(initialConfig.basta_letter);

  // ---- Topbar -------------------------------------------------------------

  const bar = topbar(() => leaveRoomAction(), 'Salir de la sala');
  bar.insertBefore(el('span', { class: 'topbar-title' }, 'Basta'), bar.children[1] ?? null);

  // ---- Header + round strip ----------------------------------------------

  const head = el(
    'section',
    { class: 'basta-result-head', 'aria-labelledby': 'basta-result-title' },
    el('span', { class: 'basta-kicker' }, 'Puntos'),
    el('h1', { class: 'basta-result-title', id: 'basta-result-title' }, 'Fin de la partida'),
    el('p', { class: 'basta-result-sub' }, 'Así quedaron los puntos de la ronda.'),
  );

  const stampLetter = el('span', { class: 'basta-fit-stamp-letter', 'aria-hidden': 'true' }, '…');
  const stamp = el(
    'div',
    { class: 'basta-fit-stamp', role: 'img', 'aria-label': 'Letra de la ronda' },
    el('span', { class: 'basta-fit-stamp-lab', 'aria-hidden': 'true' }, 'Letra'),
    stampLetter,
  );
  const modeChip = el('span', { class: 'basta-fit-mode-chip' }, MODES[modeKey].name);
  const modeCount = el('span', { class: 'basta-fit-mode-count' }, '');
  const roundLine = el('p', { class: 'basta-fit-round-line' });
  const round = el(
    'section',
    { class: 'basta-fit-round', 'aria-label': 'Ronda jugada' },
    stamp,
    el(
      'div',
      { class: 'basta-fit-round-meta' },
      el('p', { class: 'basta-fit-mode' }, modeChip, modeCount),
      roundLine,
    ),
  );

  // ---- Points table container --------------------------------------------

  const emptyNote = el(
    'p',
    { class: 'basta-result-empty', role: 'status', 'aria-live': 'polite' },
    'Cargando puntos…',
  );
  const boards = el('div', { class: 'basta-fit-boards' });
  const fitNote = el(
    'p',
    { class: 'basta-fit-note' },
    'Cada número es el puntaje de la categoría; la línea pequeña guarda la respuesta.',
  );
  setHidden(boards, true);
  setHidden(fitNote, true);

  const statusText = el('span', {});
  const statusLine = el(
    'p',
    { class: 'status-line basta-result-status', role: 'status', 'aria-live': 'polite' },
    icons.alert('ic'),
    statusText,
  );
  setHidden(statusLine, true);

  const statusMsg = el('p', {
    class: 'sr-only',
    role: 'status',
    'aria-live': 'polite',
  }, '');

  // ---- Dock: creator action, guest waiting note, leave --------------------

  const nextLabel = el('span', { class: 'basta-fit-cta-copy' }, 'Jugar otra ronda');
  const nextBtn = el(
    'button',
    {
      class: 'basta-fit-cta',
      type: 'button',
      onclick: () => nextRound(),
    },
    el('span', { class: 'basta-fit-cta-ic', 'aria-hidden': 'true' }, icons.refresh('ic')),
    nextLabel,
    icons.arrowRight('ic basta-fit-cta-go'),
  );
  const hostPanel = el(
    'div',
    { class: 'basta-fit-host-panel' },
    el(
      'p',
      { class: 'basta-fit-dock-hint' },
      'Se limpian las respuestas, «Terminé» y la letra; el modo se queda.',
    ),
    nextBtn,
  );
  const guestPanel = el(
    'div',
    { class: 'basta-fit-waiting', role: 'status', 'aria-live': 'polite' },
    icons.timer('ic'),
    el(
      'span',
      { class: 'basta-fit-waiting-copy' },
      el('strong', {}, 'Esperando…'),
      el('small', {}, 'Te llevamos a la sala en cuanto se inicie otra ronda.'),
    ),
  );
  const leaveBtn = el(
    'button',
    {
      class: 'btn ghost basta-fit-leave',
      type: 'button',
      onclick: () => leaveRoomAction(),
    },
    icons.leave('ic'),
    el('span', {}, 'Salir de la sala'),
  );
  const rolePanel = el('div', { class: 'basta-fit-role-panel' });
  const dock = el(
    'div',
    { class: 'dock basta-fit-dock' },
    rolePanel,
    statusLine,
    leaveBtn,
  );

  // ---- State helpers ------------------------------------------------------

  function currentConfig() {
    const config = roomRow?.config ?? state.room?.config ?? {};
    return config && typeof config === 'object' ? config : {};
  }

  function roomIsHost() {
    const row = roomRow ?? state.room ?? null;
    if (row?.host_id && state.playerId) return row.host_id === state.playerId;
    return Boolean(state.isHost);
  }

  function roomHostId() {
    const row = roomRow ?? state.room ?? null;
    return typeof row?.host_id === 'string' ? row.host_id : '';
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

  function paintRole() {
    rolePanel.replaceChildren(roomIsHost() ? hostPanel : guestPanel);
  }

  function paintRound() {
    const keys = hasScores ? categoryKeys(scores) : configCategories(currentConfig());
    modeChip.textContent = MODES[modeKey].name;
    const count = keys.length;
    modeCount.textContent = count > 0
      ? `${count} ${count === 1 ? 'categoría' : 'categorías'}`
      : '';
    stampLetter.textContent = letter || '…';
    stamp.setAttribute(
      'aria-label',
      letter ? `Letra de la ronda: ${letter}` : 'Letra de la ronda pendiente',
    );
    if (letter) {
      roundLine.replaceChildren(
        'Empieza con ',
        el('strong', {}, letter),
        ': repetida 25 pts, única 50 pts.',
      );
    } else {
      roundLine.replaceChildren('Repetida 25 pts, única 50 pts.');
    }
  }

  function applyConfig(config) {
    const cfg = config && typeof config === 'object' ? config : {};
    modeKey = isMode(cfg.basta_mode) ? cfg.basta_mode : DEFAULT_MODE;
    letter = normalizeLetter(cfg.basta_letter);
    paintRound();
  }

  // ---- Table painting -----------------------------------------------------

  function buildBoard(chunk, keys, boardCount, hostId) {
    const players = chunk.map((player, index) => ({ ...player, slot: index }));
    const tableCaption = el(
      'caption',
      { class: 'sr-only' },
      `Puntos por categoría y jugador. ${MODES[modeKey].name}${letter ? `, letra ${letter}` : ''}.`,
    );
    const colgroup = el(
      'colgroup',
      {},
      el('col', { class: 'c-cat' }),
      ...players.map(() => el('col')),
    );

    const playerHeads = players.map((player) => {
      const isCreator = Boolean(hostId && player.id === hostId);
      return el(
        'th',
        {
          class: 'basta-fit-player',
          scope: 'col',
          'data-player': player.id,
          'data-slot': String(player.slot),
        },
        el(
          'span',
          { class: 'basta-fit-phead' },
          el('span', { class: 'basta-fit-pdot', 'aria-hidden': 'true' }),
          el('span', { class: 'basta-fit-pname' }, player.name),
        ),
        isCreator
          ? el(
            'span',
            { class: 'basta-fit-ptag' },
            icons.crown('ic'),
            el('span', {}, 'Creador'),
          )
          : null,
      );
    });
    const thead = el(
      'thead',
      {},
      el(
        'tr',
        { class: 'basta-fit-head-row' },
        el('th', { class: 'basta-fit-th-cat', scope: 'col' }, 'Categoría'),
        ...playerHeads,
      ),
    );

    const bodyRows = keys.map((key) => {
      const cells = players.map((player) => {
        const cell = player.cells.get(key);
        const points = pointsOf(cell);
        const answer = typeof cell?.answer === 'string' ? cell.answer.trim() : '';
        const label = `${player.name}: ${answer || 'sin respuesta'}, ${pointsText(points)}`;
        return el(
          'td',
          {
            class: `basta-fit-cell ${pointsClass(points)}`,
            'aria-label': label,
          },
          el('span', { class: 'basta-fit-points' }, String(points)),
          el(
            'span',
            { class: `basta-fit-answer${answer ? '' : ' is-blank'}` },
            answer || '—',
          ),
        );
      });
      return el(
        'tr',
        { class: 'basta-fit-row', 'data-cat': key },
        el('th', { class: 'basta-fit-cat', scope: 'row' }, categoryLabel(key)),
        ...cells,
      );
    });
    const tbody = el('tbody', {}, ...bodyRows);

    const totalCells = players.map((player) => {
      let total = 0;
      for (const key of keys) total += pointsOf(player.cells.get(key));
      return el(
        'td',
        {
          class: 'basta-fit-total-cell',
          'data-player': player.id,
          'aria-label': `${player.name}: ${pointsText(total)}`,
        },
        el('span', {}, String(total)),
        el('small', {}, 'pts'),
      );
    });
    const tfoot = el(
      'tfoot',
      {},
      el(
        'tr',
        { class: 'basta-fit-total-row' },
        el('th', { scope: 'row' }, 'Total'),
        ...totalCells,
      ),
    );

    const table = el('table', { class: 'basta-fit-table' }, tableCaption, colgroup, thead, tbody, tfoot);
    const classes = boardCount === 1 ? 'basta-fit-board basta-fit-board--single' : 'basta-fit-board';
    return el('div', { class: classes }, table);
  }

  function paintScores(rows) {
    const list = Array.isArray(rows) ? rows : [];
    scores = list;
    if (list.length === 0) {
      hasScores = false;
      emptyNote.textContent = 'Los puntos aparecerán en un momento.';
      setHidden(emptyNote, false);
      setHidden(boards, true);
      setHidden(fitNote, true);
      boards.replaceChildren();
      paintRound();
      return;
    }

    hasScores = true;
    setHidden(emptyNote, true);
    const keys = categoryKeys(list);
    lastConfigSig = keys.join('|');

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

    const chunks = [];
    const listPlayers = [...players.values()];
    for (let i = 0; i < listPlayers.length; i += MAX_COLUMNS) {
      chunks.push(listPlayers.slice(i, i + MAX_COLUMNS));
    }
    const hostId = roomHostId();
    const built = chunks.map((chunk) => buildBoard(chunk, keys, chunks.length, hostId));
    boards.replaceChildren(...built);
    setHidden(boards, false);
    setHidden(fitNote, false);
    paintRound();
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
          setHidden(boards, true);
          setHidden(fitNote, true);
        }
        return;
      }
      paintScores(Array.isArray(data) ? data : []);
    } catch {
      if (!gone && !hasScores) {
        emptyNote.textContent = 'Cargando puntos…';
        setHidden(emptyNote, false);
        setHidden(boards, true);
        setHidden(fitNote, true);
      }
    } finally {
      fetching = false;
    }
  }

  // ---- Next round / exit actions -----------------------------------------

  function setNextError(message) {
    const calm = message ? nextRoundErrorMessage(message) : '';
    statusText.textContent = calm;
    setHidden(statusLine, !calm);
    if (calm) statusMsg.textContent = calm;
  }

  function paintNextBusy() {
    nextBtn.disabled = nextBusy;
    nextLabel.textContent = nextBusy ? 'Preparando…' : 'Jugar otra ronda';
  }

  async function nextRound() {
    if (gone || nextBusy) return;
    nextBusy = true;
    paintNextBusy();
    setNextError('');
    try {
      const { error } = await supabase.rpc('basta_next_round', { p_code: code });
      if (gone) return;
      if (error) {
        nextBusy = false;
        paintNextBusy();
        setNextError(error.message);
        return;
      }
      routeLobby();
    } catch (err) {
      if (gone) return;
      nextBusy = false;
      paintNextBusy();
      setNextError(err?.message ?? '');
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
    state.notice = 'La persona que creó la sala salió.';
    leaveRoom().finally(() => go('home'));
  }

  function leaveRoomAction() {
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
    paintRole();
    if (row.config) applyConfig(row.config);
    if (row.state === 'playing') {
      routePlay();
      return;
    }
    if (row.state === 'lobby') {
      routeLobby();
      return;
    }
    if (row.state === 'result') {
      const keys = categoryKeys(scores).join('|');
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
      .select('state, config, host_id')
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
      .select('state, config, host_id')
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
  applyConfig(initialConfig);
  paintRole();
  paintNextBusy();
  startRealtime();
  init();

  return el(
    'main',
    { class: 'screen basta-result-screen has-dock', 'data-game': 'basta' },
    bar,
    el(
      'div',
      { class: 'stage basta-result-stage' },
      head,
      round,
      emptyNote,
      boards,
      fitNote,
    ),
    statusMsg,
    dock,
  );
});
