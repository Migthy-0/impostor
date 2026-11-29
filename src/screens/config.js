import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state } from '../state.js';
import { CATEGORIES } from '../wordpacks.js';

registerScreen('config', () => {
  let category = CATEGORIES[0].id;
  let impostors = 1;

  const catSelect = el(
    'select',
    { class: 'field' },
    ...CATEGORIES.map((c) => el('option', { value: c.id }, `${c.name} (${c.words.length})`)),
  );
  catSelect.addEventListener('change', () => (category = catSelect.value));

  const impSelect = el(
    'select',
    { class: 'field' },
    ...[1, 2, 3].map((n) => el('option', { value: n }, `${n} impostor${n > 1 ? 'es' : ''}`)),
  );
  impSelect.addEventListener('change', () => (impostors = Number(impSelect.value)));

  const start = async () => {
    const playerCount = state.roomPlayers?.length ?? 0;
    if (playerCount < 3) return alert('Mínimo 3 jugadores');
    if (impostors * 2 >= playerCount) return alert('Demasiados impostores para tantos jugadores');

    // Persist config, then let the server deal. Everyone navigates on the
    // 'playing' state change; the host uses the response's started_at.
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

  return el(
    'main',
    { class: 'screen config' },
    el('h2', {}, 'Configuración'),
    el('label', {}, 'Categoría'), catSelect,
    el('label', {}, 'Impostores'), impSelect,
    el('p', { class: 'hint' }, `${state.roomPlayers?.length ?? 0} jugadores en la sala`),
    el('button', { class: 'btn primary', onclick: start }, 'Iniciar'),
  );
});
