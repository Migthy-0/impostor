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
import './result.css';

const POLL_MS = 6000;
const MAX_COLUMNS = 4;
const LABEL_BY_KEY = new Map(ALL.map((category) => [category.key, category.label]));
const PROTOCOL_ERROR = 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.';
const NEXT_ROUND_GENERIC = 'No se pudo iniciar otra ronda. Inténtalo de nuevo.';
const SCORE_GENERIC = 'No se pudo cambiar el punto. Inténtalo de nuevo.';
const CONFIRM_GENERIC = 'No se pudieron confirmar los resultados. Inténtalo de nuevo.';
const POINT_OPTIONS = [50, 25, 0];
const CONFIRM_REQUIRED = 'Primero confirma los resultados.';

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

function cellKey(playerId, category) {
  return `${String(playerId)}\u0000${String(category)}`;
}

function answerOf(cell) {
  return typeof cell?.answer === 'string' ? cell.answer.trim() : '';
}

/** Empty answers are always locked at zero, even if a stale row says otherwise. */
function effectivePoints(cell) {
  if (!answerOf(cell)) return 0;
  return pointsOf(cell);
}

/** Friendly Spanish for basta_next_round failures; never exposes «host» or raw server text. */
function nextRoundErrorMessage(message) {
  const clean = String(message ?? '').trim();
  if (/^Hay una versión nueva del juego/i.test(clean)) return PROTOCOL_ERROR;
  if (/no existe la sala/i.test(clean)) return 'La sala ya no existe.';
  if (/todav[íi]a no termina/i.test(clean)) return 'La ronda todavía no termina.';
  if (/confirm/i.test(clean)) return CONFIRM_REQUIRED;
  if (/host|otra ronda/i.test(clean)) return 'Solo quien creó la sala puede iniciar otra ronda.';
  return NEXT_ROUND_GENERIC;
}

