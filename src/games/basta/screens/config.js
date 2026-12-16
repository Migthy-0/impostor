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
import { ALL, drawReplacement } from '../categories.js';
import {
  MODES,
  MODE_LIST,
  DEFAULT_MODE,
  FIXED_CATEGORIES,
  isMode,
  drawSample,
} from '../modes.js';

const SAVE_ERROR = 'No se pudo guardar la configuración. Intenta de nuevo.';
const ROLL_GENERIC_ERROR = 'No se pudo lanzar el dado. Intenta de nuevo.';
const ROLL_KNOWN_ERRORS = new Set([
  'No existe la sala',
  'La partida ya empezó',
  'Hay una versión nueva del juego. Recarga la página para entrar a la sala.',
]);

const LABEL_BY_KEY = new Map(ALL.map((category) => [category.key, category.label]));
const FIXED_KEYS = FIXED_CATEGORIES.map((category) => category.key);

/** Known label from categories.js; unknown keys stay readable as-is. */
function categoryLabel(key) {
  return LABEL_BY_KEY.get(key) ?? String(key);
}

/** Same shape basta_start requires: N distinct non-empty category keys. */
function validCategories(value, mode) {
  const expected = mode === 'revoltijo' ? 10 : 6;
  if (!Array.isArray(value) || value.length !== expected) return false;
  if (value.some((key) => typeof key !== 'string' || !key.trim())) return false;
  return new Set(value).size === value.length;
}

function drawMixedKeys() {
  return drawSample('revoltijo').map((category) => category.key);
}

