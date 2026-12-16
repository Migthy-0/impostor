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
import { MODES, DEFAULT_MODE, isMode } from '../modes.js';
import { startsWithLetter } from '../basta.js';

const POLL_MS = 5000;
const SAVE_DEBOUNCE_MS = 700;
const MAX_ANSWER = 60;
const SAVE_GENERIC_ERROR = 'No se pudo guardar. Tu borrador sigue aquí.';
const PROTOCOL_ERROR = 'Hay una versión nueva del juego. Recarga la página para entrar a la sala.';
const LABEL_BY_KEY = new Map(ALL.map((category) => [category.key, category.label]));

function categoryLabel(key) {
  return LABEL_BY_KEY.get(key) ?? String(key);
}

function normalizeLetter(value) {
  if (typeof value !== 'string') return '';
  const letter = value.trim().toUpperCase();
  return /^[A-ZÑ]$/.test(letter) ? letter : '';
}

function categoryKeys(config) {
  if (!Array.isArray(config?.basta_categories)) return [];
  return config.basta_categories.filter((key) => typeof key === 'string' && key.trim());
}

function setHidden(node, hidden) {
  if (!node) return;
  node.hidden = Boolean(hidden);
  if (hidden) node.setAttribute?.('hidden', '');
  else node.removeAttribute?.('hidden');
}

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function draftKey(code, playerId) {
  return `basta:draft:${code}:${playerId}`;
}

function readDraft(code, playerId, categories) {
  const store = defaultStorage();
  const restore = {};
  for (const key of categories) restore[key] = '';
  try {
    const raw = store?.getItem?.(draftKey(code, playerId));
    if (!raw) return restore;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return restore;
    for (const key of categories) {
      if (typeof parsed[key] === 'string') {
        restore[key] = parsed[key].slice(0, MAX_ANSWER);
      }
    }
  } catch {
    // A broken/blocked storage just starts with an empty sheet.
  }
  return restore;
}

function writeDraft(code, playerId, answers) {
  try {
    defaultStorage()?.setItem?.(draftKey(code, playerId), JSON.stringify(answers));
  } catch {
    // Same as read: the game keeps working without local drafts.
  }
}

function saveErrorMessage(message) {
  const clean = String(message ?? '').trim();
  if (/^Hay una versión nueva del juego/i.test(clean)) return PROTOCOL_ERROR;
  if (/ya termin[oó]/i.test(clean)) return 'La partida ya terminó.';
  if (clean === 'No estás en esta sala') return 'Ya no estás en esta sala.';
  return SAVE_GENERIC_ERROR;
}

function gameEndedError(message) {
  return /ya termin[oó]/i.test(String(message ?? ''));
}

/**
 * Basta answer sheet (playing): own inputs per round category, local draft,
 * debounced basta_answer saves, «Terminé» (still editable after marking),
 * live progress via basta_progress and room routing to basta-result.
 */
