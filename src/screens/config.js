import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state } from '../state.js';
import { icons, CATEGORY_ICONS } from '../icons.js';
import { CATEGORIES } from '../wordpacks.js';

registerScreen('config', () => {
  let category = CATEGORIES[0].id;
  let impostors = 1;

  const catSelect = el(
    'select',
    { class: 'field', 'aria-label': 'Categoría' },
    ...CATEGORIES.map((c) => {
      const opt = el('option', { value: c.id }, `${c.name} (${c.words.length})`);
      return opt;
    }),
  );
  catSelect.addEventListener('change', () => (category = catSelect.value));

  const impMinus = el('button', { class: 'btn stepper-btn', 'aria-label': 'Menos impostores', onclick: () => step(-1) }, icons.minus());
  const impPlus = el('button', { class: 'btn stepper-btn', 'aria-label': 'Más impostores', onclick: () => step(1) }, icons.plus());
  const impValue = el('span', { class: 'stepper-value' }, '1');
  const impWarn = el('p', { class: 'hint warn', role: 'status' }, '');
  const playerCount = () => state.roomPlayers?.length ?? 0;

  function step(d) {
    impostors = Math.max(1, impostors + d);
    impValue.textContent = String(impostors);
    validate();
  }
  function validate() {
    const n = playerCount();
    const max = Math.max(1, n - 1);
    if (impostors * 2 >= n && n > 2) {
      impWarn.replaceChildren(icons.alert('ic-inline'), ` Con ${n} jugadores, el server acepta hasta ${max - 1}`);
    } else {
      impWarn.replaceChildren('');
    }
  }

  const passInput = el('input', {
    class: 'field',
    type: 'text',
    maxlength: 24,
    placeholder: 'Contraseña (opcional)',
    autocomplete: 'off',
  });

  const countChip = el(
    'p',
    { class: 'player-count-badge' },
    icons.users('ic-inline'),
    ' Cargando sala…',
  );

  const start = async () => {
    const n = playerCount();
    if (n < 3) return alert('Mínimo 3 jugadores');
    if (impostors * 2 >= n) return alert('Demasiados impostores para tantos jugadores');

    const password = passInput.value.trim() || null;
    const { error: cfgErr } = await supabase
      .from('rooms')
      .update({ config: { category, impostors }, password })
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

  (async () => {
    const { data: players } = await supabase
      .from('players')
      .select('id, name')
      .eq('room_code', state.roomCode);
    state.roomPlayers = players ?? [];
    countChip.replaceChildren(
      icons.users('ic-inline'),
      ` ${state.roomPlayers.length} jugadores en la sala`,
    );
    validate();
  })();

  return el(
    'main',
    { class: 'screen config' },
    el('h2', {}, 'Configuración'),
    countChip,
    el('label', { class: 'lbl' }, icons.globe('ic-inline'), ' Categoría'),
    catSelect,
    el('label', { class: 'lbl' }, icons.secret('ic-inline'), ' Impostores'),
    el('div', { class: 'stepper' }, impMinus, impValue, impPlus),
    impWarn,
    el('label', { class: 'lbl' }, icons.lock('ic-inline'), ' Contraseña'),
    passInput,
    el('button', { class: 'btn primary', onclick: start }, icons.crown('ic-inline'), ' Iniciar partida'),
  );
});