/** Friendly Spanish for host score/confirm failures; never exposes «host» or raw server text. */
function reviewErrorMessage(message, action) {
  const clean = String(message ?? '').trim();
  if (/^Hay una versión nueva del juego/i.test(clean)) return PROTOCOL_ERROR;
  if (/no existe la sala/i.test(clean)) return 'La sala ya no existe.';
  if (/host/i.test(clean)) {
    return action === 'confirm'
      ? 'Solo quien creó la sala puede confirmar los resultados.'
      : 'Solo quien creó la sala puede cambiar los puntos.';
  }
  if (action === 'score' && /confirmad|bloquead|cerrad/i.test(clean)) {
    return 'Los resultados ya están confirmados.';
  }
  return action === 'confirm' ? CONFIRM_GENERIC : SCORE_GENERIC;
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
  let refreshQueued = false;
  let refreshPromise = null;
  let lastPaintSig = '';
  let lastStructureSig = '';
  let boardViews = [];
  let cellViews = new Map();
  let totalViews = new Map();
  let paintedRole = '';
  let nextBusy = false;
  let confirmBusy = false;
  const scoreBusy = new Set();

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

  const confirmStateText = el('span', {}, 'Puntos sin confirmar');
  const confirmState = el(
    'p',
    { class: 'basta-fit-confirm-state', role: 'status', 'aria-live': 'polite' },
    icons.info('ic'),
    confirmStateText,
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
  const confirmLabel = el('span', { class: 'basta-fit-cta-copy' }, 'Confirmar resultados');
  const confirmBtn = el(
    'button',
    {
      class: 'basta-fit-cta basta-fit-confirm',
      type: 'button',
      onclick: () => confirmScores(),
    },
    el('span', { class: 'basta-fit-cta-ic', 'aria-hidden': 'true' }, icons.check('ic')),
    confirmLabel,
    icons.arrowRight('ic basta-fit-cta-go'),
  );
  const hostHint = el(
    'p',
    { class: 'basta-fit-dock-hint' },
    'Revisa los puntos, corrige si hace falta y confirma para jugar otra ronda.',
  );
  const hostPanel = el(
    'div',
    { class: 'basta-fit-host-panel' },
    hostHint,
    confirmBtn,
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

  function isConfirmed() {
    return currentConfig().basta_confirmed === true;
  }

  function paintConfirmState() {
    const confirmed = isConfirmed();
    confirmState.classList?.toggle?.('is-confirmed', confirmed);
    confirmState.classList?.toggle?.('is-pending', !confirmed);
    confirmStateText.textContent = confirmed ? 'Resultados confirmados' : 'Puntos sin confirmar';
  }

  function paintRoleState() {
    if (!roomIsHost()) return;
    const confirmed = isConfirmed();
    hostHint.textContent = confirmed
      ? 'Resultados confirmados. Los puntos quedan bloqueados.'
      : 'Revisa los puntos, corrige si hace falta y confirma para jugar otra ronda.';
    confirmBtn.hidden = confirmed;
    confirmBtn.disabled = confirmBusy || confirmed || scoreBusy.size > 0;
    confirmLabel.textContent = confirmBusy ? 'Confirmando…' : 'Confirmar resultados';
    nextBtn.disabled = nextBusy || !confirmed;
    nextLabel.textContent = nextBusy ? 'Preparando…' : 'Jugar otra ronda';
  }

  function paintRole() {
    const role = roomIsHost() ? 'creator' : 'guest';
    if (role !== paintedRole) {
      paintedRole = role;
      rolePanel.replaceChildren(role === 'creator' ? hostPanel : guestPanel);
    }
    paintRoleState();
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

    const cells = new Map();
    const bodyRows = keys.map((key) => {
      const tds = players.map((player) => {
        const pointsEl = el('span', { class: 'basta-fit-points' }, '0');
        const answerEl = el('span', { class: 'basta-fit-answer is-blank' }, '—');
        const td = el(
          'td',
          {
            class: 'basta-fit-cell basta-pt-0 is-locked',
            'data-player': player.id,
            'data-cat': key,
          },
          pointsEl,
          answerEl,
        );
        cells.set(cellKey(player.id, key), {
          td,
          pointsEl,
          answerEl,
          player,
          key,
          controls: null,
          buttons: null,
          correctedEl: null,
        });
        return td;
      });
      return el(
        'tr',
        { class: 'basta-fit-row', 'data-cat': key },
        el('th', { class: 'basta-fit-cat', scope: 'row' }, categoryLabel(key)),
        ...tds,
      );
    });
    const tbody = el('tbody', {}, ...bodyRows);

    const totals = new Map();
    const totalCells = players.map((player) => {
      const valueEl = el('span', {}, '0');
      const td = el(
        'td',
        {
          class: 'basta-fit-total-cell',
          'data-player': player.id,
          'aria-label': `${player.name}: 0 puntos`,
        },
        valueEl,
        el('small', {}, 'pts'),
      );
      totals.set(player.id, { td, valueEl, player });
      return td;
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
    return { el: el('div', { class: classes }, table), cells, totals };
  }

  function paintCorrectedBadge(view, corrected) {
    if (corrected) {
      if (!view.correctedEl) {
        view.correctedEl = el(
          'span',
          { class: 'basta-fit-corrected' },
          icons.edit('ic'),
          el('span', {}, 'Corregido'),
        );
        view.td.append(view.correctedEl);
      }
    } else if (view.correctedEl) {
      view.correctedEl.remove();
      view.correctedEl = null;
    }
  }

  function paintScoreControls(view, player, key, points, blank, host, confirmed) {
    if (!host || blank) {
      if (view.controls) {
        view.controls.remove();
        view.controls = null;
        view.buttons = null;
      }
      return;
    }
    if (!view.controls) {
      const group = el('div', {
        class: 'basta-fit-score-controls',
        role: 'group',
        'aria-label': `Puntos de ${player.name} en ${categoryLabel(key)}`,
      });
      const buttons = new Map();
      for (const value of POINT_OPTIONS) {
        const button = el(
          'button',
          {
            type: 'button',
            class: 'basta-fit-score-btn',
            'data-points': String(value),
            'aria-label': `Asignar ${value} puntos a ${player.name} en ${categoryLabel(key)}`,
            onclick: () => setScore(player.id, key, value),
          },
          String(value),
        );
        buttons.set(value, button);
        group.append(button);
      }
      view.controls = group;
      view.buttons = buttons;
      view.td.append(group);
    }
    const locked = scoreBusy.size > 0 || confirmBusy;
    for (const [value, button] of view.buttons) {
      const selected = value === points;
      button.setAttribute('aria-pressed', selected ? 'true' : 'false');
      button.classList.toggle('is-selected', selected);
      button.disabled = locked || confirmed;
      if (locked || confirmed) button.setAttribute('aria-disabled', 'true');
      else button.removeAttribute('aria-disabled');
    }
  }

  function repaintControlStates() {
    const host = roomIsHost();
    const confirmed = isConfirmed();
    for (const view of cellViews.values()) {
      const player = view.player;
      if (!player) continue;
      const cell = player.cells?.get(view.key);
      paintScoreControls(
        view,
        player,
        view.key,
        effectivePoints(cell),
        answerOf(cell).length === 0,
        host,
        confirmed,
      );
    }
  }

  function updateCell(view, player, key, host, confirmed) {
    const cell = player.cells.get(key);
    const answer = answerOf(cell);
    const blank = answer.length === 0;
    const points = effectivePoints(cell);
    const corrected = !blank && cell?.corrected === true;
    const label = `${player.name}: ${answer || 'sin respuesta'}, ${pointsText(points)}`
      + `${corrected ? ', corregido' : ''}${blank ? ', bloqueado en cero' : ''}`;
    view.td.className = `basta-fit-cell ${pointsClass(points)}`
      + `${corrected ? ' is-corrected' : ''}${blank ? ' is-locked' : ''}`;
    view.td.setAttribute('data-corrected', corrected ? 'true' : 'false');
    view.td.setAttribute('aria-label', label);
    view.pointsEl.textContent = String(points);
    view.answerEl.textContent = answer || '—';
    view.answerEl.className = `basta-fit-answer${answer ? '' : ' is-blank'}`;
    paintCorrectedBadge(view, corrected);
    paintScoreControls(view, player, key, points, blank, host, confirmed);
  }

  function paintScores(rows) {
    const list = Array.isArray(rows) ? rows : [];
    scores = list;
    if (list.length === 0) {
      hasScores = false;
      lastPaintSig = '';
      lastStructureSig = '';
      boardViews = [];
      cellViews = new Map();
      totalViews = new Map();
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

    const listPlayers = [...players.values()];
    const hostId = roomHostId();
    const host = roomIsHost();
    const confirmed = isConfirmed();
    const dataSig = list.map((row) => [
      String(row?.player_id ?? ''),
      String(row?.name ?? ''),
      String(row?.category ?? ''),
      String(row?.answer ?? ''),
      String(pointsOf(row)),
      row?.corrected === true ? '1' : '0',
    ].join('\u0001')).join('\u0002');
    const paintSig = [dataSig, keys.join('\u0001'), hostId, host ? '1' : '0', confirmed ? '1' : '0'].join('\u0003');
    if (paintSig === lastPaintSig && boardViews.length > 0) {
      paintRound();
      return;
    }

    const chunks = [];
    for (let i = 0; i < listPlayers.length; i += MAX_COLUMNS) {
      chunks.push(listPlayers.slice(i, i + MAX_COLUMNS));
    }
    const structureSig = [
      keys.join('\u0001'),
      listPlayers.map((player) => `${player.id}:${player.name}`).join('\u0002'),
      hostId,
    ].join('\u0003');
    if (structureSig !== lastStructureSig || boardViews.length !== chunks.length) {
      const views = chunks.map((chunk) => buildBoard(chunk, keys, chunks.length, hostId));
      boardViews = views.map((view) => view.el);
      cellViews = new Map();
      totalViews = new Map();
      for (const view of views) {
        for (const [id, cellView] of view.cells) cellViews.set(id, cellView);
        for (const [id, totalView] of view.totals) totalViews.set(id, totalView);
      }
      boards.replaceChildren(...boardViews);
      lastStructureSig = structureSig;
    }

    for (const player of listPlayers) {
      for (const key of keys) {
        const view = cellViews.get(cellKey(player.id, key));
        if (!view) continue;
        view.player = player;
        updateCell(view, player, key, host, confirmed);
      }
      const totalView = totalViews.get(player.id);
      if (totalView) {
        let total = 0;
        for (const key of keys) total += effectivePoints(player.cells.get(key));
        totalView.player = player;
        totalView.td.setAttribute('aria-label', `${player.name}: ${pointsText(total)}`);
        totalView.valueEl.textContent = String(total);
      }
    }

    setHidden(boards, false);
    setHidden(fitNote, false);
    lastPaintSig = paintSig;
    paintRound();
  }

  function repaintCell(playerId, category) {
    const view = cellViews.get(cellKey(playerId, category));
    if (!view) return;
    updateCell(view, view.player, category, roomIsHost(), isConfirmed());
  }

  function refreshScores() {
    if (gone || !code) return Promise.resolve();
    if (fetching) {
      refreshQueued = true;
      return refreshPromise ?? Promise.resolve();
    }
    fetching = true;
    refreshPromise = (async () => {
      try {
        do {
          refreshQueued = false;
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
              continue;
            }
            paintScores(Array.isArray(data) ? data : []);
          } catch {
            if (!gone && !hasScores) {
              emptyNote.textContent = 'Cargando puntos…';
              setHidden(emptyNote, false);
              setHidden(boards, true);
              setHidden(fitNote, true);
            }
          }
        } while (refreshQueued && !gone);
      } finally {
        fetching = false;
        refreshPromise = null;
      }
    })();
    return refreshPromise;
  }

  // ---- Next round / exit actions -----------------------------------------

  function showStatus(message) {
    const calm = message || '';
    statusText.textContent = calm;
    setHidden(statusLine, !calm);
    if (calm) statusMsg.textContent = calm;
  }

  function setNextError(message) {
    showStatus(message ? nextRoundErrorMessage(message) : '');
  }

  function paintNextBusy() {
    paintRoleState();
  }

  async function nextRound() {
    if (gone || nextBusy) return;
    if (!roomIsHost()) return;
    if (!isConfirmed()) {
      showStatus(CONFIRM_REQUIRED);
      paintRoleState();
      return;
    }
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

  function markConfirmed() {
    const base = roomRow ?? state.room ?? {};
    const config = { ...(base.config ?? state.room?.config ?? {}), basta_confirmed: true };
    roomRow = { ...base, config };
    state.room = { ...(state.room ?? {}), ...roomRow, config };
    paintConfirmState();
    paintRoleState();
    if (hasScores) paintScores(scores);
  }

  async function confirmScores() {
    if (gone || confirmBusy || scoreBusy.size > 0 || !roomIsHost() || isConfirmed()) return;
    confirmBusy = true;
    showStatus('');
    repaintControlStates();
    paintRoleState();
    try {
      const { error } = await supabase.rpc('basta_confirm_scores', { p_code: code });
      if (gone) return;
      if (error) {
        const message = String(error.message ?? '');
        if (/ya\s+.*confirmad/i.test(message)) {
          markConfirmed();
          return;
        }
        showStatus(reviewErrorMessage(message, 'confirm'));
        return;
      }
      markConfirmed();
      refreshScores();
    } catch (err) {
      if (gone) return;
      showStatus(reviewErrorMessage(err?.message ?? '', 'confirm'));
    } finally {
      if (!gone) {
        confirmBusy = false;
        repaintControlStates();
        paintRoleState();
      }
    }
  }

  async function setScore(playerId, category, value) {
    if (gone || !code || !roomIsHost() || isConfirmed() || confirmBusy || scoreBusy.size > 0) return;
    const row = scores.find((item) =>
      String(item?.player_id ?? '') === String(playerId) && item?.category === category);
    if (!answerOf(row)) return;
    const key = cellKey(playerId, category);
    scoreBusy.add(key);
    repaintControlStates();
    paintRoleState();
    showStatus('');
    try {
      const { error } = await supabase.rpc('basta_set_score', {
        p_code: code,
        p_player: playerId,
        p_category: category,
        p_points: value,
      });
      if (gone) return;
      if (error) {
        showStatus(reviewErrorMessage(error.message, 'score'));
        return;
      }
      await refreshScores();
    } catch (err) {
      if (gone) return;
      showStatus(reviewErrorMessage(err?.message ?? '', 'score'));
    } finally {
      if (!gone) {
        scoreBusy.delete(key);
        repaintCell(playerId, category);
        repaintControlStates();
        paintRoleState();
      }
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
    if (row.config) applyConfig(row.config);
    paintConfirmState();
    paintRole();
    if (row.state === 'playing') {
      routePlay();
      return;
    }
    if (row.state === 'lobby') {
      routeLobby();
      return;
    }
    if (row.state === 'result') {
      refreshScores();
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
  paintConfirmState();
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
      confirmState,
      emptyNote,
      boards,
      fitNote,
    ),
    statusMsg,
    dock,
  );
});
