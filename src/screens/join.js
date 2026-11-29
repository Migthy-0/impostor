import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state, saveSession } from '../state.js';

registerScreen('join', () => {
  const input = el('input', {
    class: 'field code',
    type: 'text',
    maxlength: 4,
    placeholder: 'CÓDIGO',
    autocapitalize: 'characters',
    style: 'text-transform: uppercase',
  });

  const join = async () => {
    const code = input.value.trim().toUpperCase();
    if (code.length !== 4) return;
    const { data: room, error } = await supabase
      .from('rooms')
      .select('id, state')
      .eq('id', code)
      .maybeSingle();
    if (error || !room) {
      input.value = '';
      input.placeholder = 'NO EXISTE';
      return;
    }
    const { data: { user }, error: authErr } = await supabase.auth.signInAnonymously();
    if (authErr || !user) {
      input.placeholder = 'ERROR DE SESIÓN';
      return;
    }
    state.playerId = user.id;
    state.roomCode = code;
    state.isHost = false;
    const { error: joinErr } = await supabase
      .from('players')
      .insert({ room_code: code, id: user.id, name: state.playerName });
    if (joinErr) {
      input.value = '';
      input.placeholder = 'SALA LLENA?';
      return;
    }
    saveSession();
    go('lobby');
  };

  input.addEventListener('keydown', (e) => e.key === 'Enter' && join());

  return el(
    'main',
    { class: 'screen join' },
    el('h2', {}, 'Unirme'),
    input,
    el('button', { class: 'btn primary', onclick: join }, 'Entrar'),
  );
});
