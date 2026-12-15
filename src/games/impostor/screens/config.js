import { registerScreen, go, el, topbar } from '../../../shared/ui.js';
import { supabase, freshChannel } from '../../../shared/supabase.js';
import { state, leaveRoom, startRoomHeartbeat } from '../../../shared/state.js';
import { icons, CATEGORY_ICONS } from '../../../shared/icons.js';
import { CATEGORIES } from '../wordpacks.js';
import { avatarBadge } from '../../../shared/avatars.js';
import { onPageLeave } from '../../../shared/lifecycle.js';

registerScreen('config', () => {
  let category = CATEGORIES[0].id;
  let impostors = 1;
  let revealOnEliminate = false;
  // Seconds each vote lasts once everybody is ready; a player who does not vote in time is skipped.
  let voteSeconds = 25;
  const voteSecondsInput = el('input', {
    class: 'field',
    type: 'number',
    min: '10',
    max: '120',
    step: '1',
    value: '25',
    'aria-label': 'Tiempo para votar en segundos',
  });
  voteSecondsInput.addEventListener('change', () => {
    const n = Math.round(Number(voteSecondsInput.value));
    voteSeconds = Number.isFinite(n) ? Math.min(120, Math.max(10, n)) : 25;
    voteSecondsInput.value = String(voteSeconds);
  });
  const voteRow = el('div', { class: 'cfg-row' }, el('span', {}, 'Tiempo para votar (seg)'), voteSecondsInput);
  // 'custom' = the host writes the category and the AI picks the word.
  const CUSTOM = 'custom';

  const impValue = el('span', { class: 'lever-gauge' }, '1');
  const impWarn = el('p', { class: 'hint warn', role: 'status' }, '');
  const playerCountEl = el('span', { class: 'count-num' }, '0');

  /** Server rule: reject when impostors * 2 >= players. */
  const maxImpostors = (n) => Math.max(1, Math.floor((n - 1) / 2));

  function impValid() {
    const n = state.roomPlayers?.length ?? 0;
    return !(n > 2 && impostors * 2 >= n);
  }
  function validate() {
    const n = state.roomPlayers?.length ?? 0;
    if (n > 2 && impostors * 2 >= n) {
      impWarn.replaceChildren(
        icons.alert('ic-inline'),
        ` Con ${n} jugadores caben hasta ${maxImpostors(n)}`,
      );
      impValue.classList.add('danger');
    } else {
      impWarn.replaceChildren('');
      impValue.classList.remove('danger');
    }
  }
  function step(d) {
    impostors = Math.max(1, impostors + d);
    impValue.textContent = String(impostors);
    syncRevealRow();
    validate();
    refreshStartState();
  }

  // Two ways to get the word: pick a category from a list, or ask the AI.
  // The list is a custom dropdown (button + menu): the native <select> popup is
  // OS-drawn and cannot be styled to match the theme.
  const catIconSlot = el('span', { class: 'lbl-ic' }, icons[CATEGORY_ICONS[CATEGORIES[0].id]]?.('ic') ?? icons.tags('ic'));
  let mode = 'list';
  let listCategory = CATEGORIES[0].id;
  const iconFor = (id, cls) => icons[CATEGORY_ICONS[id]]?.(cls) ?? icons.tags(cls);

  const selectLabel = el('span', { class: 'cat-select-label' });
  const selectIcon = el('span', { class: 'cat-select-icon' });
  const menu = el('div', { class: 'cat-menu', role: 'listbox', 'aria-label': 'Categorías' });
  menu.style.display = 'none';
  const trigger = el(
    'button',
    { class: 'cat-select', type: 'button', 'aria-haspopup': 'listbox', 'aria-expanded': 'false' },
    selectIcon,
    selectLabel,
    el('span', { class: 'caret', 'aria-hidden': 'true' }),
  );
  const setMenu = (open) => {
    menu.style.display = open ? '' : 'none';
    trigger.setAttribute('aria-expanded', String(open));
  };
  trigger.addEventListener('click', () => setMenu(menu.style.display === 'none'));
  const outside = (e) => {
    if (!trigger.isConnected) return document.removeEventListener('click', outside);
    if (!listRow.contains(e.target)) setMenu(false);
  };
  const onConfigKeydown = (e) => e.key === 'Escape' && setMenu(false);
  document.addEventListener('click', outside);
  document.addEventListener('keydown', onConfigKeydown);
  onPageLeave(() => {
    document.removeEventListener('click', outside);
    document.removeEventListener('keydown', onConfigKeydown);
  });
  for (const c of CATEGORIES) {
    menu.append(
      el(
        'button',
        {
          class: 'cat-option',
          type: 'button',
          role: 'option',
          'data-cat': c.id,
          onclick: () => {
            listCategory = c.id;
            paintCategory();
            refreshStartState();
          },
        },
        iconFor(c.id, 'ic-inline'),
        c.name,
      ),
    );
  }
  const listRow = el('div', { class: 'cat-list' }, trigger, menu);

  const MODES = [
    { id: 'list', label: 'Elegir de la lista', icon: 'tags' },
    { id: 'ai', label: 'Preguntar a la IA', icon: 'sparkles' },
  ];
  const modeBtns = MODES.map((m) =>
    el(
      'button',
      {
        class: 'cat-chip',
        type: 'button',
        onclick: () => {
          mode = m.id;
          paintCategory();
          refreshStartState();
          if (mode === 'ai') customInput.focus();
        },
      },
      icons[m.icon]('ic-inline'),
      m.label,
    ),
  );
  const modeRow = el('div', { class: 'cat-chips', role: 'group', 'aria-label': 'Cómo elegir la palabra' }, modeBtns);

  function paintCategory() {
    category = mode === 'ai' ? CUSTOM : listCategory;
    MODES.forEach((m, i) => modeBtns[i].setAttribute('aria-pressed', String(m.id === mode)));
    const current = CATEGORIES.find((c) => c.id === listCategory);
    selectLabel.textContent = current.name;
    selectIcon.replaceChildren(iconFor(listCategory, 'ic-inline'));
    for (const opt of menu.children) opt.setAttribute('aria-selected', String(opt.dataset.cat === listCategory));
    catIconSlot.replaceChildren(mode === 'ai' ? icons.sparkles('ic') : iconFor(listCategory, 'ic'));
    listRow.style.display = mode === 'list' ? '' : 'none';
    customRow.style.display = mode === 'ai' ? '' : 'none';
    setMenu(false);
  }
  const customInput = el('input', {
    class: 'field',
    type: 'text',
    maxlength: 40,
    placeholder: 'Ej. cosas de cocina',
    autocomplete: 'off',
    'aria-label': 'Escribe tu propia categoría',
  });
  // Traffic light: how far from the obvious the AI may go. Green by default.
  let customLevel = 'easy';
  const LEVEL_OPTIONS = [
    { id: 'easy', label: 'Fácil', hint: 'La más típica' },
    { id: 'medium', label: 'Medio', hint: 'Conocida, menos obvia' },
    { id: 'hard', label: 'Difícil', hint: 'Rebuscada' },
  ];
  const levelHint = el('p', { class: 'hint level-hint' });
  const levelBtns = LEVEL_OPTIONS.map((o) =>
    el(
      'button',
      {
        class: `cat-chip level-chip level-${o.id}`,
        type: 'button',
        onclick: () => {
          customLevel = o.id;
          paintLevels();
        },
      },
      el('span', { class: 'level-dot', 'aria-hidden': 'true' }),
      o.label,
    ),
  );
  function paintLevels() {
    LEVEL_OPTIONS.forEach((o, i) => levelBtns[i].setAttribute('aria-pressed', String(o.id === customLevel)));
    levelHint.textContent = LEVEL_OPTIONS.find((o) => o.id === customLevel).hint;
  }
  paintLevels();
  const customRow = el(
    'div',
    { class: 'custom-cat' },
    customInput,
    el('div', { class: 'cat-chips', role: 'group', 'aria-label': 'Dificultad de la palabra' }, levelBtns),
    levelHint,
  );
  customRow.style.display = 'none';
  customInput.addEventListener('input', refreshStartState);
  paintCategory();
  const catRow = el(
    'div',
    { class: 'fld' },
    el('p', { class: 'rlabel' }, catIconSlot, 'Categoría de la palabra'),
    modeRow,
    listRow,
    customRow,
  );

  // Impostors: a lever whose gauge blushes to warning pink as the danger edge
  // (impostors*2 >= players) gets near.
  const impRow = el(
    'div',
    { class: 'fld' },
    el('label', { class: 'rlabel' }, icons.secret('ic'), 'Impostores'),
    el('div', { class: 'lever' },
      el('button', { class: 'lever-btn', 'aria-label': 'Menos impostores', onclick: () => step(-1) }, icons.minus()),
      impValue,
      el('button', { class: 'lever-btn danger-hint', 'aria-label': 'Más impostores', onclick: () => step(1) }, icons.plus()),
    ),
    impWarn,
  );

  const playerList = el('ul', { class: 'players compact rail-crew' });
  const startHint = el('p', { class: 'hint start-hint', role: 'status' }, '');
  const startBtn = el(
    'button',
    // Deferred: `start` is declared below this button (const, so reading it
    // here would hit the temporal dead zone).
    { class: 'btn primary', onclick: () => start() },
    icons.crown('ic-inline'),
    ' Iniciar partida',
  );

  /** Server rules said out loud, so the button never fails silently. */
  function refreshStartState() {
    const n = state.roomPlayers?.length ?? 0;
    if (startBtn.textContent !== 'Repartiendo…') {
      const missing = 3 - n;
      if (missing > 0) {
        startHint.replaceChildren(
          icons.users('ic-inline'),
          ` Faltan ${missing} ${missing === 1 ? 'jugador' : 'jugadores'} para empezar`,
        );
        startBtn.disabled = true;
        return;
      }
      if (impostors * 2 >= n) {
        startHint.replaceChildren(
          icons.alert('ic-inline'),
          ' Baja los impostores para poder repartir',
        );
        startBtn.disabled = true;
        return;
      }
      if (category === CUSTOM && customInput.value.trim().length < 2) {
        startHint.replaceChildren(icons.sparkles('ic-inline'), ' Escribe tu categoría para empezar');
        startBtn.disabled = true;
        return;
      }
    }
    startHint.replaceChildren('');
    startBtn.disabled = false;
  }

  // Only meaningful with 2+ impostors: a single elimination ends the round anyway.
  const revealToggle = el('input', { type: 'checkbox', id: 'cfg-reveal' });
  revealToggle.addEventListener('change', () => {
    revealOnEliminate = revealToggle.checked;
  });
  const revealRow = el(
    'label',
    { class: 'public', for: 'cfg-reveal' },
    revealToggle,
    el('span', { class: 'swx', 'aria-hidden': 'true' }),
    icons.secret('ic'),
    'Revelar impostor al expulsar',
  );
  // style.display, not the hidden attribute: the .public class sets its own
  // display and would win over [hidden].
  function syncRevealRow() {
    revealRow.style.display = impostors < 2 ? 'none' : '';
    if (impostors < 2) {
      revealToggle.checked = false;
      revealOnEliminate = false;
    }
  }
  syncRevealRow();

  const playersCard = el(
    'div',
    { class: 'fld' },
    el('label', { class: 'rlabel' }, icons.users('ic'), 'En la sala', playerCountEl),
    playerList,
  );

  // Live public toggle: animated switch, flips rooms.is_public so joiners
  // see this room in their public list within one poll (~5s).
  const pubToggle = el('input', { type: 'checkbox', id: 'cfg-public' });
  const pubLabel = el(
    'label',
    { class: 'public', for: 'cfg-public' },
    pubToggle,
    el('span', { class: 'swx', 'aria-hidden': 'true' }),
    icons.megaphone('ic'),
    'Sala pública',
  );
  pubToggle.addEventListener('change', async () => {
    const want = pubToggle.checked;
    pubToggle.disabled = true;
    const { error } = await supabase
      .from('rooms')
      .update({ is_public: want })
      .eq('id', state.roomCode);
    pubToggle.disabled = false;
    if (error) pubToggle.checked = !want;
    if (state.room) state.room.is_public = want;
  });

  function renderPlayers() {
    playerCountEl.textContent = String(state.roomPlayers?.length ?? 0);
    playerList.replaceChildren(
      ...(state.roomPlayers ?? []).map((p) => {
        const li = el(
          'li',
          {},
          p.id === state.room?.host_id ? icons.crown('ic-inline crown-gold') : icons.users('ic-inline dim'),
          avatarBadge(p, { el, icons }),
          p.name,
        );
        if (p.id === state.playerId) li.append(el('span', { class: 'you' }, 'tú'));
        return li;
      }),
    );
    validate();
    refreshStartState();
  }

  // Native alert() dialogs broke the whole look, so every blocker is stated in
  // the screen itself and the button explains why it cannot be pressed.
  const start = async () => {
    const n = state.roomPlayers?.length ?? 0;
    if (n < 3 || impostors * 2 >= n) {
      refreshStartState();
      return;
    }

    startBtn.disabled = true;
    const label = startBtn.textContent;
    startBtn.textContent = 'Repartiendo…';
    startHint.replaceChildren();

    // The update replaces the whole config; carry over the server's word history.
    let recentWords = null;
    try {
      const { data: cur } = await supabase.from('rooms').select('config').eq('id', state.roomCode).single();
      if (Array.isArray(cur?.config?.recent_words)) recentWords = cur.config.recent_words;
    } catch {
      // A failed read must not block saving.
    }

    const { error: cfgErr } = await supabase
      .from('rooms')
      .update({
        config: {
          ...(recentWords ? { recent_words: recentWords } : {}),
          category,
          impostors,
          reveal_on_eliminate: impostors > 1 && revealOnEliminate,
          vote_seconds: voteSeconds,
          ...(category === CUSTOM ? { custom_category: customInput.value.trim().slice(0, 40), custom_level: customLevel } : {}),
        },
      })
      .eq('id', state.roomCode);
    if (cfgErr) {
      startBtn.disabled = false;
      startBtn.textContent = label;
      startHint.replaceChildren(icons.alert('ic-inline'), ' No se pudo guardar la configuración');
      return;
    }

    const { data, error: fnErr } = await supabase.functions.invoke('start-round', {
      body: { room_code: state.roomCode },
    });
    if (fnErr || !data?.ok) {
      startBtn.disabled = false;
      startBtn.textContent = label;
      startHint.replaceChildren(
        icons.alert('ic-inline'),
        ` El reparto falló: ${fnErr?.message ?? data?.error ?? 'desconocido'}`,
      );
      return;
    }
    // Stop listening to the players feed before the countdown screen takes
    // over — config no longer owns the room's live channels.
    channel.unsubscribe();
    state.channel = null;
    go('countdown', { startedAt: data.round.started_at });
  };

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
      supabase.from('rooms').select('host_id, is_public, config').eq('id', state.roomCode).single(),
    ]);
    state.room = room ? { ...state.room, ...room } : state.room;
    state.roomPlayers = players ?? [];
    renderPlayers();
    pubToggle.checked = !!room?.is_public;
    // Start from the last setup of this room (category, AI topic, difficulty, impostors, reveal).
    const saved = room?.config;
    if (saved && typeof saved === 'object') {
      if (saved.category === CUSTOM) {
        mode = 'ai';
        customInput.value = typeof saved.custom_category === 'string' ? saved.custom_category : '';
        if (LEVEL_OPTIONS.some((o) => o.id === saved.custom_level)) customLevel = saved.custom_level;
      } else if (CATEGORIES.some((c) => c.id === saved.category)) {
        listCategory = saved.category;
      }
      if (Number.isInteger(saved.impostors) && saved.impostors >= 1) impostors = saved.impostors;
      revealOnEliminate = saved.reveal_on_eliminate === true;
      revealToggle.checked = revealOnEliminate;
      if (Number.isInteger(saved.vote_seconds)) {
        voteSeconds = Math.min(120, Math.max(10, saved.vote_seconds));
        voteSecondsInput.value = String(voteSeconds);
      }
      impValue.textContent = String(impostors);
      paintLevels();
      paintCategory();
      syncRevealRow();
      refreshStartState();
    }
  })();

  const leave = () => {
    if (state.isHost && state.room?.state === 'lobby') go('lobby');
    else leaveRoom().finally(() => go('home'));
  };

  return el(
    'main',
    { class: 'screen config has-dock' },
    topbar(leave, 'Volver'),
    el('div', { class: 'stage' },
      el('h2', {}, 'Configuración'),
      catRow,
      impRow,
      revealRow,
      voteRow,
      playersCard,
      pubLabel,
    ),
    el('div', { class: 'dock' }, startHint, startBtn),
  );
});
