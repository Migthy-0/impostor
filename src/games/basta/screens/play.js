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
import { CARD_WARNING, guardCardPaste, isCardLike } from '../../../shared/text-privacy.js';
import { createCurtain } from './curtain.js';
import './play.css';

const POLL_MS = 5000;
const SAVE_DEBOUNCE_MS = 700;
const MAX_ANSWER = 60;
const URGENT_SECONDS = 5;
const EXPIRY_RETRY_MS = 250;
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

function parseDeadline(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return null;
  const stamp = Date.parse(value);
  return Number.isFinite(stamp) ? stamp : null;
}

function serverNowFromRows(rows) {
  if (!Array.isArray(rows)) return null;
  for (const row of rows) {
    const stamp = parseDeadline(row?.server_now);
    if (stamp !== null) return stamp;
  }
  return null;
}

/** Milliseconds until the displayed ceil-seconds value changes. */
function nextSecondBoundaryDelay(remainingMs) {
  const safe = Math.max(1, remainingMs);
  return Math.min(1000, Math.max(1, ((safe - 1) % 1000) + 1));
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
        if (isCardLike(parsed[key])) continue;
        restore[key] = parsed[key].slice(0, MAX_ANSWER);
      }
    }
  } catch {
    // A broken/blocked storage just starts with an empty sheet.
    return restore;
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
  if (gameEndedError(clean)) return 'La partida ya terminó.';
  if (clean === 'No estás en esta sala') return 'Ya no estás en esta sala.';
  return SAVE_GENERIC_ERROR;
}

function gameEndedError(message) {
  return /ya termin[oó]|tiempo de la ronda termin[oó]|tiempo terminado/i.test(String(message ?? ''));
}

function sheetLockedError(message) {
  return /ya marcaste basta|hoja est[áa] bloqueada/i.test(String(message ?? ''));
}

/**
 * Basta answer sheet (playing): own inputs per round category, local draft,
 * debounced basta_answer saves, BASTA mark/unmark (basta_unfinish), 15s
 * half-room deadline countdown, hide-answers option, metallic curtain on both
 * closures and room routing to basta-result.
 */
