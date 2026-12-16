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
import {
  pageInterval,
  clearPageInterval,
  pageTimeout,
  clearPageTimeout,
  onPageLeave,
} from '../../../shared/lifecycle.js';
import { ALL } from '../categories.js';
import { MODES, DEFAULT_MODE, FIXED_CATEGORIES, isMode } from '../modes.js';

const POLL_MS = 6000;
const SPANISH_ALPHABET = 'ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
// Short calm shake before cycling starts, so a guest arriving right after the
// host's roll still catches the whole draw from its beginning (S8).
const PRE_ROLL_MS = 400;
// Decelerating tick schedule (ease-out): sums to 1600ms.
const SPIN_DELAYS = [45, 50, 55, 62, 70, 80, 92, 105, 122, 140, 162, 185, 210, 222];
// A roll is "fresh" for the first-roll animation handoff (reloads after this
// window show the letter settled).
const FRESH_ROLL_MS = 6000;
const ROLL_GENERIC_ERROR = 'No se pudo lanzar el dado. Intenta de nuevo.';
const START_GENERIC_ERROR = 'No se pudo iniciar la partida. Intenta de nuevo.';
const PROTOCOL_ERROR = 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.';
const KNOWN_SPANISH_ERRORS = new Set([
  'No existe la sala',
  'Primero lanza el dado',
  'Modo de juego no válido',
  'Las categorías de la partida no son válidas',
  'La partida ya empezó',
  PROTOCOL_ERROR,
]);
const LABEL_BY_KEY = new Map(ALL.map((category) => [category.key, category.label]));
const FIXED_KEYS = FIXED_CATEGORIES.map((category) => category.key);

function categoryLabel(key) {
  return LABEL_BY_KEY.get(key) ?? String(key);
}

function normalizeLetter(value) {
  if (typeof value !== 'string') return '';
  const letter = value.trim().toUpperCase();
  return /^[A-ZÑ]$/.test(letter) ? letter : '';
}

function rollKey(config) {
  const letter = normalizeLetter(config?.basta_letter);
  if (!letter) return '';
  const stamp = typeof config?.basta_rolled_at === 'string' ? config.basta_rolled_at : '';
  return `${letter}|${stamp}`;
}

/** Round categories from config; classic falls back to its fixed six. */
function roundCategoryKeys(config, modeKey) {
  const raw = Array.isArray(config?.basta_categories)
    ? config.basta_categories.filter((key) => typeof key === 'string' && key.trim())
    : [];
  if (raw.length > 0) return raw;
  return modeKey === 'trad' ? FIXED_KEYS.slice() : [];
}

/** True when the room config roll timestamp is recent enough to animate. */
function isFreshRoll(config, now) {
  const raw = config?.basta_rolled_at;
  const stamp = typeof raw === 'number' ? raw : Date.parse(String(raw ?? ''));
  if (!Number.isFinite(stamp)) return false;
  return Math.abs(now - stamp) <= FRESH_ROLL_MS;
}

/** True when the phone asks for reduced motion: skip the cycling spin. */
function prefersReducedMotion() {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
    );
  } catch {
    return false;
  }
}

/** Known Spanish server messages pass through; technical errors fall back calmly. */
function serverErrorMessage(message, fallback) {
  const clean = String(message ?? '').trim();
  if (/^Hay una versión nueva del juego/i.test(clean)) return PROTOCOL_ERROR;
  if (/^Solo el host puede lanzar el dado$/i.test(clean)) return 'Solo quien creó la sala puede lanzar el dado';
  if (/^Solo el host puede iniciar la partida$/i.test(clean)) return 'Solo quien creó la sala puede iniciar la partida';
  if (KNOWN_SPANISH_ERRORS.has(clean)) return clean;
  return fallback;
}

function setHidden(node, hidden) {
  if (!node) return;
  node.hidden = Boolean(hidden);
  if (hidden) node.setAttribute?.('hidden', '');
  else node.removeAttribute?.('hidden');
}

/**
 * Basta in-game letter screen: follows rooms.config live (realtime + poll net).
 * While the room is still in lobby the host can re-roll the letter as many
 * times as they want or start the round; everyone else sees the shared letter
 * and categories and waits calmly. Playing/result rooms leave for basta-play
 * and basta-result.
 */