registerScreen('basta-play', () => {
  const code = state.roomCode;
  let roomRow = state.room ?? null;
  let gone = false;
  let channel = null;
  let pollTimer = null;
  let saveTimer = null;
  let saveChain = Promise.resolve({ ok: true });
  let progressRows = [];
  let progressSeq = 0;
  let marked = false;
  let marking = false;
  let saveErrorText = '';

  const initialConfig = roomRow?.config ?? state.room?.config ?? {};
  let modeKey = isMode(initialConfig.basta_mode) ? initialConfig.basta_mode : DEFAULT_MODE;
  let letter = normalizeLetter(initialConfig.basta_letter);
  let categories = categoryKeys(initialConfig);
  let answers = readDraft(code, state.playerId, categories);
  let builtSig = '';
  const inputByKey = new Map();
  const rowByKey = new Map();
  const hintByKey = new Map();

  // ---- Topbar -------------------------------------------------------------

  const bar = topbar(() => leaveToLobby(), 'Salir de la sala');
  bar.insertBefore(el('span', { class: 'topbar-title' }, 'Basta'), bar.children[1] ?? null);

  // ---- Header -------------------------------------------------------------

  const modeName = el('strong', { class: 'basta-game-mode-name' }, MODES[modeKey].name);
  const letterEl = el(
    'span',
    {
      class: 'basta-play-letter',
      role: 'img',
      'aria-label': `Letra de la ronda: ${letter || '…'}`,
    },
    letter || '…',
  );
  const copyLetter = el('strong', {}, letter || '…');
  const head = el(
    'section',
    { class: 'basta-play-head', 'aria-labelledby': 'basta-play-title' },
    el('span', { class: 'basta-game-badge' }, icons.sparkles('ic'), 'Hoja de respuestas'),
    el('h1', { class: 'basta-play-title', id: 'basta-play-title' }, 'Llena tu hoja'),
    el(
      'p',
      { class: 'basta-game-mode' },
      el('span', { class: 'basta-game-mode-label' }, 'Modo'),
      modeName,
    ),
    el(
      'div',
      { class: 'basta-play-ticket' },
      letterEl,
      el(
        'p',
        { class: 'basta-play-copy' },
        'Cada respuesta empieza con ',
        copyLetter,
      ),
    ),
  );

  // ---- Sheet --------------------------------------------------------------

  const sheet = el('div', {
    class: 'basta-hoja basta-play-sheet',
    role: 'group',
    'aria-label': 'Hoja de respuestas',
  });

  function buildSheet() {
    inputByKey.clear();
    hintByKey.clear();
    rowByKey.clear();
    sheet.replaceChildren();
    categories.forEach((key, index) => {
      const inputId = `play-${key}`;
      const hintId = `play-hint-${key}`;
      const input = el('input', {
        class: 'basta-answer basta-play-input',
        id: inputId,
        type: 'text',
        maxlength: String(MAX_ANSWER),
        placeholder: `Con ${letter || '…'}…`,
        autocomplete: 'off',
        autocapitalize: 'words',
        autocorrect: 'off',
        spellcheck: 'false',
        enterkeyhint: index === categories.length - 1 ? 'done' : 'next',
        'aria-describedby': hintId,
        oninput: () => onInput(key),
        onblur: () => flushSave(),
      });
      input.value = answers[key] ?? '';
      const hint = el(
        'p',
        { class: 'basta-hint basta-play-hint', id: hintId, hidden: true },
        icons.alert('ic'),
        el('span', {}, `Debe empezar con ${letter || 'la letra'}`),
      );
      const row = el(
        'div',
        { class: 'basta-row basta-play-row', 'data-field': key },
        el(
          'label',
          { class: 'basta-cat', for: inputId },
          icons.tags('ic'),
          el('span', {}, categoryLabel(key)),
        ),
        el('div', { class: 'basta-cell' }, input, hint),
      );
      inputByKey.set(key, input);
      hintByKey.set(key, hint);
      rowByKey.set(key, row);
      sheet.append(row);
    });
  }

  // ---- Progress + status --------------------------------------------------

  const progressText = el('span', {}, 'Cargando progreso…');
  const progressLine = el(
    'p',
    { class: 'basta-play-progress', role: 'status', 'aria-live': 'polite' },
    icons.users('ic'),
    progressText,
  );

  const statusText = el('span', {});
  const statusLine = el(
    'p',
    { class: 'status-line basta-play-status', role: 'status', 'aria-live': 'polite' },
    icons.alert('ic'),
    statusText,
  );
  setHidden(statusLine, true);

  const statusMsg = el('p', {
    class: 'sr-only',
    role: 'status',
    'aria-live': 'polite',
  }, '');

  // ---- Dock: finish action ------------------------------------------------

  const finishHint = el('p', { class: 'basta-play-finish-hint', role: 'status' });
  const markedState = el(
    'p',
    { class: 'basta-play-marked', hidden: true },
    icons.check('ic'),
    el('span', {}, 'Terminé marcado. Puedes seguir editando.'),
  );
  const finishLabel = el('span', {}, 'Terminé');
  const finishBtn = el(
    'button',
    {
      class: 'btn primary basta-finish-btn',
      type: 'button',
      disabled: true,
      'data-marked': 'false',
      onclick: () => finish(),
    },
    icons.check('ic'),
    finishLabel,
  );
  const dock = el(
    'div',
    { class: 'dock basta-play-dock' },
    markedState,
    finishHint,
    finishBtn,
  );

  // ---- Painting -----------------------------------------------------------

  function setSaveError(message) {
    const calm = message ? saveErrorMessage(message) : '';
    saveErrorText = calm;
    statusText.textContent = calm;
    setHidden(statusLine, !calm);
    if (calm) statusMsg.textContent = calm;
  }

  function paintHint(key) {
    const input = inputByKey.get(key);
    const hint = hintByKey.get(key);
    const row = rowByKey.get(key);
    const value = String(answers[key] ?? '').trim();
    const wrong = value.length > 0 && Boolean(letter) && !startsWithLetter(value, letter);
    setHidden(hint, !wrong);
    row?.classList?.toggle?.('warn', wrong);
    if (wrong) input?.setAttribute?.('aria-invalid', 'true');
    else input?.removeAttribute?.('aria-invalid');
  }

  function missingCount() {
    return categories.filter((key) => !String(answers[key] ?? '').trim()).length;
  }

  function allFilled() {
    return categories.length > 0 && missingCount() === 0;
  }

  function paintFinish() {
    const filled = allFilled();
    finishBtn.disabled = marked || marking || !filled;
    finishBtn.setAttribute('data-marked', marked ? 'true' : 'false');
    finishBtn.classList?.toggle?.('is-marked', marked);
    if (marked) {
      finishLabel.textContent = 'Terminé ✓';
    } else if (marking) {
      finishLabel.textContent = 'Guardando…';
    } else {
      finishLabel.textContent = 'Terminé';
    }
    setHidden(markedState, !marked);
    if (marked) {
      finishHint.textContent = 'Listo: terminé.';
    } else if (missingCount() > 0) {
      const missing = missingCount();
      finishHint.textContent = missing === 1
        ? 'Falta 1 categoría para terminar.'
        : `Faltan ${missing} categorías para terminar.`;
    } else {
      finishHint.textContent = 'Listo para marcar Terminé.';
    }
  }

  function paintProgress() {
    if (!progressRows.length) {
      progressText.textContent = 'Sin progreso todavía.';
      return;
    }
    const finished = progressRows.filter((row) => row?.finished === true).length;
    progressText.textContent = `${finished} de ${progressRows.length} ya terminaron`;
  }

  function applyConfig(config) {
    const cfg = config && typeof config === 'object' ? config : {};
    const nextMode = isMode(cfg.basta_mode) ? cfg.basta_mode : DEFAULT_MODE;
    const nextLetter = normalizeLetter(cfg.basta_letter);
    const nextCategories = categoryKeys(cfg);
    const sig = `${nextMode}|${nextLetter}|${nextCategories.join('|')}`;
    modeKey = nextMode;
    letter = nextLetter;
    modeName.textContent = MODES[modeKey].name;
    letterEl.textContent = letter || '…';
    letterEl.setAttribute('aria-label', `Letra de la ronda: ${letter || '…'}`);
    copyLetter.textContent = letter || '…';
    if (sig === builtSig) return;
    const prior = answers;
    const restored = readDraft(code, state.playerId, nextCategories);
    const merged = {};
    for (const key of nextCategories) {
      merged[key] = typeof prior?.[key] === 'string' && prior[key].trim() !== ''
        ? prior[key]
        : (restored[key] ?? '');
    }
    categories = nextCategories;
    answers = merged;
    builtSig = sig;
    buildSheet();
    categories.forEach((key) => paintHint(key));
    paintFinish();
  }

  // ---- Draft + server saves ----------------------------------------------

  function snapshotAnswers() {
    const out = {};
    for (const key of categories) {
      out[key] = typeof answers[key] === 'string' ? answers[key] : '';
    }
    return out;
  }

  function clearSaveTimer() {
    if (saveTimer !== null) {
      clearPageTimeout(saveTimer);
      saveTimer = null;
    }
  }

  function persist(snapshot, finished) {
    if (gone || !code) return Promise.resolve({ ok: false });
    const run = async () => {
      if (gone) return { ok: false };
      try {
        const { error } = await supabase.rpc('basta_answer', {
          p_code: code,
          p_answers: snapshot,
          p_finished: finished,
        });
        if (gone) return { ok: false };
        if (error) {
          const message = String(error.message ?? '');
          if (gameEndedError(message)) {
            routeResult();
            return { ok: false, ended: true };
          }
          setSaveError(message);
          return { ok: false, error };
        }
        if (!finished) setSaveError('');
        return { ok: true };
      } catch (err) {
        if (!gone) setSaveError(err?.message ?? '');
        return { ok: false, error: err };
      }
    };
    const job = saveChain.then(run, run);
    saveChain = job.catch(() => ({ ok: false }));
    return job;
  }

  function scheduleSave() {
    clearSaveTimer();
    if (gone) return;
    saveTimer = pageTimeout(() => {
      saveTimer = null;
      persist(snapshotAnswers(), false);
    }, SAVE_DEBOUNCE_MS);
  }

  function flushSave() {
    if (gone) return;
    clearSaveTimer();
    persist(snapshotAnswers(), false);
  }

  function onInput(key) {
    const input = inputByKey.get(key);
    answers[key] = String(input?.value ?? '');
    writeDraft(code, state.playerId, answers);
    paintHint(key);
    paintFinish();
    scheduleSave();
  }

  async function finish() {
    if (gone || marked || marking || !allFilled()) return;
    marking = true;
    clearSaveTimer();
    setSaveError('');
    paintFinish();
    const result = await persist(snapshotAnswers(), true);
    marking = false;
    if (gone) return;
    if (!result.ok) {
      paintFinish();
      return;
    }
    marked = true;
    if (state.playerId) {
      progressRows = progressRows.map((row) =>
        row.player_id === state.playerId ? { ...row, finished: true } : row,
      );
    }
    paintFinish();
    paintProgress();
    statusMsg.textContent = 'Terminé marcado.';
    refreshProgress();
  }

  // ---- Progress -----------------------------------------------------------

  async function refreshProgress() {
    if (gone || !code) return;
    const seq = ++progressSeq;
    try {
      const { data, error } = await supabase.rpc('basta_progress', { p_code: code });
      if (gone || seq !== progressSeq) return;
      if (error || !Array.isArray(data)) return;
      const ownFinished = Boolean(
        state.playerId
        && data.some((row) => row?.player_id === state.playerId && row?.finished === true),
      );
      if (ownFinished && !marked) {
        marked = true;
        paintFinish();
      }
      progressRows = data.map((row) =>
        marked && row?.player_id === state.playerId ? { ...row, finished: true } : row,
      );
      paintProgress();
    } catch {
      // Progress is informative only: a failed read keeps the sheet intact.
    }
  }

  // ---- Navigation, realtime, polling and cleanup --------------------------

  function cleanup() {
    clearSaveTimer();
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

  function routeResult() {
    if (gone) return;
    gone = true;
    cleanup();
    go('basta-result', {});
  }

  function routeLobby() {
    if (gone) return;
    gone = true;
    cleanup();
    go('lobby', {});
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

  function handleRoom(row) {
    if (gone || !row) return;
    roomRow = { ...(roomRow ?? state.room ?? {}), ...row };
    state.room = { ...(state.room ?? {}), ...roomRow };
    if (row.host_id && state.playerId) {
      state.isHost = row.host_id === state.playerId;
    }
    if (row.state === 'result') {
      routeResult();
      return;
    }
    if (row.state === 'lobby') {
      routeLobby();
      return;
    }
    applyConfig(roomRow.config);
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
    if (!gone) await refreshProgress();
  }

  function startRealtime() {
    if (!code) return;
    try {
      channel = freshChannel(`basta-play:${code}`)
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
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'basta_answers', filter: `room_code=eq.${code}` },
          () => {
            if (gone) return;
            refreshProgress();
          },
        )
        .subscribe();
      state.channel = channel;
    } catch {
      // Poll fallback below keeps progress and room state in sync.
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
      if (gone) return;
    }
    await refreshProgress();
  }

  onPageLeave(cleanup);
  applyConfig(initialConfig);
  paintProgress();
  startRealtime();
  init();

  return el(
    'main',
    { class: 'screen basta-play-screen has-dock', 'data-game': 'basta' },
    bar,
    el(
      'div',
      { class: 'stage basta-play-stage' },
      head,
      progressLine,
      sheet,
      statusLine,
    ),
    statusMsg,
    dock,
  );
});
