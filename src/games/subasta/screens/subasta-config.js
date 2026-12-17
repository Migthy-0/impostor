import { registerScreen, go, el, topbar } from '../../../shared/ui.js';
import { supabase, freshChannel } from '../../../shared/supabase.js';
import { icons } from '../../../shared/icons.js';
import { state, isRoomDeleted, startRoomHeartbeat } from '../../../shared/state.js';
import { pageTimeout, clearPageTimeout } from '../../../shared/lifecycle.js';
import { generatingOverlay } from '../../../shared/components/generating-overlay.js';
import {
  MAX_THEME,
  ERROR_COPY,
  CATALOG_TIMEOUT_MS,
  CATALOG_TIMEOUT_COPY,
  THEME_HELP,
  THEME_HELP_STRONG,
  THEME_HELP_ERROR,
  themeValid,
  catalogCount,
  friendlyCatalogError,
  secretCountText,
} from '../config-rules.js';
import { CARD_WARNING, guardCardPaste, isCardLike } from '../../../shared/text-privacy.js';
import '../subasta-config.css';

/**
 * Subasta config (host), design/estilo-cartelera/04-subasta-config.html:
 * one theme ticket with example chips, the $20 / 4-slot rules reminder, the
 * generation overlay with sealed lots and the ready ticket with the real lot
 * count. The catalog items and tiers stay hidden on the server response only.
 * Host also plays — no host-only settings here.
 */
