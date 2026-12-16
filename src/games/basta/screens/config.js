import { registerScreen, go, el, topbar } from '../../../shared/ui.js';
import { supabase, freshChannel } from '../../../shared/supabase.js';
import { icons } from '../../../shared/icons.js';
import {
  state,
  isRoomDeleted,
  startRoomHeartbeat,
  stopRoomHeartbeat,
} from '../../../shared/state.js';
import { onPageLeave } from '../../../shared/lifecycle.js';
import { MODES, MODE_LIST, DEFAULT_MODE, isMode } from '../modes.js';

const SAVE_ERROR = 'No se pudo guardar la configuración. Intenta de nuevo.';
const ROLL_GENERIC_ERROR = 'No se pudo lanzar el dado. Intenta de nuevo.';
const ROLL_KNOWN_ERRORS = new Set([
  'No existe la sala',
  'Solo el host puede lanzar el dado',
  'La partida ya empezó',
  'Hay una versión nueva del juego. Recarga la página para entrar a la sala.',
]);

/** Only known Spanish server messages reach the UI; technical errors fall back. */
function rollErrorMessage(message) {
  const clean = String(message ?? '').trim();
  if (/^Hay una versión nueva del juego/i.test(clean)) {
    return 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.';
  }
  if (ROLL_KNOWN_ERRORS.has(clean)) return clean;
  return ROLL_GENERIC_ERROR;
}

function normalizeLetter(value) {
  if (typeof value !== 'string') return '';
  const letter = value.trim().toUpperCase();
  return /^[A-ZÑ]$/.test(letter) ? letter : '';
}

function setHidden(node, hidden) {
  if (!node) return;
  node.hidden = Boolean(hidden);
  if (hidden) node.setAttribute?.('hidden', '');
  else node.removeAttribute?.('hidden');
}

/**
 * Basta config (host): choose Basta tradicional / Revoltijo and roll the one
 * shared letter die. The selected mode and game key are merged into the room
 * config before basta_roll runs; the RPC itself flips the room to playing.
 */
