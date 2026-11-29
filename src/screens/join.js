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

  const passInput = el('input', {
    class: 'field',
    type: 'text',
    maxlength: 24,
    placeholder: 'Contraseña (si pide)',
    autocomplete: 'off',
  });

  const hint = el('p', { class: 'hint' }, '');

  const join = async () => {
    const code = input.value.trim().toUpperCase();
    if (code.length !== 4) return;

    const { data: { user }, error: authErr } = await supabase.auth.signInAnonymously();
    if (authErr || !user) {
      hint.textContent = 'Error de sesión';
      return;
    }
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

    // Server-validated join (password + lobby-only) with idempotent upsert:
    // a reload re-joins the SAME player instead of duplicating one.
    const { error: joinErr } = await supabase.rpc('join_room', {
      p_code: code,
      p_name: state.playerName,
      p_password: passInput.value.trim() || null,
    });
    if (joinErr) {
      hint.textContent = joinErr.message;
      return;
    }

    state.playerId = user.id;
    state.roomCode = code;
    state.isHost = false;
    saveSession();
    go('lobby');
  };

  input.addEventListener('keydown', (e) => e.key === 'Enter' && join());
  passInput.addEventListener('keydown', (e) => e.key === 'Enter' && join());

  // Public rooms: browse and one-tap join without any code.
  const list = el('div', { class: 'players' });
  (async () => {
    const { data: rooms } = await supabase
      .from('rooms')
      .select('id')
      .eq('is_public', true)
      .eq('state', 'lobby')
      .order('created_at', { ascending: false })
      .limit(20);
    for (const r of rooms ?? []) {
      list.append(
        el('button', {
          class: 'btn public-room',
          onclick: () => {
            input.value = r.id;
            join();
          },
        }, r.id),
      );
    }
    if (!rooms?.length) list.append(el('p', { class: 'hint' }, 'No hay salas públicas ahora')); 
  })();

  return el(
    'main',
    { class: 'screen join' },
    el('h2', {}, 'Unirme'),
    input,
    passInput,
    hint,
    el('button', { class: 'btn primary', onclick: join }, 'Entrar'),
    el('p', { class: 'hint' }, 'Salas públicas:'),
    list,
  );
});
