import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state, saveSession } from '../state.js';

registerScreen('name', ({ mode }) => {
  const input = el('input', {
    class: 'field',
    type: 'text',
    maxlength: 16,
    placeholder: 'Tu nombre',
    autocomplete: 'off',
    value: state.playerName ?? '',
  });
  const publicToggle = mode === 'host'
    ? el('input', { type: 'checkbox', id: 'is-public' })
    : null;
  const publicLabel = mode === 'host'
    ? el('label', { class: 'check', for: 'is-public' }, publicToggle, ' Sala pública (se une sin código)')
    : null;

  const next = async () => {
    const name = input.value.trim();
    if (!name) {
      input.focus();
      return;
    }
    state.playerName = name;

    const { data: { user }, error } = await supabase.auth.signInAnonymously();
    if (error || !user) {
      input.placeholder = 'Error de sesión';
      return;
    }
    state.playerId = user.id;

    if (mode === 'join') {
      go('join');
      return;
    }

    // Host: create the room with a random 4-letter code (retry on collision).
    const pick = () => String.fromCharCode(65 + Math.floor(Math.random() * 26)).repeat(4);
    for (let attempt = 0; attempt < 3; attempt++) {
      state.roomCode ??= pick();
      const { error: roomErr } = await supabase.from('rooms').insert({
        id: state.roomCode,
        host_id: user.id,
        state: 'lobby',
        config: {},
        password: null,
        is_public: publicToggle?.checked ?? false,
      });
      if (roomErr?.code === '23505') {
        state.roomCode = null; // collision: try a new code
        continue;
      }
      if (roomErr) throw roomErr;
      const { error: playerErr } = await supabase
        .from('players')
        .insert({ room_code: state.roomCode, id: user.id, name });
      if (playerErr) throw playerErr;
      state.isHost = true;
      saveSession();
      go('lobby');
      return;
    }
  };

  input.addEventListener('keydown', (e) => e.key === 'Enter' && next());

  return el(
    'main',
    { class: 'screen name' },
    el('h2', {}, mode === 'host' ? 'Crear sala' : 'Unirme'),
    el('p', { class: 'hint' }, '¿Cómo te llamamos?'),
    input,
    publicLabel ?? '',
    el('button', { class: 'btn primary', onclick: next }, 'Continuar'),
  );
});