/** Only known Spanish server messages reach the UI; technical errors fall back. */
function rollErrorMessage(message) {
  const clean = String(message ?? '').trim();
  if (/^Hay una versión nueva del juego/i.test(clean)) {
    return 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.';
  }
  if (/^Solo el host puede lanzar el dado$/i.test(clean)) return 'Solo quien creó la sala puede lanzar el dado';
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
 * Basta config (host): choose Basta clásico / Mixed, preview and share the
 * round sample, and roll the one shared letter die. The mode and the matching
 * shared categories are merged into a fresh room config read before every
 * write; basta_roll keeps the room in lobby with the letter.
 */
registerScreen('basta-config', () => {
  const code = state.roomCode;
  const initialConfig = state.room?.config ?? {};
  let selectedMode = isMode(initialConfig.basta_mode)
    ? initialConfig.basta_mode
    : DEFAULT_MODE;
  let sample = selectedMode === 'revoltijo'
    ? (validCategories(initialConfig.basta_categories, 'revoltijo')
      ? initialConfig.basta_categories.slice()
      : drawMixedKeys())
    : FIXED_KEYS.slice();
  let rolling = false;
  let changing = false;
  let lastChange = null;
  let chipButtons = [];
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

  // ---- Shared category preview (the visible sample is what is played) ------

  const previewPill = el('span', { class: 'basta-p-pill' });
  const previewTitle = el('h2', {
    class: 'basta-p-title',
    id: 'basta-config-preview-title',
  });
  const previewLine = el('p', { class: 'basta-p-line' });
  const previewBody = el('div', { class: 'basta-p-body' });
  const previewNote = el('p', { class: 'basta-p-note' });
  const shuffleBtn = el(
    'button',
    {
      class: 'basta-shuffle-btn',
      type: 'button',
      onclick: () => redrawSample(),
    },
    icons.refresh('ic'),
    el('span', {}, 'Otra muestra'),
  );
  const changeStatusText = el('span', {});
  const changeStatus = el(
    'p',
    {
      class: 'basta-change-status',
      role: 'status',
      'aria-live': 'polite',
    },
    icons.check('ic'),
    changeStatusText,
  );
  setHidden(changeStatus, true);
  const preview = el(
    'section',
    {
      class: 'basta-preview basta-config-preview',
      id: 'basta-config-preview',
      'data-mode': selectedMode,
      'aria-labelledby': 'basta-config-preview-title',
    },
    el(
      'div',
      { class: 'basta-p-top' },
      el('span', { class: 'basta-p-kicker' }, 'Así se juega la ronda'),
      previewPill,
    ),
    previewTitle,
    previewLine,
    el('p', { class: 'basta-sample-line' }, 'Esta muestra es la que vas a jugar'),
    previewBody,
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

  function clearChangeFeedback() {
    lastChange = null;
    changeStatusText.textContent = '';
    setHidden(changeStatus, true);
  }

  function paintChangeBusy() {
    for (const button of chipButtons) {
      if (!button) continue;
      button.disabled = changing;
      if (changing) button.setAttribute('aria-busy', 'true');
      else button.removeAttribute('aria-busy');
    }
    shuffleBtn.disabled = changing;
    if (changing) shuffleBtn.setAttribute('aria-busy', 'true');
    else shuffleBtn.removeAttribute('aria-busy');
  }

  function paintPreview() {
    const info = MODES[selectedMode];
    previewTitle.textContent = info.name;
    previewPill.textContent = info.pill;
    previewLine.textContent = info.line;
    preview.setAttribute('data-mode', selectedMode);

    const mixed = selectedMode === 'revoltijo';
    const list = el('ul', {
      class: `basta-cat-list${selectedMode === 'trad' ? ' basta-cat-list--fixed' : ' basta-cat-list--random'}`,
      'aria-label': mixed ? 'Muestra de 10 categorías' : 'Muestra de 6 categorías',
    });
    const canChange = mixed && Boolean(state.isHost);
    chipButtons = [];
    sample.forEach((key, index) => {
      const label = categoryLabel(key);
      const changed = mixed && lastChange?.index === index;
      const chipChildren = [el('span', {}, label)];
      if (canChange) {
        const button = el(
          'button',
          {
            class: 'basta-chip-change',
            type: 'button',
            'aria-label': `Cambiar ${label}`,
            disabled: changing,
            onclick: () => changeOne(index),
          },
          icons.refresh('ic'),
        );
        if (changing) button.setAttribute('aria-busy', 'true');
        chipButtons[index] = button;
        chipChildren.push(button);
      }
      list.append(
        el(
          'li',
          {
            class: [
              'basta-cat-chip',
              mixed ? 'basta-cat-chip--sm' : '',
              canChange ? 'basta-cat-chip--action' : '',
              changed ? 'is-changed' : '',
            ].filter(Boolean).join(' '),
            'data-cat': key,
          },
          ...chipChildren,
        ),
      );
    });
    previewNote.textContent = selectedMode === 'trad'
      ? 'Las mismas seis en cada ronda.'
      : 'La misma muestra para toda la sala.';
    const body = [list];
    if (mixed) {
      body.push(changeStatus);
      body.push(shuffleBtn);
    }
    body.push(previewNote);
    previewBody.replaceChildren(...body);
    paintChangeBusy();
  }

  function paintModes() {
    for (const radio of radios) {
      const on = radio.getAttribute('data-mode') === selectedMode;
      radio.setAttribute('aria-checked', on ? 'true' : 'false');
      radio.setAttribute('tabindex', on ? '0' : '-1');
    }
    dockHint.textContent = MODES[selectedMode].hint;
    paintPreview();
  }

  function paintRoll() {
    rollBtn.disabled = rolling;
    if (rolling) rollBtn.setAttribute('aria-busy', 'true');
    else rollBtn.removeAttribute('aria-busy');
    rollLabel.textContent = rolling ? 'Lanzando…' : 'Lanzar dado';
  }

  function currentConfig() {
    const config = state.room?.config;
    return config && typeof config === 'object' ? config : {};
  }

  function sampleForMode(key) {
    if (key === 'revoltijo') {
      const cfg = currentConfig();
      return validCategories(cfg.basta_categories, 'revoltijo')
        ? cfg.basta_categories.slice()
        : drawMixedKeys();
    }
    return FIXED_KEYS.slice();
  }

  function chooseMode(key, { focus = false } = {}) {
    if (left || !MODES[key]) return;
    const changed = key !== selectedMode;
    selectedMode = key;
    if (changed) {
      sample = sampleForMode(key);
      clearChangeFeedback();
    }
    paintModes();
    if (focus) {
      const target = radios.find((radio) => radio.getAttribute('data-mode') === key);
      target?.focus?.();
    }
    if (!changed) return;
    statusMsg.textContent = `Modo seleccionado: ${MODES[key].name}.`;
    enqueueSave(key, sample);
  }

  function redrawSample() {
    if (left || changing || selectedMode !== 'revoltijo' || !state.isHost) return;
    sample = drawMixedKeys();
    clearChangeFeedback();
    paintModes();
    statusMsg.textContent = 'Nueva muestra para la sala.';
    enqueueSave('revoltijo', sample);
  }

  async function changeOne(index) {
    if (left || changing || selectedMode !== 'revoltijo' || !state.isHost) return;
    if (!Number.isInteger(index) || index < 0 || index >= sample.length) return;
    const previousKey = sample[index];
    const replacement = drawReplacement(sample, index);
    if (!replacement || replacement.key === previousKey) return;
    const fromLabel = categoryLabel(previousKey);
    const toLabel = categoryLabel(replacement.key);
    changing = true;
    sample = sample.map((key, i) => (i === index ? replacement.key : key));
    lastChange = { index, from: fromLabel, to: toLabel };
    changeStatusText.textContent = `Cambiaste ${fromLabel} por ${toLabel}`;
    setHidden(changeStatus, false);
    paintModes();
    await enqueueSave('revoltijo', sample);
    changing = false;
    if (left) return;
    paintChangeBusy();
    chipButtons[index]?.focus?.();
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

  async function persistConfig(mode, categories) {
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
      const config = {
        ...base,
        game: 'basta',
        basta_mode: mode,
        basta_categories: categories.slice(),
      };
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

  function enqueueSave(mode = selectedMode, categories = sample) {
    const savedMode = mode;
    const savedCategories = categories.slice();
    queueDepth += 1;
    const run = async () => {
      if (left) return false;
      const ok = await persistConfig(savedMode, savedCategories);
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
      const saved = await enqueueSave(selectedMode, sample);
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
        basta_categories: sample.slice(),
        ...(letter ? { basta_letter: letter, basta_rolled_at: new Date().toISOString() } : {}),
      };
      state.room = { ...(state.room ?? {}), config };
      rolling = false;
      routeAway('basta-game', { animate: true });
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
              state.notice = 'Quien creó la sala salió de la sala.';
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
              routeAway('basta-play');
              return;
            }
            if (row.state === 'result') {
              routeAway('basta-result');
              return;
            }
            if (row.state && row.state !== 'lobby') {
              routeAway('lobby');
              return;
            }
            if (row.config && typeof row.config === 'object') {
              state.room = { ...(state.room ?? {}), ...row };
              if (!rolling && normalizeLetter(row.config.basta_letter)) {
                routeAway('basta-game');
                return;
              }
              if (queueDepth === 0) {
                const nextMode = isMode(row.config.basta_mode)
                  ? row.config.basta_mode
                  : selectedMode;
                let nextSample = sample;
                if (nextMode === 'trad') nextSample = FIXED_KEYS.slice();
                else if (validCategories(row.config.basta_categories, 'revoltijo')) {
                  nextSample = row.config.basta_categories.slice();
                }
                if (
                  nextMode !== selectedMode
                  || JSON.stringify(nextSample) !== JSON.stringify(sample)
                ) {
                  selectedMode = nextMode;
                  sample = nextSample;
                  clearChangeFeedback();
                  paintModes();
                }
              }
            }
          },
        )
        .subscribe();
      state.channel = watcher;
    } catch {
      // The screen still works if realtime cannot subscribe.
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
    if (row.state === 'playing') {
      routeAway('basta-play');
      return;
    }
    if (row.state === 'result') {
      routeAway('basta-result');
      return;
    }
    if (normalizeLetter(row.config?.basta_letter)) {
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
    const cfg = row.config && typeof row.config === 'object' ? row.config : {};
    if (isMode(cfg.basta_mode)) selectedMode = cfg.basta_mode;
    if (selectedMode === 'trad') {
      sample = FIXED_KEYS.slice();
      paintModes();
      paintRoll();
      return;
    }
    if (validCategories(cfg.basta_categories, 'revoltijo')) {
      sample = cfg.basta_categories.slice();
      paintModes();
      paintRoll();
      return;
    }
    if (!validCategories(sample, 'revoltijo')) sample = drawMixedKeys();
    paintModes();
    paintRoll();
    enqueueSave('revoltijo', sample);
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
    el('div', { class: 'stage' }, head, group, preview, hint),
    statusMsg,
    el('div', { class: 'dock basta-config-dock' }, dockHint, rollBtn, statusLine),
  );
});
