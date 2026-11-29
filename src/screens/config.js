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
    const playerCount = state.room?.players?.length ?? 0;
    if (playerCount < 3) return alert('Mínimo 3 jugadores');
    if (impostors >= Math.floor(playerCount / 2)) return alert('Demasiados impostores');
    await supabase
      .from('rooms')
      .update({ state: 'starting', config: { category, impostors } })
      .eq('id', state.roomCode);
    go('countdown');
  };

  return el(
    'main',
    { class: 'screen config' },
    el('h2', {}, 'Configuración'),
    el('label', {}, 'Categoría'), catSelect,
    el('label', {}, 'Impostores'), impSelect,
    el('button', { class: 'btn primary', onclick: start }, 'Iniciar'),
  );
});
