import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state } from '../state.js';
import { icons, CATEGORY_ICONS } from '../icons.js';
import { CATEGORIES } from '../wordpacks.js';

registerScreen('config', () => {
  let category = CATEGORIES[0].id;
  let impostors = 1;

  const impValue = el('span', { class: 'stepper-value' }, '1');
  const impWarn = el('p', { class: 'hint warn', role: 'status' }, '');
  const playerCountEl = el('span', { class: 'count-num' }, '0');

  function impValid() {
    const n = state.roomPlayers?.length ?? 0;
    return!(n > 2 && impostors * 2 >= n);
  }
  function validate() {
    const n = state.roomPlayers?.length ?? 0;
    if (n > 2 && impostors * 2 >= n) {
      impWarn.replaceChildren(icons.alert('ic-inline'), ` Con ${n} jugadores caben hasta ${n - 1}`);
    } else {
      impWarn.replaceChildren('');
    }
  }
  function step(d) {
    impostors = Math.max(1, impostors + d);
    impValue.textContent = String(impostors);
    validate();
  }

  const catIconSlot = el('span', { class: 'cfg-icon' }, icons[CATEGORY_ICONS[CATEGORIES[0].id]]?.('ic') ?? icons.tags('ic'));
  const catRow = el(
    'div',
    { class: 'cfg-row' },
    catIconSlot,
    el('div', { class: 'cfg-main' },
      el('label', { class: 'cfg-label', for: 'cfg-category' }, 'Categoría de la palabra'),
      el('select', {
        class: 'field as-row',
        id: 'cfg-category',
        'aria-label': 'Categoría de la palabra',
        onchange: (e) => {
          category = e.target.value;
          catIconSlot.replaceChildren(icons[CATEGORY_ICONS[category]]?.('ic') ?? icons.tags('ic'));
        },
      }, ...CATEGORIES.map((c) => el('option', { value: c.id }, `Categoría: ${c.name} (${c.words.length} palabras)`))),
    ),
  );

  const impRow = el(
    'div',
    { class: 'cfg-row' },
    el('span', { class: 'cfg-icon' }, icons.secret('ic')),
    el('div', { class: 'cfg-main stepper-row' },
      el('button', { class: 'btn stepper-btn', 'aria-label': 'Menos impostores', onclick: () => step(-1) }, icons.minus()),
      impValue,
      el('button', { class: 'btn stepper-btn', 'aria-label': 'Más impostores', onclick: () => step(1) }, icons.plus()),
    ),
    impWarn,
  );

  const playersCard = el(
    'div',
    { class: 'players-card' },
    el('div', { class: 'cfg-row' },
      el('span', { class: 'cfg-icon' }, icons.users('ic')),
      el('div', { class: 'cfg-main players-head' },
        el('span', {}, 'En la sala'),
        playerCountEl,
      ),
    ),
    el('ul', { class: 'players compact' }),
  );

  // Live public toggle: flips rooms.is_public so joiners see this room in
  // their public list within one poll (~5s or realtime).
  const pubToggle = el('input', { type: 'checkbox', id: 'cfg-public' });
  const pubLabel = el(
    'label',
    { class: 'check cfg-check', for: 'cfg-public' },
    pubToggle,
    el('span', { class: 'check-box' }, icons.check('ic-inline check-mark')),
    'Sala pública (podés unirte sin código)',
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

  const playerList = playersCard.querySelector('ul.players');

  function renderPlayers() {
    playerCountEl.textContent = String(state.roomPlayers?.length ?? 0);
    playerList.replaceChildren(
      ...(state.roomPlayers ?? []).map((p) =>
        el('li', {}, p.id === state.room?.host_id ? icons.crown('ic-inline crown-gold') : icons.users('ic-inline dim'), p.name),
      ),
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

  return el(
    'main',
    { class: 'screen config' },
    el(
      'button',
      { class: 'btn ghost back', onclick: () => go('lobby') },
      icons.leave(),
      el('span', {}, 'Volver'),
    ),
    el('h2', {}, 'Configuración'),
    playersCard,
    el('div', { class: 'cfg-row' },
      el('span', { class: 'cfg-icon' }, icons.megaphone('ic')),
      pubLabel,
    ),
    catRow,
    impRow,
    el('button', { class: 'btn primary', onclick: start }, icons.crown('ic-inline'), ' Iniciar partida'),
  );
});
