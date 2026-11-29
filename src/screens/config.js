import { registerScreen, go, el, topbar } from '../ui.js';
import { supabase } from '../supabase.js';
import { state, leaveRoom } from '../state.js';
import { icons, CATEGORY_ICONS } from '../icons.js';
import { CATEGORIES } from '../wordpacks.js';

registerScreen('config', () => {
  let category = CATEGORIES[0].id;
  let impostors = 1;

  const impValue = el('span', { class: 'lever-gauge' }, '1');
  const impWarn = el('p', { class: 'hint warn', role: 'status' }, '');
  const playerCountEl = el('span', { class: 'count-num' }, '0');

  function impValid() {
    const n = state.roomPlayers?.length ?? 0;
    return !(n > 2 && impostors * 2 >= n);
  }
  function validate() {
    const n = state.roomPlayers?.length ?? 0;
    if (n > 2 && impostors * 2 >= n) {
      impWarn.replaceChildren(icons.alert('ic-inline'), ` Con ${n} jugadores caben hasta ${n - 1}`);
      impValue.classList.add('danger');
    } else {
      impWarn.replaceChildren('');
      impValue.classList.remove('danger');
    }
  }
  function step(d) {
    impostors = Math.max(1, impostors + d);
    impValue.textContent = String(impostors);
    validate();
  }

  // Category as chip buttons: the native <select> dropdown popup is OS-drawn
  // (square, sharp, off-theme) and can't be styled — so the category becomes
  // tappable pills in the rail itself.
  const catIconSlot = el('span', { class: 'lbl-ic' }, icons[CATEGORY_ICONS[CATEGORIES[0].id]]?.('ic') ?? icons.tags('ic'));
  const catChips = el('div', { class: 'cat-chips', role: 'group', 'aria-label': 'Categoría de la palabra' });
  const paintChips = () => {
    for (const btn of catChips.children) {
      const active = btn.dataset.cat === category;
      btn.setAttribute('aria-pressed', String(active));
    }
  };
  const catChipsEl = catChips;
  for (const c of CATEGORIES) {
    catChips.append(
      el(
        'button',
        {
          class: 'cat-chip',
          'data-cat': c.id,
          type: 'button',
          onclick: () => {
            category = c.id;
            catIconSlot.replaceChildren(icons[CATEGORY_ICONS[c.id]]?.('ic') ?? icons.tags('ic'));
            paintChips();
          },
        },
        icons[CATEGORY_ICONS[c.id]]?.('ic-inline') ?? icons.tags('ic-inline'),
        c.name,
      ),
    );
  }
  paintChips();
  const catRow = el(
    'div',
    { class: 'fld' },
    el('p', { class: 'rlabel' }, catIconSlot, 'Categoría de la palabra'),
    catChipsEl,
  );

  // Impostors: the "menos drama ↔ más drama" lever. The + button blushes to
  // warning pink as the danger edge (impostors*2 >= players) gets near.
  const impRow = el(
    'div',
    { class: 'fld' },
    el('label', { class: 'rlabel' }, icons.secret('ic'), 'Impostores',
      el('span', { class: 'count-num rail-count' }, impostors, '')),
    el('div', { class: 'lever' },
      el('button', { class: 'lever-btn', 'aria-label': 'Menos impostores', onclick: () => step(-1) }, icons.minus()),
      impValue,
      el('button', { class: 'lever-btn danger-hint', 'aria-label': 'Más impostores', onclick: () => step(1) }, icons.plus()),
    ),
    el('p', { class: 'lever-scale' }, el('span', {}, 'menos drama'), el('span', {}, 'más drama')),
    impWarn,
  );

  const playerList = el('ul', { class: 'players compact rail-crew' });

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
    'Sala pública — se une sin código',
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
        const li = el('li', {}, p.id === state.room?.host_id ? icons.crown('ic-inline crown-gold') : icons.users('ic-inline dim'), p.name);
        if (p.id === state.playerId) li.append(el('span', { class: 'you' }, 'tú'));
        return li;
      }),
    );
    validate();
  }

  const start = async () => {
    const n = state.roomPlayers?.length ?? 0;
    if (n < 3) return alert('Mínimo 3 jugadores');
    if (impostors * 2 >= n) return alert('Demasiados impostores para tantos jugadores');

    const { error: cfgErr } = await supabase
      .from('rooms')
      .update({ config: { category, impostors } })
      .eq('id', state.roomCode);
    if (cfgErr) return alert('No se pudo guardar la configuración');

    const { data, error: fnErr } = await supabase.functions.invoke('start-round', {
      body: { room_code: state.roomCode },
    });
    if (fnErr || !data?.ok) {
      alert(`El reparto falló: ${fnErr?.message ?? data?.error ?? 'desconocido'}`);
      return;
    }
    // Stop listening to the players feed before the countdown screen takes
    // over — config no longer owns the room's live channels.
    channel.unsubscribe();
    state.channel = null;
    go('countdown', { startedAt: data.round.started_at });
  };

  // Live players while hosting.
  const channel = supabase
    .channel(`config:${state.roomCode}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'players', filter: `room_code=eq.${state.roomCode}` },
      async () => {
        const { data } = await supabase
          .from('players')
          .select('id, name')
          .eq('room_code', state.roomCode)
          .order('joined_at');
        state.roomPlayers = data ?? [];
        renderPlayers();
      },
    )
    .subscribe();
  state.channel = channel;

  (async () => {
    const [{ data: players }, { data: room }] = await Promise.all([
      supabase.from('players').select('id, name').eq('room_code', state.roomCode).order('joined_at'),
      supabase.from('rooms').select('host_id, is_public').eq('id', state.roomCode).single(),
    ]);
    state.room = room ? { ...state.room, ...room } : state.room;
    state.roomPlayers = players ?? [];
    renderPlayers();
    pubToggle.checked = !!room?.is_public;
  })();

  const leave = () => {
    if (state.isHost && state.room?.state === 'lobby') go('lobby');
    else leaveRoom().finally(() => go('home'));
  };

  return el(
    'main',
    { class: 'screen config' },
    topbar(leave, 'Volver'),
    el('h2', {}, 'Configuración'),
    catRow,
    impRow,
    playersCard,
    pubLabel,
    el('button', { class: 'btn primary', onclick: start }, icons.crown('ic-inline'), ' Iniciar partida'),
  );
});
