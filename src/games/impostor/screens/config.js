import { registerScreen, go, el, topbar } from '../../../shared/ui.js';
import { supabase, freshChannel } from '../../../shared/supabase.js';
import { state, leaveRoom, startRoomHeartbeat } from '../../../shared/state.js';
import { icons } from '../../../shared/icons.js';
import { avatarBadge } from '../../../shared/avatars.js';
import { diffIcon } from '../config-icons.js';
import {
  promptValid,
  impostorWarning,
  tooManyImpostors,
  clampVote,
  normalizeLevel,
  levelLabel,
  buildConfig,
  friendlyRoundError,
} from '../config-rules.js';
import '../config.css';

/**
 * Impostor configuration (design/estilo-cartelera/03-config-impostor.html):
 * one prompt ticket, inline difficulty radiogroup, impostor lever, vote
 * seconds stepper and the room crew. The prompt travels through the edge
 * function's existing custom-category path (category='custom').
 */
registerScreen('config', () => {
  let customLevel = 'easy';
  let impostors = 1;
  let revealOnEliminate = false;
  // Seconds each vote lasts once everybody is ready; a player who does not vote in time is skipped.
  let voteSeconds = 25;
  let promptTouched = false;
  let starting = false;

  const LEVEL_OPTIONS = [
    { id: 'easy', label: 'Fácil' },
    { id: 'medium', label: 'Medio' },
    { id: 'hard', label: 'Difícil' },
  ];

  // ---- Ticket de palabras -------------------------------------------------

  const promptInput = el('input', {
    class: 'field',
    id: 'prompt-input',
    type: 'text',
    maxlength: '40',
    placeholder: 'Personajes de Dragon Ball',
    autocomplete: 'off',
    'aria-describedby': 'prompt-error',
  });
  const promptLabel = el('label', { class: 'prompt-label' }, '¿De qué quieres las palabras?');
  promptLabel.setAttribute('for', 'prompt-input');
  const promptError = el(
    'p',
    { class: 'hint warn', id: 'prompt-error', role: 'alert', hidden: true },
    icons.alert('ic-inline'),
    el('span', {}, 'Escribe al menos 3 letras.'),
  );

  const diffCaption = el('span', { class: 'diff-caption', id: 'diff-caption' }, 'Fácil');
  const diffBtns = LEVEL_OPTIONS.map((o) =>
    el(
      'button',
      {
        class: `diff-opt diff-opt--${o.id}`,
        type: 'button',
        role: 'radio',
        'aria-checked': o.id === customLevel ? 'true' : 'false',
        'aria-label': o.label,
        tabindex: o.id === customLevel ? '0' : '-1',
        'data-level': o.id,
        onclick: () => selectLevel(o.id),
      },
      diffIcon(o.id, 'ic-inline'),
      el('span', { class: 'diff-check', 'aria-hidden': 'true' }, icons.check('ic-inline')),
    ),
  );
  const diffGroup = el(
    'div',
    { class: 'diff-options', role: 'radiogroup', 'aria-labelledby': 'lbl-diff' },
    ...diffBtns,
  );

  // ---- Impostores ---------------------------------------------------------

  const impValue = el('span', { class: 'lever-gauge', id: 'imp-gauge' }, '1');
  const impWarnText = el('span', { id: 'imp-warn-text' }, '');
  const impWarn = el(
    'p',
    { class: 'hint warn', id: 'imp-warn', role: 'status', hidden: true },
    icons.alert('ic-inline'),
    impWarnText,
  );
  const impStubNum = el('span', { id: 'imp-stub-num' }, '1');
  const impStubSmall = el('small', { id: 'imp-stub-small' }, '/0');
  const impStubLabel = el('span', { class: 't-stub-label', id: 'imp-stub-label' }, 'impostor');

  const revealToggle = el('input', { type: 'checkbox', id: 'cfg-reveal' });
  const revealRow = el(
    'label',
    { class: 'switch-row', id: 'reveal-row', hidden: true },
    revealToggle,
    el('span', { class: 'swx', 'aria-hidden': 'true' }),
    icons.eyeOff('ic-inline'),
    el('span', {}, 'Revelar impostor al expulsar'),
  );
  revealRow.setAttribute('for', 'cfg-reveal');

  // ---- Tiempo para votar --------------------------------------------------

  const voteInput = el('input', {
    class: 'field vote-field',
    id: 'vote-input',
    type: 'number',
    min: '10',
    max: '120',
    step: '1',
    value: '25',
    inputmode: 'numeric',
    'aria-label': 'Tiempo para votar en segundos',
  });
  const voteStub = el('span', { id: 'vote-stub' }, '25');

  // ---- En la sala ---------------------------------------------------------

  const playersCount = el('span', { class: 'count-num', id: 'player-count' }, '0');
  const stampNum = el('span', { class: 'live-num', id: 'stamp-num' }, '0');
  const playerList = el('ul', { class: 'players rail-crew', id: 'player-list' });

  // ---- Cabecera, boletos y dock ------------------------------------------

  const head = el(
    'section',
    { class: 'head', 'aria-labelledby': 'titulo-config' },
    el('span', { class: 'kicker' }, 'Ajustes de la partida'),
    el('h1', { class: 'heading', id: 'titulo-config' }, 'Configuración'),
    el(
      'span',
      { class: 'live-count', id: 'players-stamp', 'aria-hidden': 'true' },
      stampNum,
      ' ',
      el(
        'span',
        { class: 'live-label' },
        el('span', { class: 'live-dot', 'aria-hidden': 'true' }),
        'en sala',
      ),
    ),
    el('p', { class: 'head-sub' }, 'Elige palabra, impostores y tiempo de voto antes de repartir.'),
  );

  const wordTicket = el(
    'section',
    { class: 'ticket ticket--word', id: 'word-ticket', 'aria-labelledby': 'lbl-word' },
    el('span', { class: 't-band', 'aria-hidden': 'true' }),
    el(
      'div',
      { class: 't-main' },
      el('h2', { class: 't-title', id: 'lbl-word' }, icons.sparkles('ic-inline'), 'Palabras de la ronda'),
      el('div', { class: 'prompt-field' }, promptLabel, promptInput, promptError),
      el(
        'div',
        { class: 'diff-row', id: 'summary-level' },
        el(
          'div',
          { class: 'diff-label' },
          el('span', { class: 'diff-label-text', id: 'lbl-diff' }, 'Dificultad'),
          diffCaption,
        ),
        diffGroup,
      ),
    ),
    el(
      'div',
      { class: 't-stub', 'aria-hidden': 'true' },
      el('span', { class: 't-stub-ic' }, icons.sparkles('ic')),
      el('span', { class: 't-stub-label' }, 'Tema'),
    ),
  );

  const impTicket = el(
    'section',
    { class: 'ticket ticket--gold', id: 'imp-ticket', 'aria-labelledby': 'lbl-imp' },
    el('span', { class: 't-band', 'aria-hidden': 'true' }),
    el(
      'div',
      { class: 't-main' },
      el('h2', { class: 't-title', id: 'lbl-imp' }, icons.eyeOff('ic-inline'), 'Impostores'),
      el(
        'div',
        { class: 'lever' },
        el(
          'button',
          { class: 'lever-btn', type: 'button', 'aria-label': 'Menos impostores', onclick: () => stepImpostors(-1) },
          icons.minus('ic'),
        ),
        impValue,
        el(
          'button',
          { class: 'lever-btn', type: 'button', 'aria-label': 'Más impostores', onclick: () => stepImpostors(1) },
          icons.plus('ic'),
        ),
      ),
      impWarn,
      revealRow,
    ),
    el(
      'div',
      { class: 't-stub', 'aria-hidden': 'true' },
      el('span', { class: 't-stub-num' }, impStubNum, impStubSmall),
      impStubLabel,
    ),
  );

  const voteTicket = el(
    'section',
    { class: 'ticket ticket--cyan', id: 'vote-ticket', 'aria-labelledby': 'lbl-vote' },
    el('span', { class: 't-band', 'aria-hidden': 'true' }),
    el(
      'div',
      { class: 't-main' },
      el('h2', { class: 't-title', id: 'lbl-vote' }, icons.timer('ic-inline'), 'Tiempo para votar (seg)'),
      el(
        'div',
        { class: 'stepper' },
        el(
          'button',
          { class: 'step-btn', type: 'button', 'aria-label': 'Menos segundos', onclick: () => stepVote(-1) },
          icons.minus('ic'),
        ),
        voteInput,
        el(
          'button',
          { class: 'step-btn', type: 'button', 'aria-label': 'Más segundos', onclick: () => stepVote(1) },
          icons.plus('ic'),
        ),
      ),
      el('p', { class: 't-note' }, 'De 10 a 120 segundos'),
    ),
    el(
      'div',
      { class: 't-stub', 'aria-hidden': 'true' },
      el('span', { class: 't-stub-num' }, voteStub, el('small', {}, 's')),
      el('span', { class: 't-stub-label' }, 'votar'),
    ),
  );

  const playersTicket = el(
    'section',
    { class: 'ticket ticket--win ticket--players', id: 'players-ticket', 'aria-labelledby': 'lbl-players' },
    el('span', { class: 't-band', 'aria-hidden': 'true' }),
    el(
      'div',
      { class: 't-main t-main--wide' },
      el(
        'div',
        { class: 't-title-row' },
        el('h2', { class: 't-title', id: 'lbl-players' }, icons.users('ic-inline'), 'En la sala'),
        playersCount,
      ),
      playerList,
    ),
  );

  const statusMsg = el('p', { class: 'sr-only', id: 'status-msg', role: 'status', 'aria-live': 'polite' }, '');
  const startHint = el('p', { class: 'start-hint', id: 'start-hint', role: 'status' });
  const startLabel = el('span', { class: 'start-copy', id: 'start-label' }, 'Iniciar partida');
  const startBtn = el(
    'button',
    { class: 'start-btn', id: 'start-btn', type: 'button', onclick: () => start() },
    el('span', { class: 'start-ic', 'aria-hidden': 'true' }, icons.crown('ic')),
    startLabel,
    icons.arrowRight('ic start-go'),
  );
  const dock = el('div', { class: 'dock' }, startHint, startBtn);

  // ---- Comportamiento -----------------------------------------------------

  function paintLevels() {
    diffCaption.textContent = levelLabel(customLevel);
    for (const btn of diffBtns) {
      const on = btn.getAttribute('data-level') === customLevel;
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
      btn.tabIndex = on ? 0 : -1;
    }
  }

  function selectLevel(level) {
    customLevel = normalizeLevel(level);
    paintLevels();
    statusMsg.textContent = `Dificultad seleccionada: ${levelLabel(customLevel)}.`;
  }

  diffGroup.addEventListener('keydown', (event) => {
    const current = diffBtns.indexOf(document.activeElement);
    if (current === -1) return;
    let next = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (current + 1) % diffBtns.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (current - 1 + diffBtns.length) % diffBtns.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = diffBtns.length - 1;
    if (next === null) return;
    event.preventDefault();
    selectLevel(diffBtns[next].getAttribute('data-level'));
    diffBtns[next].focus();
  });

  function syncPrompt() {
    const showErr = !promptValid(promptInput.value) && promptTouched;
    promptError.hidden = !showErr;
    if (promptTouched) promptInput.setAttribute('aria-invalid', String(showErr));
  }

  promptInput.addEventListener('input', () => {
    promptTouched = true;
    syncPrompt();
    refreshStartState();
  });
  promptInput.addEventListener('blur', () => {
    promptTouched = true;
    syncPrompt();
  });

  function validateImpostors() {
    const n = state.roomPlayers?.length ?? 0;
    const warning = impostorWarning(n, impostors);
    impWarnText.textContent = warning;
    impWarn.hidden = !warning;
    const danger = warning !== '';
    impValue.classList.toggle('danger', danger);
    impTicket.classList.toggle('is-danger', danger);
    impStubNum.textContent = String(impostors);
    impStubSmall.textContent = `/${n}`;
    impStubLabel.textContent = impostors === 1 ? 'impostor' : 'impostores';
  }

  function syncRevealRow() {
    const show = impostors >= 2;
    revealRow.hidden = !show;
    if (!show) {
      revealToggle.checked = false;
      revealOnEliminate = false;
    }
  }

  revealToggle.addEventListener('change', () => {
    revealOnEliminate = revealToggle.checked;
  });

  function stepImpostors(delta) {
    impostors = Math.max(1, impostors + delta);
    impValue.textContent = String(impostors);
    syncRevealRow();
    validateImpostors();
    refreshStartState();
  }

  function setVote(value) {
    voteSeconds = clampVote(value);
    voteInput.value = String(voteSeconds);
    voteStub.textContent = String(voteSeconds);
  }
  function stepVote(delta) {
    setVote(voteSeconds + delta);
  }
  voteInput.addEventListener('change', () => setVote(voteInput.value));
  voteInput.addEventListener('input', () => {
    if (voteInput.value === '') return;
    const n = Math.round(Number(voteInput.value));
    if (Number.isFinite(n) && n >= 10 && n <= 120) {
      voteSeconds = n;
      voteStub.textContent = String(n);
    }
  });

  function renderPlayers() {
    const players = state.roomPlayers ?? [];
    playersCount.textContent = String(players.length);
    stampNum.textContent = String(players.length);
    playerList.replaceChildren(
      ...players.map((p) => {
        const li = el(
          'li',
          {},
          p.id === state.room?.host_id
            ? icons.crown('ic-inline crown-gold')
            : icons.users('ic-inline dim'),
          avatarBadge(p, { el, icons }),
          p.name,
        );
        if (p.id === state.playerId) li.append(el('span', { class: 'you' }, 'tú'));
        return li;
      }),
    );
    validateImpostors();
    refreshStartState();
  }

  function refreshStartState() {
    if (starting) return;
    const n = state.roomPlayers?.length ?? 0;
    const block = (icon, text) => {
      startHint.replaceChildren(icon, el('span', {}, text));
      startBtn.disabled = true;
    };
    const missing = 3 - n;
    if (missing > 0) {
      block(icons.users('ic-inline'), `Faltan ${missing} ${missing === 1 ? 'jugador' : 'jugadores'} para empezar`);
      return;
    }
    if (tooManyImpostors(n, impostors)) {
      block(icons.alert('ic-inline'), 'Demasiados impostores para la experiencia de juego');
      return;
    }
    if (!promptValid(promptInput.value)) {
      block(icons.alert('ic-inline'), 'Escribe de qué quieres las palabras para iniciar');
      return;
    }
    startHint.replaceChildren();
    startBtn.disabled = false;
  }

  // Native alert() dialogs broke the whole look, so every blocker is stated in
  // the screen itself and the button explains why it cannot be pressed.
  async function start() {
    if (starting) return;
    promptTouched = true;
    syncPrompt();
    const n = state.roomPlayers?.length ?? 0;
    if (!promptValid(promptInput.value) || n < 3 || tooManyImpostors(n, impostors)) {
      refreshStartState();
      return;
    }

    starting = true;
    startBtn.disabled = true;
    startLabel.textContent = 'Repartiendo…';
    startHint.replaceChildren();
    statusMsg.textContent = 'Repartiendo roles y palabras…';

    // The update replaces the whole config; carry over the server's word history.
    let recentWords = null;
    try {
      const { data: cur } = await supabase.from('rooms').select('config').eq('id', state.roomCode).single();
      if (Array.isArray(cur?.config?.recent_words)) recentWords = cur.config.recent_words;
    } catch {
      // A failed read must not block saving.
    }

    const config = buildConfig({
      recentWords,
      prompt: promptInput.value,
      level: customLevel,
      impostors,
      revealOnEliminate,
      voteSeconds,
    });
    const { error: cfgErr } = await supabase
      .from('rooms')
      .update({ config })
      .eq('id', state.roomCode);
    if (cfgErr) {
      starting = false;
      startLabel.textContent = 'Iniciar partida';
      startBtn.disabled = false;
      startHint.replaceChildren(icons.alert('ic-inline'), el('span', {}, 'No se pudo guardar la configuración'));
      return;
    }

    const { data, error: fnErr } = await supabase.functions.invoke('start-round', {
      body: { room_code: state.roomCode },
    });
    if (fnErr || !data?.ok) {
      starting = false;
      startLabel.textContent = 'Iniciar partida';
      startBtn.disabled = false;
      const reason = friendlyRoundError(fnErr?.message ?? data?.error ?? '');
      startHint.replaceChildren(icons.alert('ic-inline'), el('span', {}, reason));
      return;
    }
    // Stop listening to the players feed before the countdown screen takes
    // over — config no longer owns the room's live channels.
    channel.unsubscribe();
    state.channel = null;
    go('countdown', { startedAt: data.round.started_at });
  }

  // Live players while hosting.
  const channel = freshChannel(`config:${state.roomCode}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'players', filter: `room_code=eq.${state.roomCode}` },
      async () => {
        const { data } = await supabase
          .from('players')
          .select('id, name, avatar')
          .eq('room_code', state.roomCode)
          .order('joined_at');
        state.roomPlayers = data ?? [];
        renderPlayers();
      },
    )
    .subscribe();
  state.channel = channel;
  if (state.isHost) startRoomHeartbeat(state.roomCode);

  (async () => {
    const [{ data: players }, { data: room }] = await Promise.all([
      supabase.from('players').select('id, name, avatar').eq('room_code', state.roomCode).order('joined_at'),
      supabase.from('rooms').select('host_id, config').eq('id', state.roomCode).single(),
    ]);
    state.room = room ? { ...state.room, ...room } : state.room;
    state.roomPlayers = players ?? [];
    const saved = room?.config;
    if (saved && typeof saved === 'object') {
      if (saved.category === 'custom' && typeof saved.custom_category === 'string') {
        promptInput.value = saved.custom_category;
      }
      if (saved.custom_level === 'easy' || saved.custom_level === 'medium' || saved.custom_level === 'hard') {
        customLevel = saved.custom_level;
      }
      if (Number.isInteger(saved.impostors) && saved.impostors >= 1) impostors = saved.impostors;
      revealOnEliminate = saved.reveal_on_eliminate === true;
      revealToggle.checked = revealOnEliminate;
      if (Number.isInteger(saved.vote_seconds)) {
        voteSeconds = clampVote(saved.vote_seconds);
        voteInput.value = String(voteSeconds);
        voteStub.textContent = String(voteSeconds);
      }
    }
    impValue.textContent = String(impostors);
    paintLevels();
    syncRevealRow();
    syncPrompt();
    renderPlayers();
  })();

  const leave = () => {
    if (state.isHost && state.room?.state === 'lobby') go('lobby');
    else leaveRoom().finally(() => go('home'));
  };
  const bar = topbar(leave, 'Volver');
  bar.insertBefore(el('span', { class: 'topbar-title' }, 'Impostor'), bar.children[1] ?? null);

  return el(
    'main',
    { class: 'screen config config-screen has-dock' },
    bar,
    el('div', { class: 'stage' }, head, wordTicket, impTicket, voteTicket, playersTicket, statusMsg),
    dock,
  );
});