registerScreen('basta-play', () => {
  const code = state.roomCode;
  let roomRow = state.room ?? null;
  let gone = false;
  let channel = null;
  let pollTimer = null;
  let countdownTimer = null;
  let saveTimer = null;
  let saveChain = Promise.resolve({ ok: true });
  let progressRows = [];
  let progressSeq = 0;
  let refreshPromise = null;
  let expiryInFlight = false;
  let expiryRetryTimer = null;
  let syncingAuthoritative = false;
  let serverOffsetMs = 0;
  let lastClockSampleSeq = 0;
  let marked = false;
  let busy = null; // null | 'mark' | 'unmark'
  let closing = false;
  let deadlineAt = null;
  let answersHidden = false;
  let saveErrorText = '';
  let cardWarning = false;

  const initialConfig = roomRow?.config ?? state.room?.config ?? {};
  let modeKey = isMode(initialConfig.basta_mode) ? initialConfig.basta_mode : DEFAULT_MODE;
  let letter = normalizeLetter(initialConfig.basta_letter);
  let categories = categoryKeys(initialConfig);
  let answers = readDraft(code, state.playerId, categories);
  let builtSig = '';
  const inputByKey = new Map();
  const rowByKey = new Map();
  const hintByKey = new Map();

  const curtain = createCurtain({ onClose: () => routeResult() });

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
    'data-answers-hidden': 'false',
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
        inputmode: 'text',
        maxlength: String(MAX_ANSWER),
        placeholder: `Con ${letter || '…'}…`,
        autocomplete: 'off',
        autocapitalize: 'words',
        autocorrect: 'off',
        spellcheck: 'false',
        enterkeyhint: index === categories.length - 1 ? 'done' : 'next',
        'aria-describedby': hintId,
        oninput: () => onInput(key),
        onblur: () => onBlur(key),
      });
      guardCardPaste(input, () => rejectCardAnswer(key, input));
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

  // ---- Progress + status + timer -----------------------------------------

  const progressText = el('span', {}, 'Cargando progreso…');
  const progressLine = el(
    'p',
    { class: 'basta-play-progress', role: 'status', 'aria-live': 'polite' },
    icons.users('ic'),
    progressText,
  );

  const timerValue = el('strong', { class: 'basta-play-timer-value' }, '15s');
  const timerEl = el(
    'p',
    {
      class: 'basta-play-timer',
      role: 'timer',
      'aria-label': 'Tiempo restante: 15 segundos',
      'data-urgent': 'false',
      hidden: true,
    },
    icons.timer('ic'),
    el('span', {}, 'Tiempo'),
    timerValue,
  );
  setHidden(timerEl, true);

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

  // ---- Hide answers option ------------------------------------------------

  const hideLabel = el('span', {}, 'Ocultar respuestas');
  const hideBtn = el(
    'button',
    {
      class: 'btn ghost basta-play-hide',
      type: 'button',
      'aria-pressed': 'false',
      'data-hidden': 'false',
      onclick: () => toggleAnswersHidden(),
    },
    icons.eyeOff('ic'),
    hideLabel,
  );
  const tools = el('div', { class: 'basta-play-tools' }, hideBtn);

  // ---- Dock: BASTA toggle -------------------------------------------------

  const finishHint = el('p', { class: 'basta-play-finish-hint', role: 'status' });
  const markedText = el('span', {}, 'BASTA marcado. Las respuestas están bloqueadas.');
  const markedState = el(
    'p',
    { class: 'basta-play-marked', hidden: true },
    icons.lock('ic'),
    markedText,
  );
  const finishLabel = el('span', {}, 'BASTA');
  const finishBtn = el(
    'button',
    {
      class: 'btn primary basta-finish-btn',
      type: 'button',
      'data-marked': 'false',
      onclick: () => toggleBasta(),
    },
    icons.megaphone('ic'),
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

  function serverNowMs() {
    return Date.now() + serverOffsetMs;
  }

  function isExpired() {
    return deadlineAt !== null && serverNowMs() >= deadlineAt;
  }

  function recordServerClock(rows, startedAt, receivedAt, seq) {
    const serverTime = serverNowFromRows(rows);
    if (serverTime === null || seq <= lastClockSampleSeq) return false;
    if (!Number.isFinite(startedAt) || !Number.isFinite(receivedAt)) return false;
    const midpoint = startedAt + (receivedAt - startedAt) / 2;
    serverOffsetMs = serverTime - midpoint;
    lastClockSampleSeq = seq;
    return true;
  }

  function inputsLocked() {
    return marked || closing || busy !== null;
  }

  function paintStatus() {
    const message = cardWarning ? CARD_WARNING : saveErrorText;
    statusText.textContent = message;
    setHidden(statusLine, !message);
    if (message) statusMsg.textContent = message;
  }

  function setSaveError(message) {
    const calm = message ? saveErrorMessage(message) : '';
    saveErrorText = calm;
    paintStatus();
  }

  function showCardWarning() {
    cardWarning = true;
    paintStatus();
  }

  function clearCardWarning() {
    if (!cardWarning) return;
    cardWarning = false;
    paintStatus();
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

  function paintInputsLock() {
    const locked = inputsLocked();
    for (const input of inputByKey.values()) {
      input.disabled = locked;
      if (locked) input.setAttribute?.('disabled', '');
      else input.removeAttribute?.('disabled');
      const type = answersHidden ? 'password' : 'text';
      input.type = type;
      input.setAttribute?.('type', type);
      if (answersHidden) input.setAttribute?.('data-hidden', 'true');
      else input.removeAttribute?.('data-hidden');
    }
    sheet.classList?.toggle?.('is-answers-hidden', answersHidden);
    sheet.setAttribute?.('data-answers-hidden', answersHidden ? 'true' : 'false');
  }

  function paintHide() {
    hideLabel.textContent = answersHidden ? 'Mostrar respuestas' : 'Ocultar respuestas';
    hideBtn.setAttribute('aria-pressed', answersHidden ? 'true' : 'false');
    hideBtn.setAttribute('data-hidden', answersHidden ? 'true' : 'false');
    paintInputsLock();
  }

  function paintFinish() {
    finishBtn.disabled = busy !== null || closing;
    finishBtn.setAttribute('data-marked', marked ? 'true' : 'false');
    finishBtn.classList?.toggle?.('is-marked', marked);
    if (busy === 'mark') {
      finishLabel.textContent = 'Guardando…';
    } else if (busy === 'unmark') {
      finishLabel.textContent = 'Desbloqueando…';
    } else {
      finishLabel.textContent = 'BASTA';
    }
    finishBtn.setAttribute('aria-busy', busy !== null ? 'true' : 'false');
    setHidden(markedState, !marked);
    if (closing) {
      finishHint.textContent = 'Tiempo terminado.';
    } else if (busy === 'mark') {
      finishHint.textContent = 'Guardando…';
    } else if (busy === 'unmark') {
      finishHint.textContent = 'Desbloqueando…';
    } else if (marked) {
      finishHint.textContent = 'Toca BASTA otra vez para editar.';
    } else {
      finishHint.textContent = 'Toca BASTA cuando quieras terminar.';
    }
  }

  function paintAll() {
    paintFinish();
    paintInputsLock();
  }

  function paintProgress() {
    if (!progressRows.length) {
      progressText.textContent = 'Sin progreso todavía.';
      return;
    }
    const finished = progressRows.filter((row) => row?.finished === true).length;
    progressText.textContent = `${finished} de ${progressRows.length} ya terminaron`;
  }

  function paintTimer() {
    if (deadlineAt === null) {
      setHidden(timerEl, true);
      return;
    }
    setHidden(timerEl, false);
    const remainingMs = deadlineAt - serverNowMs();
    const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
    timerValue.textContent = `${seconds}s`;
    const urgent = seconds > 0 && seconds <= URGENT_SECONDS;
    timerEl.classList?.toggle?.('urgent', urgent);
    timerEl.setAttribute('data-urgent', urgent ? 'true' : 'false');
    timerEl.setAttribute(
      'aria-label',
      `Tiempo restante: ${seconds} ${seconds === 1 ? 'segundo' : 'segundos'}`,
    );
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
    if (sig !== builtSig) {
      const prior = answers;
      const restored = readDraft(code, state.playerId, nextCategories);
      const merged = {};
      for (const key of nextCategories) {
        const priorValue = typeof prior?.[key] === 'string' && !isCardLike(prior[key])
          ? prior[key]
          : '';
        const restoredValue = restored[key] ?? '';
        merged[key] = priorValue.trim() !== '' ? priorValue : restoredValue;
      }
      categories = nextCategories;
      answers = merged;
      builtSig = sig;
      buildSheet();
      categories.forEach((key) => paintHint(key));
    }
    deadlineAt = parseDeadline(cfg.basta_deadline);
    paintAll();
    if (closing || gone) return;
    updateCountdownTimer();
  }

  // ---- Draft + server saves ----------------------------------------------

  function snapshotAnswers() {
    const out = {};
    for (const key of categories) {
      const value = typeof answers[key] === 'string' ? answers[key] : '';
      out[key] = isCardLike(value) ? '' : value;
    }
    return out;
  }

  function clearSaveTimer() {
    if (saveTimer !== null) {
      clearPageTimeout(saveTimer);
      saveTimer = null;
    }
  }

  function stopCountdown() {
    if (countdownTimer !== null) {
      clearPageTimeout(countdownTimer);
      countdownTimer = null;
    }
    if (expiryRetryTimer !== null) {
      clearPageTimeout(expiryRetryTimer);
      expiryRetryTimer = null;
    }
  }

  function scheduleExpiryRetry() {
    if (gone || closing || expiryRetryTimer !== null) return;
    expiryRetryTimer = pageTimeout(() => {
      expiryRetryTimer = null;
      if (gone || closing) return;
      updateCountdownTimer();
    }, EXPIRY_RETRY_MS);
  }

  function requestExpiry() {
    if (gone || closing || expiryInFlight) return;
    expiryInFlight = true;
    refreshAuthoritative().then((outcome) => {
      expiryInFlight = false;
      if (gone || closing) return;
      if (outcome === 'playing' && isExpired()) {
        // The server was still playing just shy of its deadline: retry near
        // expiry instead of waiting for the 5s progress poll.
        scheduleExpiryRetry();
        return;
      }
      if (outcome === 'playing') updateCountdownTimer();
    }, () => {
      expiryInFlight = false;
    });
  }

  function updateCountdownTimer() {
    if (gone || closing) return;
    if (deadlineAt === null) {
      stopCountdown();
      setHidden(timerEl, true);
      return;
    }
    stopCountdown();
    setHidden(timerEl, false);
    paintTimer();
    const remainingMs = deadlineAt - serverNowMs();
    if (remainingMs <= 0) {
      if (syncingAuthoritative || expiryInFlight) return;
      requestExpiry();
      return;
    }
    countdownTimer = pageTimeout(() => {
      countdownTimer = null;
      if (gone || closing) return;
      updateCountdownTimer();
    }, nextSecondBoundaryDelay(remainingMs));
  }

  function enqueueSave(run) {
    const job = saveChain.then(run, run);
    saveChain = job.catch(() => ({ ok: false }));
    return job;
  }

  function persist(snapshot, finished) {
    if (gone || !code) return Promise.resolve({ ok: false });
    return enqueueSave(async () => {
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
            requestExpiry();
            return { ok: false, ended: true };
          }
          if (sheetLockedError(message)) {
            marked = true;
            paintAll();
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
    });
  }

  function persistUnfinish() {
    if (gone || !code) return Promise.resolve({ ok: false });
    return enqueueSave(async () => {
      if (gone) return { ok: false };
      try {
        const { error } = await supabase.rpc('basta_unfinish', { p_code: code });
        if (gone) return { ok: false };
        if (error) {
          const message = String(error.message ?? '');
          if (gameEndedError(message)) {
            requestExpiry();
            return { ok: false, ended: true };
          }
          setSaveError(message);
          return { ok: false, error };
        }
        setSaveError('');
        return { ok: true };
      } catch (err) {
        if (!gone) setSaveError(err?.message ?? '');
        return { ok: false, error: err };
      }
    });
  }

  function scheduleSave() {
    clearSaveTimer();
    if (gone || inputsLocked()) return;
    saveTimer = pageTimeout(() => {
      saveTimer = null;
      if (gone || inputsLocked()) return;
      persist(snapshotAnswers(), false);
    }, SAVE_DEBOUNCE_MS);
  }

  function flushSave() {
    if (gone || inputsLocked()) return;
    clearSaveTimer();
    persist(snapshotAnswers(), false);
  }

  function rejectCardAnswer(key, input) {
    const inputEl = input ?? inputByKey.get(key);
    const current = typeof answers[key] === 'string' && !isCardLike(answers[key]) ? answers[key] : '';
    answers[key] = current;
    if (inputEl) inputEl.value = current;
    showCardWarning();
    paintHint(key);
  }

  function scrubCardAnswers() {
    for (const key of categories) {
      const input = inputByKey.get(key);
      if (isCardLike(String(input?.value ?? '')) || isCardLike(answers[key])) {
        rejectCardAnswer(key, input);
      }
    }
  }

  function onBlur(key) {
    const input = inputByKey.get(key);
    if (input && isCardLike(String(input.value ?? ''))) {
      rejectCardAnswer(key, input);
      return;
    }
    flushSave();
  }

  function onInput(key) {
    const input = inputByKey.get(key);
    if (inputsLocked()) {
      if (input) input.value = answers[key] ?? '';
      return;
    }
    const raw = String(input?.value ?? '');
    if (isCardLike(raw)) {
      rejectCardAnswer(key, input);
      return;
    }
    clearCardWarning();
    answers[key] = raw;
    writeDraft(code, state.playerId, answers);
    paintHint(key);
    paintFinish();
    scheduleSave();
  }

  function toggleAnswersHidden() {
    if (gone) return;
    answersHidden = !answersHidden;
    paintHide();
    statusMsg.textContent = answersHidden
      ? 'Respuestas ocultas.'
      : 'Respuestas visibles.';
  }

  function evaluateProgress() {
    if (gone || closing) return;
    const total = progressRows.length;
    const finished = progressRows.filter((row) => row?.finished === true).length;
    if (total > 0 && finished >= total) {
      beginClosing('all');
      return;
    }
    updateCountdownTimer();
  }

  async function toggleBasta() {
    if (gone || busy || closing) return;
    if (!marked) {
      busy = 'mark';
      clearSaveTimer();
      setSaveError('');
      paintAll();
      scrubCardAnswers();
      const result = await persist(snapshotAnswers(), true);
      if (gone) return;
      busy = null;
      if (!result.ok) {
        paintAll();
        return;
      }
      if (closing) return;
      marked = true;
      paintAll();
      statusMsg.textContent = 'BASTA marcado.';
      await refreshAuthoritative();
    } else {
      busy = 'unmark';
      clearSaveTimer();
      setSaveError('');
      paintAll();
      const result = await persistUnfinish();
      if (gone) return;
      busy = null;
      if (!result.ok) {
        paintAll();
        return;
      }
      if (closing) return;
      marked = false;
      paintAll();
      statusMsg.textContent = 'Puedes seguir editando.';
      await refreshAuthoritative();
    }
  }

  // ---- Progress -----------------------------------------------------------

  function refreshAuthoritative() {
    if (gone || closing || !code) return Promise.resolve('gone');
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      let outcome = 'error';
      try {
        outcome = await runRefreshAuthoritative();
      } finally {
        refreshPromise = null;
      }
      if (!gone && !closing && outcome === 'playing') updateCountdownTimer();
      return outcome;
    })();
    return refreshPromise;
  }

  async function runRefreshAuthoritative() {
    const seq = ++progressSeq;
    let progressOk = false;
    let roomOk = false;
    let outcome = 'error';
    try {
      // basta_progress is the only RPC that flips an expired playing room to
      // result, so always call it before reading the authoritative room row.
      const startedAt = Date.now();
      const progressResult = await supabase.rpc('basta_progress', { p_code: code });
      const receivedAt = Date.now();
      if (gone || closing || seq !== progressSeq) return 'gone';
      if (!progressResult.error && Array.isArray(progressResult.data)) {
        recordServerClock(progressResult.data, startedAt, receivedAt, seq);
      }
      const roomResult = await supabase
        .from('rooms')
        .select('state, config')
        .eq('id', code)
        .maybeSingle();
      if (gone || closing || seq !== progressSeq) return 'gone';
      if (!roomResult.error) {
        if (!roomResult.data) {
          routeHomeGone();
          return 'gone';
        }
        syncRoom(roomResult.data);
        roomOk = true;
        if (roomResult.data.state === 'result') {
          beginClosing('result');
          return 'result';
        }
        if (roomResult.data.state === 'lobby') {
          routeLobby();
          return 'lobby';
        }
      }
      const data = !progressResult.error && Array.isArray(progressResult.data)
        ? progressResult.data
        : null;
      if (data) {
        progressOk = true;
        const ownFinished = Boolean(
          state.playerId
          && data.some((row) => row?.player_id === state.playerId && row?.finished === true),
        );
        if (busy === null) marked = ownFinished;
        progressRows = data;
      }
      syncingAuthoritative = true;
      if (roomOk) applyConfig(roomRow.config);
      paintProgress();
      paintAll();
      if (progressOk) evaluateProgress();
      outcome = progressOk && roomOk ? 'playing' : 'partial';
    } catch {
      // Transient network/read failures keep the sheet intact; polling retries.
      outcome = 'error';
    } finally {
      syncingAuthoritative = false;
    }
    return outcome;
  }

  // ---- Navigation, realtime, polling and cleanup --------------------------

  function beginClosing() {
    if (gone || closing) return;
    closing = true;
    clearSaveTimer();
    stopCountdown();
    if (pollTimer !== null) {
      clearPageInterval(pollTimer);
      pollTimer = null;
    }
    paintAll();
    curtain.open();
  }

  function cleanup() {
    clearSaveTimer();
    stopCountdown();
    curtain.cancel();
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

  function syncRoom(row) {
    roomRow = { ...(roomRow ?? state.room ?? {}), ...row };
    state.room = { ...(state.room ?? {}), ...roomRow };
    if (row.host_id && state.playerId) {
      state.isHost = row.host_id === state.playerId;
    }
  }

  function handleRoom(row) {
    if (gone || !row) return;
    syncRoom(row);
    if (closing) return;
    if (row.state === 'result') {
      beginClosing('result');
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
    if (closing) return;
    await refreshAuthoritative();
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
            if (gone || closing) return;
            refreshAuthoritative();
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
      if (gone || closing) return;
    }
    await refreshAuthoritative();
  }

  onPageLeave(cleanup);
  startRealtime();
  applyConfig(initialConfig);
  paintProgress();
  paintHide();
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
      timerEl,
      tools,
      sheet,
      statusLine,
    ),
    statusMsg,
    dock,
    curtain.node,
  );
});