registerScreen('basta-game', (params = {}) => {
  const code = state.roomCode;
  const animateOnMount = params?.animate === true;
  const mountedAt = Date.now();
  let roomRow = state.room ?? null;
  let roomState = roomRow?.state ?? null;
  let gone = false;
  let channel = null;
  let pollTimer = null;
  let busy = null; // null | 'roll' | 'start'
  let preRollTimer = null;
  let spinTimer = null;
  let spinToken = 0;
  let spinning = false;
  let hydrated = false;
  let lastRollKey = rollKey(roomRow?.config);
  let lastCategoriesSig = '';
  let suppressEcho = null; // { letter } after a local basta_roll
  let tickParity = false;

  // ---- Topbar -------------------------------------------------------------

  const bar = topbar(() => leaveToLobby(), 'Salir de la sala');
  bar.insertBefore(el('span', { class: 'topbar-title' }, 'Basta'), bar.children[1] ?? null);

  // ---- Letter reveal ------------------------------------------------------

  const modeName = el('strong', { class: 'basta-game-mode-name' });
  const head = el(
    'section',
    { class: 'basta-game-head', 'data-state': 'waiting', 'aria-labelledby': 'basta-letter-title' },
    el('span', { class: 'basta-game-badge' }, icons.sparkles('ic'), 'Letra de la ronda'),
    el('h1', { class: 'basta-game-title', id: 'basta-letter-title' }, 'La letra es…'),
    el(
      'p',
      { class: 'basta-game-mode' },
      el('span', { class: 'basta-game-mode-label' }, 'Modo'),
      modeName,
    ),
  );

  const dieLetter = el('span', { class: 'basta-die-letter' }, '…');
  const dieFace = el(
    'div',
    {
      class: 'basta-die-face',
      role: 'img',
      'aria-label': 'Esperando la letra de la ronda',
    },
    dieLetter,
  );
  const dieCaption = el('span', { class: 'basta-die-caption' }, 'La letra de la ronda');
  const dieTicket = el(
    'section',
    {
      class: 'basta-die-ticket',
      'data-mode': DEFAULT_MODE,
      'data-state': 'waiting',
      'aria-labelledby': 'basta-letter-title',
    },
    el('span', { class: 'basta-die-band', 'aria-hidden': 'true' }),
    dieFace,
    el(
      'div',
      { class: 'basta-die-stub' },
      dieCaption,
    ),
  );

  // ---- Round categories (read-only chips) ---------------------------------

  const categoriesList = el('ul', {
    class: 'basta-cat-list basta-game-cats-list',
    'aria-label': 'Categorías de la ronda',
  });
  const categoriesSection = el(
    'section',
    {
      class: 'basta-game-cats',
      'aria-labelledby': 'basta-game-cats-title',
    },
    el('h2', { class: 'basta-game-cats-title', id: 'basta-game-cats-title' }, 'Categorías'),
    categoriesList,
  );

  const readyCopy = el(
    'p',
    { class: 'basta-game-copy' },
    'Cada palabra empieza con la letra del dado.',
  );

  const waitingText = el('span', {});
  const waiting = el(
    'p',
    { class: 'basta-game-waiting', role: 'status', 'aria-live': 'polite' },
    icons.timer('ic'),
    waitingText,
  );

  // ---- Host actions (only while lobby + letter + host) --------------------

  const rollHint = el(
    'p',
    { class: 'basta-game-hint' },
    'Si la letra no les gusta, tiren de nuevo.',
  );
  const rerollLabel = el('span', {}, 'Tirar de nuevo');
  const rerollBtn = el(
    'button',
    {
      class: 'btn basta-game-reroll',
      type: 'button',
      onclick: () => reroll(),
    },
    icons.refresh('ic'),
    rerollLabel,
  );
  const startLabel = el('span', {}, 'Iniciar partida');
  const startBtn = el(
    'button',
    {
      class: 'btn primary basta-game-start',
      type: 'button',
      onclick: () => startGame(),
    },
    icons.check('ic'),
    startLabel,
  );
  const actionRow = el(
    'div',
    { class: 'basta-game-action-row' },
    rerollBtn,
    startBtn,
  );
  const actions = el('section', {
    class: 'basta-game-actions',
    'aria-label': 'Acciones de quien creó la sala',
  });
  let actionsMounted = false;

  // ---- Status -------------------------------------------------------------

  const statusText = el('span', {});
  const statusLine = el(
    'p',
    { class: 'status-line basta-game-status', role: 'alert' },
    icons.alert('ic'),
    statusText,
  );
  setHidden(statusLine, true);

  const statusMsg = el('p', {
    class: 'sr-only',
    role: 'status',
    'aria-live': 'polite',
  }, '');

  // ---- Helpers ------------------------------------------------------------

  function isHostNow() {
    const hostId = roomRow?.host_id ?? state.room?.host_id;
    if (hostId && state.playerId) return hostId === state.playerId;
    return Boolean(state.isHost);
  }

  function setError(message, source = '') {
    const text = message ?? '';
    statusText.textContent = text;
    setHidden(statusLine, !text);
    statusLine.setAttribute('data-source', source || 'none');
    if (text) statusMsg.textContent = text;
  }

  function syncActions(show) {
    if (show && !actionsMounted) {
      actions.replaceChildren(rollHint, actionRow);
      actionsMounted = true;
    } else if (!show && actionsMounted) {
      actions.replaceChildren();
      actionsMounted = false;
    }
    setHidden(actions, !show);
  }

  function setAttr(node, name, value) {
    if (!node) return;
    const next = String(value);
    if (node.getAttribute?.(name) === next) return;
    node.setAttribute(name, next);
  }

  function setDieState(nextState) {
    setAttr(dieTicket, 'data-state', nextState);
    setAttr(head, 'data-state', nextState);
    dieCaption.textContent = nextState === 'rolling' ? 'Girando la letra…' : 'La letra de la ronda';
  }

  function setDieLetter(value, { rolling = false } = {}) {
    dieLetter.textContent = value;
    if (rolling) {
      tickParity = !tickParity;
      dieLetter.classList.toggle('is-tick-a', tickParity);
      dieLetter.classList.toggle('is-tick-b', !tickParity);
    } else {
      dieLetter.classList.remove('is-tick-a', 'is-tick-b');
    }
  }

  function stopSpin() {
    spinToken += 1;
    if (preRollTimer !== null) {
      clearPageTimeout(preRollTimer);
      preRollTimer = null;
    }
    if (spinTimer !== null) {
      clearPageTimeout(spinTimer);
      spinTimer = null;
    }
    spinning = false;
    return spinToken;
  }

  function randomSpinLetter(avoid) {
    let index = Math.floor(Math.random() * SPANISH_ALPHABET.length);
    if (avoid && SPANISH_ALPHABET[index] === avoid) {
      index = (index + 1) % SPANISH_ALPHABET.length;
    }
    return SPANISH_ALPHABET[index];
  }

  function landLetter(letter) {
    spinning = false;
    spinTimer = null;
    setDieLetter(letter);
    setDieState('ready');
    dieFace.setAttribute('aria-label', `Letra de la ronda: ${letter}`);
  }

  function scheduleSpinTick(token, target, index) {
    if (token !== spinToken || gone) return;
    spinTimer = pageTimeout(() => {
      spinTimer = null;
      if (token !== spinToken || gone) return;
      if (index >= SPIN_DELAYS.length - 1) {
        landLetter(target);
        return;
      }
      setDieLetter(randomSpinLetter(target), { rolling: true });
      scheduleSpinTick(token, target, index + 1);
    }, SPIN_DELAYS[index]);
  }

  function beginCycling(token, target) {
    if (token !== spinToken || gone) return;
    setDieLetter(randomSpinLetter(target), { rolling: true });
    dieFace.setAttribute('aria-label', 'Girando la letra de la ronda');
    scheduleSpinTick(token, target, 0);
  }

  function startSpin(target) {
    const token = stopSpin();
    const letter = normalizeLetter(target);
    if (!letter) {
      setDieLetter('…');
      setDieState('waiting');
      return;
    }
    if (prefersReducedMotion()) {
      landLetter(letter);
      return;
    }
    spinning = true;
    setDieState('rolling');
    // Pre-roll beat: calm shake with the current face, no letter cycling yet.
    dieLetter.classList.remove('is-tick-a', 'is-tick-b');
    dieFace.setAttribute('aria-label', 'Girando la letra de la ronda');
    preRollTimer = pageTimeout(() => {
      preRollTimer = null;
      if (token !== spinToken || gone) return;
      beginCycling(token, letter);
    }, PRE_ROLL_MS);
  }

  function paintCategories(config, modeKey) {
    const keys = roundCategoryKeys(config, modeKey);
    setHidden(categoriesSection, keys.length === 0);
    const sig = keys.map((key) => `${key}:${categoryLabel(key)}`).join('|');
    if (sig === lastCategoriesSig) return;
    lastCategoriesSig = sig;
    categoriesList.replaceChildren(
      ...keys.map((key) =>
        el(
          'li',
          { class: 'basta-cat-chip', 'data-cat': key },
          el('span', {}, categoryLabel(key)),
        ),
      ),
    );
  }

  function paint() {
    const config = roomRow?.config ?? state.room?.config ?? {};
    const modeKey = isMode(config.basta_mode) ? config.basta_mode : DEFAULT_MODE;
    const letter = normalizeLetter(config.basta_letter);
    const host = isHostNow();
    const inLobby = roomState === 'lobby';

    modeName.textContent = MODES[modeKey].name;
    setAttr(dieTicket, 'data-mode', modeKey);
    paintCategories(config, modeKey);
    if (spinning) {
      setDieState('rolling');
    } else if (letter) {
      setDieLetter(letter);
      setDieState('ready');
      dieFace.setAttribute('aria-label', `Letra de la ronda: ${letter}`);
    } else {
      setDieLetter('…');
      setDieState('waiting');
      dieFace.setAttribute('aria-label', 'Esperando la letra de la ronda');
    }

    setHidden(readyCopy, !letter);
    setHidden(statusLine, !statusText.textContent);

    if (letter && inLobby) {
      rerollLabel.textContent = busy === 'roll' ? 'Tirando…' : 'Tirar de nuevo';
      startLabel.textContent = busy === 'start' ? 'Iniciando…' : 'Iniciar partida';
      rerollBtn.disabled = Boolean(busy);
      startBtn.disabled = Boolean(busy);
      if (busy) {
        rerollBtn.setAttribute('aria-busy', busy === 'roll' ? 'true' : 'false');
        startBtn.setAttribute('aria-busy', busy === 'start' ? 'true' : 'false');
      } else {
        rerollBtn.removeAttribute('aria-busy');
        startBtn.removeAttribute('aria-busy');
      }
      syncActions(Boolean(host && !gone));
    } else {
      syncActions(false);
    }

    if (!letter) {
      waitingText.textContent = 'Esperando la letra de la ronda…';
      setHidden(waiting, false);
    } else if (inLobby && !host) {
      waitingText.textContent = 'Esperando…';
      setHidden(waiting, false);
    } else {
      waitingText.textContent = '';
      setHidden(waiting, true);
    }
  }

  function handleRoom(row) {
    if (gone || !row) return;
    roomRow = { ...(roomRow ?? state.room ?? {}), ...row };
    roomState = roomRow.state ?? roomState ?? 'lobby';
    if (row.host_id && state.playerId) {
      state.isHost = row.host_id === state.playerId;
    }
    state.room = { ...(state.room ?? {}), ...roomRow };

    if (roomState === 'playing') {
      routePlay();
      return;
    }
    if (roomState === 'result') {
      routeResult();
      return;
    }

    const letter = normalizeLetter(roomRow.config?.basta_letter);
    if (roomState === 'lobby' && !letter) {
      routeLobby();
      return;
    }

    const nextKey = rollKey(roomRow.config);
    const first = !hydrated;
    hydrated = true;
    if (!nextKey) {
      lastRollKey = '';
      suppressEcho = null;
      if (spinning) stopSpin();
      paint();
      return;
    }
    if (first) {
      lastRollKey = nextKey;
      if (animateOnMount || isFreshRoll(roomRow.config, mountedAt)) startSpin(letter);
      paint();
      return;
    }
    if (nextKey === lastRollKey) {
      paint();
      return;
    }
    if (suppressEcho && suppressEcho.letter === letter) {
      suppressEcho = null;
      lastRollKey = nextKey;
      paint();
      return;
    }
    suppressEcho = null;
    lastRollKey = nextKey;
    startSpin(letter);
    paint();
  }

  // ---- RPC actions --------------------------------------------------------

  async function reroll() {
    if (gone || busy) return;
    if (!isHostNow()) return;
    busy = 'roll';
    setError('');
    paint();
    statusMsg.textContent = 'Tirando de nuevo…';
    const beforeKey = rollKey(roomRow?.config ?? state.room?.config ?? {});
    try {
      const { data, error } = await supabase.rpc('basta_roll', { p_code: code });
      if (gone) return;
      if (error) {
        busy = null;
        paint();
        setError(serverErrorMessage(error.message, ROLL_GENERIC_ERROR), 'roll');
        return;
      }
      const letter = normalizeLetter(data);
      const currentConfig = roomRow?.config ?? state.room?.config ?? {};
      const updatedByRoom = rollKey(currentConfig) !== beforeKey;
      if (letter && !updatedByRoom) {
        const config = { ...currentConfig };
        config.basta_letter = letter;
        config.basta_rolled_at = new Date().toISOString();
        roomRow = { ...(roomRow ?? state.room ?? {}), config };
        state.room = { ...(state.room ?? {}), ...roomRow };
        lastRollKey = rollKey(config);
        suppressEcho = { letter };
        busy = null;
        startSpin(letter);
        paint();
        return;
      }
      busy = null;
      paint();
    } catch (err) {
      if (gone) return;
      busy = null;
      paint();
      setError(serverErrorMessage(err?.message ?? '', ROLL_GENERIC_ERROR), 'roll');
    }
  }

  async function startGame() {
    if (gone || busy) return;
    if (!isHostNow()) return;
    busy = 'start';
    setError('');
    paint();
    statusMsg.textContent = 'Iniciando la partida…';
    try {
      const { error } = await supabase.rpc('basta_start', { p_code: code });
      if (gone) return;
      if (error) {
        busy = null;
        paint();
        setError(serverErrorMessage(error.message, START_GENERIC_ERROR), 'start');
        return;
      }
      roomRow = {
        ...(roomRow ?? state.room ?? {}),
        state: 'playing',
        started_at: new Date().toISOString(),
      };
      roomState = 'playing';
      state.room = { ...(state.room ?? {}), ...roomRow };
      busy = null;
      paint();
      routePlay();
    } catch (err) {
      if (gone) return;
      busy = null;
      paint();
      setError(serverErrorMessage(err?.message ?? '', START_GENERIC_ERROR), 'start');
    }
  }

  // ---- Realtime, polling and cleanup --------------------------------------

  function cleanup() {
    stopSpin();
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
    go('lobby');
  }

  function routePlay() {
    if (gone) return;
    gone = true;
    cleanup();
    go('basta-play', {});
  }

  function routeResult() {
    if (gone) return;
    gone = true;
    cleanup();
    go('basta-result', {});
  }

  function routeHomeGone() {
    if (gone) return;
    gone = true;
    cleanup();
    state.notice = 'Quien creó la sala salió de la sala.';
    leaveRoom().finally(() => go('home'));
  }

  function leaveToLobby() {
    if (gone) return;
    gone = true;
    cleanup();
    leaveRoom().finally(() => go('home'));
  }

  async function pollRoom() {
    if (gone) {
      cleanup();
      return;
    }
    const { data: row, error } = await supabase
      .from('rooms')
      .select('host_id, state, config')
      .eq('id', code)
      .maybeSingle();
    if (gone) return;
    if (error) return; // transient network failure: keep the screen alive
    if (!row) {
      routeHomeGone();
      return;
    }
    handleRoom(row);
  }

  function startRealtime() {
    if (!code) return;
    try {
      channel = freshChannel(`basta-game:${code}`)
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
      // Poll fallback below keeps the letter in sync even without realtime.
    }
    if (state.isHost) {
      startRoomHeartbeat(code);
    } else {
      startHostWatch(code, () => {
        if (gone) return;
        routeHomeGone();
      });
    }
    pollTimer = pageInterval(pollRoom, POLL_MS);
  }

  async function init() {
    if (!code) {
      routeHomeGone();
      return;
    }
    const { data: row, error } = await supabase
      .from('rooms')
      .select('host_id, state, config')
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

  onPageLeave(cleanup);
  paint();
  startRealtime();
  init();

  return el(
    'main',
    { class: 'screen basta-game', 'data-game': 'basta' },
    bar,
    el(
      'div',
      { class: 'stage basta-game-stage' },
      head,
      dieTicket,
      categoriesSection,
      waiting,
      readyCopy,
      actions,
      statusLine,
    ),
    statusMsg,
  );
});
