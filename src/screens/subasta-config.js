import { registerScreen, go, el, topbar } from '../ui.js';
import { supabase } from '../supabase.js';
import { icons } from '../icons.js';
import { state } from '../state.js';

/**
 * Subasta config (host): theme for the AI, generate the catalog server-side,
 * then start the game. Host also plays — no host-only settings here.
 */
registerScreen('subasta-config', () => {
  const input = el('input', {
    class: 'field',
    type: 'text',
    maxlength: '60',
    placeholder: 'Personajes de Dragon Ball',
    'aria-label': 'Tema para la IA',
    autocomplete: 'off',
  });
  const status = el('p', { class: 'status-line', role: 'status' }, '');
  const submit = el(
    'button',
    { class: 'btn primary', onclick: generate },
    icons.sparkles('ic-inline'),
    el('span', {}, 'Generar catálogo'),
  );
  let busy = false;

  const fail = (msg) => {
    status.textContent = msg;
    submit.disabled = false;
    submit.replaceChildren(icons.sparkles('ic-inline'), el('span', {}, 'Generar catálogo'));
  };

  async function generate() {
    if (busy) return;
    busy = true;
    const theme = input.value.trim();
    if (theme.length < 3) return fail('Escribe un tema de al menos 3 letras.');

    submit.disabled = true;
    submit.replaceChildren(icons.sparkles('ic-inline pulse-soft'), el('span', {}, 'Generando…'));
    status.replaceChildren(
      'La IA está armando el catálogo… puede tardar hasta un minuto, no recargues.',
    );

    try {
      // Save the theme so the edge function reads it from the room config.
      const { error: cfgErr } = await supabase
        .from('rooms')
        .update({ config: { ...(state.room?.config ?? {}), auction_theme: theme } })
        .eq('id', state.roomCode);
      if (cfgErr) throw new Error('No se pudo guardar el tema');

      const { data, error: fnErr } = await supabase.functions.invoke('subasta-catalog', {
        body: { room_code: state.roomCode },
      });
      if (fnErr) throw new Error(fnErr.message);
      if (data?.error) throw new Error(data.error);
      if (!data?.ok) throw new Error('La IA no generó el catálogo');

      // Flip the room to playing: every client's lobby watcher routes them in.
      const { error: startErr } = await supabase
        .from('rooms')
        .update({ state: 'playing', started_at: new Date().toISOString() })
        .eq('id', state.roomCode);
      if (startErr) throw startErr;
    } catch (error) {
      fail(error?.message ?? 'Algo salió mal');
    } finally {
      busy = false;
    }
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      generate();
    }
  });

  return el(
    'main',
    { class: 'screen subasta-config' },
    topbar(() => go('lobby'), 'Volver'),
    el('h2', {}, 'Configurar subasta'),
    el('p', { class: 'hint' }, 'Tema de la subasta: la IA inventa los ítems (personajes, armas, comida…).'),
    input,
    status,
    submit,
    el(
      'p',
      { class: 'footnote' },
      icons.users('ic-inline'),
      ` Todos tienen $20 y 4 espacios (${state.roomPlayers.length} jugadores)`,
    ),
  );
});
