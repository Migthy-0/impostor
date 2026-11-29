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

  const catRow = el(
    'div',
    { class: 'cfg-row' },
    el('span', { class: 'cfg-icon' }, icons.globe('ic')),
    el('div', { class: 'cfg-main' },
      el('select', {
        class: 'field as-row',
        'aria-label': 'Categoría',
        onchange: (e) => (category = e.target.value),
      }, ...CATEGORIES.map((c) => el('option', { value: c.id }, `${c.name} — ${c.words.length} palabras`))),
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
    const badges = [];
    if (room?.is_public) {
      badges.push(el('span', { class: 'room-pill' }, icons.globe('ic-inline'), ' Sala pública'));
    }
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
    catRow,
    impRow,
    el('button', { class: 'btn primary', onclick: start }, icons.crown('ic-inline'), ' Iniciar partida'),
  );
});
