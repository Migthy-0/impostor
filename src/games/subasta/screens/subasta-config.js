import { registerScreen, go, el, topbar } from '../../../shared/ui.js';
import { supabase, freshChannel } from '../../../shared/supabase.js';
import { icons } from '../../../shared/icons.js';
import { state, isRoomDeleted } from '../../../shared/state.js';
import { generatingOverlay } from '../../../shared/components/generating-overlay.js';
import { pageTimeout } from '../../../shared/lifecycle.js';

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
  const status = el('p', { class: 'status-line', role: 'alert' }, '');
  status.hidden = true;
  const submit = el(
    'button',
    { class: 'btn primary', onclick: generate },
    icons.sparkles('ic-inline'),
    el('span', {}, 'Generar catálogo'),
  );
  let busy = false;

  const fail = (msg) => {
    status.replaceChildren(icons.alert('ic-inline'), ` ${msg}`);
    status.hidden = false;
    submit.disabled = false;
    submit.replaceChildren(icons.sparkles('ic-inline'), el('span', {}, 'Generar catálogo'));
    busy = false;
  };

  async function generate() {
    if (busy) return;
    const theme = input.value.trim();
    if (theme.length < 3) return fail('Escribe un tema de al menos 3 letras.');

    busy = true;
    submit.disabled = true;
    // Blocking overlay: the AI takes up to a minute; the page must say so
    // instead of looking frozen (a reload here orphans the room).
    const overlay = generatingOverlay();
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
      if (readErr || !room) throw new Error('No se pudo leer la sala, intenta de nuevo');

      // Save the theme so the edge function reads it from the room config.
      // This screen only exists for subasta: force the marker so a stale or
      // partial row can never turn the room into an impostor room.
      const { error: cfgErr } = await supabase
        .from('rooms')
        .update({
          config: { ...(room.config ?? {}), auction_theme: theme, game: 'subasta' },
        })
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
      // Success: the screen change takes over; drop the overlay only if we
      // are still on this screen when the watcher fires.
      pageTimeout(() => overlay.remove(), 4000);
    } catch (error) {
      overlay.remove();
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

  // The config screen replaces the lobby, whose channel died on navigation.
  // Without its own watcher the host never learns the room went 'playing'
  // (the screen just sat there after the AI answered — Ale's frozen bug).
  const watcher = freshChannel(`subasta-config:${state.roomCode}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${state.roomCode}` },
      (payload) => {
        // Host destroyed the room (or it vanished) while we were configuring:
        // there is no lobby to return to — go home.
        if (isRoomDeleted(payload)) {
          watcher.unsubscribe();
          if (state.channel) {
            state.channel.unsubscribe();
            state.channel = null;
          }
          document.querySelector('.gen-overlay')?.remove();
          state.notice = 'El host salió de la sala.';
          go('home');
          return;
        }
        const row = payload.new;
        if (!row) return;
        if (row.state === 'playing') {
          watcher.unsubscribe();
          document.querySelector('.gen-overlay')?.remove();
          go('subasta-game');
        }
      },
    )
    .subscribe();

  return el(
    'main',
    { class: 'screen subasta-config has-dock' },
    topbar(() => go('lobby'), 'Volver'),
    el('div', { class: 'stage' },
      el('h2', {}, 'Configurar subasta'),
      input,
      el(
        'p',
        { class: 'footnote' },
        icons.users('ic-inline'),
        ` Todos tienen $20 y 4 espacios (${state.roomPlayers.length} jugadores)`,
      ),
    ),
    el('div', { class: 'dock' }, submit, status),
  );
});