registerScreen('basta-config', () => {
  const code = state.roomCode;
  let selectedMode = isMode(state.room?.config?.basta_mode)
    ? state.room.config.basta_mode
    : DEFAULT_MODE;
  let rolling = false;
  let left = false;
  let leaving = false;
  let watcher = null;
  let errorMessage = '';
  let errorSource = null;
  let queueDepth = 0;
  let saveQueue = Promise.resolve(true);

  // ---- Poster head --------------------------------------------------------

  const head = el(
    'section',
    { class: 'basta-config-head', 'aria-labelledby': 'basta-mode-title' },
    el('span', { class: 'basta-kicker' }, 'Modo de juego'),
    el('h1', { class: 'basta-config-heading', id: 'basta-mode-title' }, 'Elige tu modo'),
    el('p', { class: 'basta-config-sub' }, 'Elige uno y mira lo que trae tu ronda.'),
  );

  // ---- Segmented mode control (radiogroup) --------------------------------

  const radios = MODE_LIST.map((info) =>
    el(
      'button',
      {
        class: `basta-seg-opt basta-seg-opt--${info.id}`,
        type: 'button',
        role: 'radio',
        'data-mode': info.id,
        'aria-checked': info.id === selectedMode ? 'true' : 'false',
        tabindex: info.id === selectedMode ? '0' : '-1',
        onclick: () => chooseMode(info.id),
      },
      el(
        'span',
        { class: 'basta-seg-head' },
        el('span', { class: 'basta-seg-title' }, info.name),
        el('span', { class: 'basta-seg-check', 'aria-hidden': 'true' }, icons.check('ic')),
      ),
      el('span', { class: 'basta-seg-sub' }, info.line),
    ),
  );

  const group = el(
    'div',
    {
      class: 'basta-segmented',
      role: 'radiogroup',
      'aria-labelledby': 'basta-mode-title',
      'aria-orientation': 'horizontal',
      onkeydown: onGroupKeydown,
    },
    ...radios,
  );

  // ---- Letter hint ticket -------------------------------------------------

  const hint = el(
    'section',
    { class: 'basta-config-hint', 'aria-label': 'Cómo se elige la letra' },
    el('span', { class: 'basta-letter-tile', 'aria-hidden': 'true' }, '?'),
    el(
      'p',
      { class: 'basta-config-hint-copy' },
      'La letra se sortea al empezar la ronda.',
    ),
  );

  // ---- Dock: hint, giant roll button, calm status --------------------------

  const dockHint = el('p', { class: 'start-hint basta-config-dock-hint', role: 'status' });
  const rollLabel = el('span', { class: 'basta-start-copy' }, 'Lanzar dado');
  const rollBtn = el(
    'button',
    {
      class: 'basta-start-btn',
      id: 'basta-roll',
      type: 'button',
      onclick: () => rollDice(),
    },
    el('span', { class: 'basta-start-ic', 'aria-hidden': 'true' }, icons.sparkles('ic')),
    rollLabel,
    icons.arrowRight('ic basta-start-go'),
  );

  const statusText = el('span', {});
  const statusLine = el(
    'p',
    { class: 'status-line basta-config-status', role: 'alert' },
    icons.alert('ic'),
    statusText,
  );
  setHidden(statusLine, true);

  const statusMsg = el('p', {
    class: 'sr-only',
    id: 'status-msg',
    role: 'status',
    'aria-live': 'polite',
  }, '');

  const bar = topbar(() => leaveToLobby(), 'Volver');
  bar.insertBefore(el('span', { class: 'topbar-title' }, 'Basta'), bar.children[1] ?? null);

  // ---- Painting -----------------------------------------------------------

  function setError(message, source = '') {
    errorMessage = message ?? '';
    errorSource = errorMessage ? source : null;
    statusText.textContent = errorMessage;
    setHidden(statusLine, !errorMessage);
    if (errorMessage) statusMsg.textContent = errorMessage;
  }

  function paintModes() {
    for (const radio of radios) {
      const on = radio.getAttribute('data-mode') === selectedMode;
      radio.setAttribute('aria-checked', on ? 'true' : 'false');
      radio.setAttribute('tabindex', on ? '0' : '-1');
    }
    dockHint.textContent = MODES[selectedMode].hint;
  }

  function paintRoll() {
    rollBtn.disabled = rolling;
    if (rolling) rollBtn.setAttribute('aria-busy', 'true');
    else rollBtn.removeAttribute('aria-busy');
    rollLabel.textContent = rolling ? 'Lanzando…' : 'Lanzar dado';
  }

  function chooseMode(key, { focus = false } = {}) {
    if (left || !MODES[key]) return;
    const changed = key !== selectedMode;
    selectedMode = key;
    paintModes();
    if (focus) {
      const target = radios.find((radio) => radio.getAttribute('data-mode') === key);
      target?.focus?.();
    }
    if (!changed) return;
    statusMsg.textContent = `Modo seleccionado: ${MODES[key].name}.`;
    enqueueSave(key);
  }

  function onGroupKeydown(event) {
    let current = radios.indexOf(document.activeElement);
    if (current === -1) {
      current = radios.findIndex((radio) => radio.getAttribute('data-mode') === selectedMode);
    }
    if (current === -1) current = 0;
    let next = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % radios.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = (current - 1 + radios.length) % radios.length;
    } else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = radios.length - 1;
    if (next === null) return;
    event.preventDefault?.();
    chooseMode(radios[next].getAttribute('data-mode'), { focus: true });
  }

  // ---- Room persistence (always merge into a fresh read) -------------------

  async function persistConfig(mode) {
    if (!code || left) return false;
    try {
      const { data: room, error: readErr } = await supabase
        .from('rooms')
        .select('config')
        .eq('id', code)
        .maybeSingle();
      if (left) return false;
      if (readErr || !room) return false;

      const base = room.config && typeof room.config === 'object' ? room.config : {};
      const config = { ...base, game: 'basta', basta_mode: mode };
      const { error: writeErr } = await supabase
        .from('rooms')
        .update({ config })
        .eq('id', code);
      if (left) return false;
      if (writeErr) return false;

      state.room = { ...(state.room ?? {}), config };
      return true;
    } catch {
      return false;
    }
  }

  function enqueueSave(mode) {
    queueDepth += 1;
    const run = async () => {
      if (left) return false;
      const ok = await persistConfig(mode);
      if (!left && ok && errorSource === 'save') setError('');
      return ok;
    };
    const task = saveQueue.then(run, run).then(
      (ok) => {
        queueDepth -= 1;
        if (!left && !ok) setError(SAVE_ERROR, 'save');
        return ok;
      },
      () => {
        queueDepth -= 1;
        if (!left) setError(SAVE_ERROR, 'save');
        return false;
      },
    );
    saveQueue = task;
    return task;
  }

  // ---- Roll the shared letter die ------------------------------------------

  async function rollDice() {
    if (rolling || left) return;
    if (!state.isHost) {
      routeAway('lobby');
      return;
    }
    rolling = true;
    setError('');
    paintRoll();
    statusMsg.textContent = 'Lanzando el dado…';
    try {
      const saved = await enqueueSave(selectedMode);
      if (left) return;
      if (!saved) {
        rolling = false;
        paintRoll();
        setError(SAVE_ERROR, 'roll');
        return;
      }

      const { data, error } = await supabase.rpc('basta_roll', { p_code: code });
      if (left) return;
      if (error) {
        rolling = false;
        paintRoll();
        setError(rollErrorMessage(error.message), 'roll');
        return;
      }

      const letter = normalizeLetter(data);
      const config = {
        ...(state.room?.config ?? {}),
        game: 'basta',
        basta_mode: selectedMode,
        ...(letter ? { basta_letter: letter, basta_rolled_at: new Date().toISOString() } : {}),
      };
      // basta_roll keeps the room in lobby with the letter; basta-game hosts
      // decide whether to re-roll or start the round from there.
      state.room = { ...(state.room ?? {}), config };
      rolling = false;
      routeAway('basta-game');
    } catch (err) {
      if (left) return;
      rolling = false;
      paintRoll();
      setError(rollErrorMessage(err?.message ?? ''), 'roll');
    }
  }

  // ---- Room watcher and navigation ----------------------------------------

  function cleanup() {
    const ch = watcher;
    watcher = null;
    try {
      ch?.unsubscribe?.();
    } catch {
      // A channel already torn down is fine.
    }
    if (state.channel === ch) state.channel = null;
    stopRoomHeartbeat();
  }

  function routeAway(name, params = {}) {
    if (left) return;
    left = true;
    cleanup();
    go(name, params);
  }

  async function leaveToLobby() {
    if (left || leaving || rolling) return;
    leaving = true;
    try {
      if (queueDepth > 0) await saveQueue;
    } finally {
      leaving = false;
    }
    if (left) return;
    left = true;
    cleanup();
    go('lobby');
  }

  function setupWatch() {
    if (!code || !state.isHost || watcher || left) return;
    try {
      watcher = freshChannel(`basta-config:${code}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${code}` },
          (payload) => {
            if (left) return;
            if (isRoomDeleted(payload)) {
              left = true;
              cleanup();
              state.notice = 'El host salió de la sala.';
              go('home');
              return;
            }
            const row = payload.new;
            if (!row) return;
            if (row.host_id && state.playerId && row.host_id !== state.playerId) {
              state.isHost = false;
              routeAway('lobby');
              return;
            }
            if (row.state === 'playing') {
              routeAway('basta-game');
              return;
            }
            if (row.state && row.state !== 'lobby') {
              routeAway('lobby');
              return;
            }
            if (row.config && typeof row.config === 'object') {
              state.room = { ...(state.room ?? {}), ...row };
              if (normalizeLetter(row.config.basta_letter)) {
                routeAway('basta-game');
                return;
              }
              if (queueDepth === 0 && isMode(row.config.basta_mode)) {
                selectedMode = row.config.basta_mode;
                paintModes();
              }
            }
          },
        )
        .subscribe();
      state.channel = watcher;
    } catch {
      // The poll-free screen still works if realtime cannot subscribe.
    }
    startRoomHeartbeat(code);
  }

  async function init() {
    await Promise.resolve();
    if (left) return;
    if (!code) {
      routeAway('home');
      return;
    }
    if (!state.isHost) {
      routeAway('lobby');
      return;
    }

    let row = null;
    try {
      const { data, error } = await supabase
        .from('rooms')
        .select('host_id, state, config')
        .eq('id', code)
        .maybeSingle();
      if (left) return;
      if (error) {
        if (!state.room) {
          setError(ROLL_GENERIC_ERROR, 'read');
          return;
        }
        row = state.room;
      } else {
        row = data;
      }
    } catch {
      if (left) return;
      if (!state.room) {
        setError(ROLL_GENERIC_ERROR, 'read');
        return;
      }
      row = state.room;
    }

    if (left) return;
    if (!row) {
      routeAway('home');
      return;
    }
    state.room = { ...(state.room ?? {}), ...row };
    if (state.playerId && row.host_id && row.host_id !== state.playerId) {
      state.isHost = false;
      routeAway('lobby');
      return;
    }
    if (!state.isHost) {
      routeAway('lobby');
      return;
    }
    if (row.state === 'playing' || normalizeLetter(row.config?.basta_letter)) {
      routeAway('basta-game');
      return;
    }
    if (row.state && row.state !== 'lobby') {
      routeAway('lobby');
      return;
    }
    if (row.config?.game && row.config.game !== 'basta') {
      routeAway('lobby');
      return;
    }
    if (isMode(row.config?.basta_mode)) {
      selectedMode = row.config.basta_mode;
    }
    paintModes();
    paintRoll();
  }

  onPageLeave(cleanup);
  paintModes();
  paintRoll();
  setupWatch();
  init();

  return el(
    'main',
    { class: 'screen basta-config basta-config-screen has-dock', 'data-game': 'basta' },
    bar,
    el('div', { class: 'stage' }, head, group, hint),
    statusMsg,
    el('div', { class: 'dock basta-config-dock' }, dockHint, rollBtn, statusLine),
  );
});