registerScreen('subasta-config', () => {
  const CHIPS = [
    { label: 'Dragon Ball', tema: 'Personajes de Dragon Ball' },
    { label: 'Tacos mexicanos', tema: 'Tacos mexicanos' },
    { label: 'Superhéroes', tema: 'Superhéroes' },
  ];

  let phase = 'form'; // 'form' | 'generating' | 'ready'
  let errorKind = null; // null | 'validation' | 'card' | 'server'
  let errorMessage = '';
  let busy = false;
  let left = false;
  let generatedTheme = '';
  let generatedCount = 0;
  let activeOverlay = null;
  let watcher = null;
  let generateTimer = null;

  // ---- Head ---------------------------------------------------------------

  const head = el(
    'section',
    { class: 'head', 'aria-labelledby': 'titulo-subasta' },
    el('span', { class: 'kicker' }, 'Subasta · tema y catálogo'),
    el('h1', { class: 'heading', id: 'titulo-subasta' }, 'Configurar', el('br'), 'subasta'),
    el('p', { class: 'head-sub' }, 'Escribe un tema'),
  );

  // ---- Theme ticket -------------------------------------------------------

  const formStateText = el('span', { id: 'form-state-text' }, 'Tema de la subasta');
  const formState = el(
    'span',
    { class: 't-state t-state--open', id: 'form-state' },
    el('span', { class: 'state-dot', id: 'state-dot', 'aria-hidden': 'true' }),
    formStateText,
  );

  const input = el('input', {
    class: 'tema-input',
    id: 'tema',
    name: 'tema',
    type: 'text',
    inputmode: 'text',
    maxlength: String(MAX_THEME),
    placeholder: 'Personajes de Dragon Ball',
    autocomplete: 'off',
    'aria-describedby': 'tema-help status-line',
  });
  const themeLabel = el('label', { class: 't-label field-label' }, 'Tema para la subasta');
  themeLabel.setAttribute('for', 'tema');
  const themeHelp = el('p', { class: 'tema-help', id: 'tema-help' });

  const charCount = el('span', { id: 'char-count' }, '0');

  const chipButtons = CHIPS.map((chip) =>
    el(
      'button',
      {
        class: 'chip',
        type: 'button',
        'data-tema': chip.tema,
        onclick: () => applyChip(chip.tema),
      },
      chip.label,
    ),
  );
  const examples = el(
    'div',
    { class: 'ejemplos', role: 'group', 'aria-label': 'Ejemplos de tema' },
    ...chipButtons,
  );

  const formTicket = el(
    'form',
    { class: 'ticket ticket--subasta ticket--bottom', id: 'form-tema', novalidate: true },
    el('span', { class: 't-band', 'aria-hidden': 'true' }),
    el(
      'div',
      { class: 't-main' },
      el(
        'div',
        { class: 't-top' },
        el('span', { class: 't-badge' }, icons.gavel('ic'), 'Subasta'),
        formState,
      ),
      themeLabel,
      input,
      themeHelp,
      examples,
    ),
    el(
      'div',
      { class: 't-stub' },
      el('span', { class: 't-label' }, 'Caracteres'),
      el('span', { class: 't-count-sm' }, charCount, el('small', {}, `/${MAX_THEME}`)),
    ),
  );

  // ---- Rules reminder (real player count) ---------------------------------

  const playerCount = state.roomPlayers?.length ?? 0;
  const playerCountText = playerCount === 1 ? '1 jugador' : `${playerCount} jugadores`;
  const rules = el(
    'aside',
    { class: 'rules', 'aria-label': 'Reglas de la subasta' },
    el('span', { class: 'rules-ic', 'aria-hidden': 'true' }, icons.users('ic')),
    el(
      'div',
      { class: 'rules-copy' },
      el('span', { class: 't-label' }, 'Reglas para todos'),
      el(
        'p',
        { class: 'rules-line' },
        'Todos tienen ',
        el('strong', {}, '$20'),
        ' y ',
        el('strong', {}, '4 espacios'),
        el(
          'span',
          { class: 'rules-slots', 'aria-hidden': 'true' },
          el('i'),
          el('i'),
          el('i'),
          el('i'),
        ),
        ' ',
        el('small', {}, `(${playerCountText})`),
      ),
    ),
  );

  const stageForm = el('div', { class: 'stage-form', id: 'stage-form' }, formTicket, rules);

  // ---- Ready view (catalog count only; never item names or levels) --------

  const readyTheme = el('h2', { class: 't-host', id: 'ready-title' });
  const readyCount = el('span', { class: 't-count-sm', id: 'ready-count' }, '0');
  const readyBoardCount = el('span', { class: 'ready-board-count', id: 'ready-board-count' });

  const readyBoard = el(
    'div',
    { class: 'ready-board' },
    el('span', { class: 'ready-board-ic', 'aria-hidden': 'true' }, icons.lock('ic')),
    el(
      'div',
      { class: 'ready-board-copy' },
      el('strong', { class: 'ready-board-title', id: 'ready-board-title' }, 'Tablero listo'),
      readyBoardCount,
    ),
  );

  const ready = el(
    'section',
    { class: 'ready', id: 'ready', 'aria-labelledby': 'ready-title', hidden: true },
    el(
      'div',
      { class: 'ticket ticket--subasta ticket--bottom' },
      el('span', { class: 't-band', 'aria-hidden': 'true' }),
      el(
        'div',
        { class: 't-main' },
        el(
          'div',
          { class: 't-top' },
          el('span', { class: 't-badge' }, icons.gavel('ic'), 'Subasta'),
          el(
            'span',
            { class: 't-state t-state--open' },
            el('span', { class: 'state-dot', 'aria-hidden': 'true' }),
            'Catálogo listo',
          ),
        ),
        el('span', { class: 't-label' }, 'Tema elegido'),
        readyTheme,
        readyBoard,
      ),
      el(
        'div',
        { class: 't-stub' },
        el('span', { class: 't-label' }, 'Lotes listos'),
        readyCount,
      ),
    ),
  );

  // ---- Dock, CTA and status -----------------------------------------------

  const ctaIcon = el('span', { class: 'cta-ic', 'aria-hidden': 'true' }, icons.sparkles('ic'));
  const ctaLabel = el('strong', { id: 'cta-label' }, 'Generar catálogo');
  const cta = el(
    'button',
    { class: 'cta', id: 'generar', type: 'button', onclick: () => onCta() },
    ctaIcon,
    el('span', { class: 'cta-copy' }, ctaLabel),
    icons.arrowRight('ic cta-go'),
  );

  const statusText = el('span', { id: 'status-text' }, ERROR_COPY);
  const statusLine = el(
    'p',
    { class: 'status-line', id: 'status-line', role: 'alert', hidden: true },
    icons.alert('ic'),
    statusText,
  );

  const statusMsg = el(
    'p',
    { class: 'sr-only', id: 'status-msg', role: 'status', 'aria-live': 'polite' },
    '',
  );

  // ---- Painting -----------------------------------------------------------

  function updateCount() {
    charCount.textContent = String(input.value.length);
  }

  function paintHelp(validationError) {
    if (errorKind === 'card') {
      themeHelp.replaceChildren(CARD_WARNING);
      return;
    }
    if (validationError) {
      themeHelp.replaceChildren(THEME_HELP_ERROR);
      return;
    }
    themeHelp.replaceChildren(THEME_HELP, ' ', el('strong', {}, THEME_HELP_STRONG));
  }

  function paint() {
    const validationError = phase === 'form' && (errorKind === 'validation' || errorKind === 'card');
    stageForm.hidden = phase !== 'form';
    ready.hidden = phase !== 'ready';

    formTicket.classList.toggle('is-error', validationError);
    formState.classList.toggle('t-state--open', !validationError);
    formState.classList.toggle('t-state--warn', validationError);
    formStateText.textContent = validationError ? 'Revisa el tema' : 'Tema de la subasta';
    if (validationError) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    paintHelp(validationError);

    statusLine.hidden = !errorKind;
    statusText.textContent =
      errorKind === 'validation' ? ERROR_COPY
        : errorKind === 'card' ? CARD_WARNING
          : errorKind === 'server' ? errorMessage : ERROR_COPY;

    if (phase === 'generating') {
      cta.disabled = true;
      ctaLabel.textContent = 'Generando…';
      ctaIcon.replaceChildren(icons.sparkles('ic'));
    } else if (phase === 'ready') {
      cta.disabled = busy;
      ctaLabel.textContent = 'Entrar a la subasta';
      ctaIcon.replaceChildren(icons.check('ic'));
    } else {
      cta.disabled = busy;
      ctaLabel.textContent = 'Generar catálogo';
      ctaIcon.replaceChildren(icons.sparkles('ic'));
    }

    if (phase === 'ready') {
      readyTheme.textContent = generatedTheme;
      readyCount.textContent = String(generatedCount);
      readyBoardCount.textContent = secretCountText(generatedCount);
      statusMsg.textContent = `Catálogo listo. ${secretCountText(generatedCount)} en el tablero.`;
    } else if (phase === 'generating') {
      statusMsg.textContent = 'Creando el catálogo. Puede tardar hasta un minuto.';
    } else if (errorKind === 'card') {
      statusMsg.textContent = `Error: ${CARD_WARNING}`;
    } else if (validationError) {
      statusMsg.textContent = 'Error: escribe un tema de al menos 3 letras.';
    } else if (errorKind === 'server') {
      statusMsg.textContent = `Error: ${errorMessage}`;
    } else {
      statusMsg.textContent = 'Configurar subasta. Escribe un tema para armar el catálogo.';
    }
  }

  function clearError() {
    if (!errorKind) return;
    errorKind = null;
    errorMessage = '';
    paint();
  }

  function applyChip(tema) {
    input.value = tema;
    updateCount();
    if (phase === 'form') clearError();
    input.focus?.();
  }

  function clearGenerateTimer() {
    if (generateTimer !== null) {
      clearPageTimeout(generateTimer);
      generateTimer = null;
    }
  }

  /** Best-effort marker clear on a fresh read: preserves whatever was written
   *  meanwhile (including a catalog from a late edge-function success). */
  async function clearGeneratingMarker() {
    try {
      const { data: room } = await supabase
        .from('rooms')
        .select('config')
        .eq('id', state.roomCode)
        .maybeSingle();
      const config = room?.config;
      if (!config || !Object.hasOwn(config, 'catalog_generating_since')) return;
      const next = { ...config };
      delete next.catalog_generating_since;
      await supabase.from('rooms').update({ config: next }).eq('id', state.roomCode);
    } catch {
      // The lobby's 90 s staleness cutoff is the safety net if this fails.
    }
  }

  function cleanupOverlay() {
    clearGenerateTimer();
    if (activeOverlay) {
      activeOverlay.remove?.();
      activeOverlay = null;
    }
    document.querySelector?.('.gen-overlay')?.remove?.();
  }

  async function functionErrorText(fnErr) {
    const ctx = fnErr?.context;
    if (ctx && typeof ctx.json === 'function') {
      try {
        const body = await ctx.json();
        if (body?.error) return String(body.error);
      } catch {
        // Fall back to the transport message below.
      }
    }
    return fnErr?.message ?? '';
  }

  function blockCardLike() {
    errorKind = 'card';
    errorMessage = '';
    paint();
  }

  function onCta() {
    if (phase === 'ready') enterAuction();
    else if (phase === 'form') generate();
  }

  // ---- Generate the catalog ----------------------------------------------

  async function generate() {
    if (busy || phase !== 'form' || left) return;
    const theme = input.value.trim();
    if (isCardLike(theme)) {
      blockCardLike();
      input.focus?.();
      return;
    }
    if (!themeValid(theme)) {
      errorKind = 'validation';
      errorMessage = '';
      paint();
      input.focus?.();
      return;
    }

    busy = true;
    errorKind = null;
    errorMessage = '';
    phase = 'generating';
    paint();
    let marked = false;

    // Blocking overlay: the catalog can take up to a minute; the page must say
    // so instead of looking frozen (a reload here orphans the room).
    const overlay = generatingOverlay();
    activeOverlay = overlay;
    document.body.append(overlay);

    try {
      // Never build the config from client memory: if the lobby's initial
      // fetch had not landed yet, state.room is null and this update would
      // REPLACE the room config, dropping config.game ('subasta') — the
      // joiners would then take the impostor branch on /subasta and crash
      // into a screen that page never mounts. Re-read the row instead and
      // merge the theme into THAT.
      const { data: room, error: readErr } = await supabase
        .from('rooms')
        .select('config')
        .eq('id', state.roomCode)
        .maybeSingle();
      if (left) return;
      if (readErr || !room) throw new Error('No se pudo leer la sala, intenta de nuevo');

      // Save the theme so the edge function reads it from the room config.
      // This screen only exists for subasta: force the marker so a stale or
      // partial row can never turn the room into an impostor room.
      const { error: cfgErr } = await supabase
        .from('rooms')
        .update({
          config: {
            ...(room.config ?? {}),
            auction_theme: theme,
            game: 'subasta',
            catalog_generating_since: new Date().toISOString(),
          },
        })
        .eq('id', state.roomCode);
      if (left) return;
      if (cfgErr) throw new Error('No se pudo guardar el tema');
      marked = true;

      const request = supabase.functions.invoke('subasta-catalog', {
        body: { room_code: state.roomCode },
      });
      const timeout = new Promise((_, reject) => {
        clearGenerateTimer();
        generateTimer = pageTimeout(() => {
          generateTimer = null;
          reject(new Error(CATALOG_TIMEOUT_COPY));
        }, CATALOG_TIMEOUT_MS);
      });
      let result;
      try {
        result = await Promise.race([request, timeout]);
      } finally {
        clearGenerateTimer();
      }
      if (left) return;
      const { data, error: fnErr } = result;
      if (fnErr) throw new Error(await functionErrorText(fnErr));
      if (data?.error) throw new Error(data.error);
      if (!data?.ok) throw new Error('No se pudo armar el catálogo');
      const count = catalogCount(data);
      if (!count) throw new Error('No se pudo armar el catálogo');

      overlay.remove?.();
      if (activeOverlay === overlay) activeOverlay = null;
      busy = false;
      generatedTheme = theme;
      generatedCount = count;
      phase = 'ready';
      errorKind = null;
      errorMessage = '';
      paint();
      cta.focus?.();
    } catch (error) {
      clearGenerateTimer();
      if (marked) await clearGeneratingMarker();
      if (left) return;
      overlay.remove?.();
      if (activeOverlay === overlay) activeOverlay = null;
      busy = false;
      phase = 'form';
      errorKind = 'server';
      errorMessage = friendlyCatalogError(error?.message ?? error);
      paint();
    }
  }

  // ---- Enter the auction (room goes playing) ------------------------------

  async function enterAuction() {
    if (busy || phase !== 'ready' || left) return;
    busy = true;
    errorKind = null;
    errorMessage = '';
    paint();
    try {
      const { error } = await supabase
        .from('rooms')
        .update({ state: 'playing', started_at: new Date().toISOString() })
        .eq('id', state.roomCode);
      if (left) return;
      if (error) throw new Error('No se pudo entrar a la subasta');
      enterGame();
    } catch (error) {
      if (left) return;
      busy = false;
      errorKind = 'server';
      errorMessage = friendlyCatalogError(error?.message ?? error);
      paint();
    }
  }

  function enterGame() {
    if (left) return;
    left = true;
    cleanupOverlay();
    watcher?.unsubscribe?.();
    if (state.channel === watcher) state.channel = null;
    go('subasta-game');
  }

  function leaveToLobby() {
    if (left) return;
    left = true;
    cleanupOverlay();
    watcher?.unsubscribe?.();
    if (state.channel === watcher) state.channel = null;
    go('lobby');
  }

  // ---- Input wiring -------------------------------------------------------

  input.addEventListener('input', () => {
    updateCount();
    const blocked = isCardLike(input.value);
    if (phase === 'form' && blocked) {
      if (errorKind !== 'card') blockCardLike();
      return;
    }
    if (phase === 'form' && errorKind === 'card') {
      clearError();
      return;
    }
    if (phase === 'form' && errorKind === 'validation' && themeValid(input.value)) clearError();
  });
  guardCardPaste(input, () => {
    if (phase === 'form') blockCardLike();
  });

  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault?.();
    onCta();
  });

  formTicket.addEventListener('submit', (event) => {
    event.preventDefault?.();
    onCta();
  });

  // ---- Room watcher: deleted while configuring, or started elsewhere -------

  watcher = freshChannel(`subasta-config:${state.roomCode}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${state.roomCode}` },
      (payload) => {
        if (left) return;
        // Host destroyed the room (or it vanished) while we were configuring:
        // there is no lobby to return to — go home.
        if (isRoomDeleted(payload)) {
          left = true;
          cleanupOverlay();
          watcher.unsubscribe();
          if (state.channel === watcher) state.channel = null;
          state.notice = 'Quien creó la sala salió de la sala.';
          go('home');
          return;
        }
        const row = payload.new;
        if (!row) return;
        if (row.state === 'playing') enterGame();
      },
    )
    .subscribe();
  state.channel = watcher;
  if (state.isHost) startRoomHeartbeat(state.roomCode);

  const bar = topbar(() => leaveToLobby(), 'Volver');
  bar.insertBefore(el('span', { class: 'topbar-title' }, 'Subasta'), bar.children[1] ?? null);

  updateCount();
  paint();

  return el(
    'main',
    { class: 'screen subasta-config subasta-config-screen has-dock', 'data-game': 'subasta' },
    bar,
    el('div', { class: 'stage' }, head, stageForm, ready),
    statusMsg,
    el('div', { class: 'dock' }, cta, statusLine),
  );
});
