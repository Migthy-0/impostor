import { registerScreen, go, el } from '../ui.js';
import { supabase, ensurePlayerIdentity } from '../supabase.js';
import { state, saveSession } from '../state.js';
import { icons } from '../icons.js';

registerScreen('join', () => {
  const input = el('input', {
    class: 'field code',
    type: 'text',
    maxlength: 4,
    placeholder: 'CÓDIGO',
    autocapitalize: 'characters',
    style: 'text-transform: uppercase',
    'aria-label': 'Código de sala',
  });
  const hint = el('p', { class: 'hint', role: 'status' }, '');

  const join = async (code) => {
    code = (code ?? input.value).trim().toUpperCase();
    if (code.length !== 4) {
      input.focus();
      return;
    }

    // One anonymous identity per device, reused across visits.
    let playerId;
    try {
      playerId = await ensurePlayerIdentity();
    } catch {
      hint.replaceChildren(icons.alert('ic-inline'), ' Error de sesión');
      return;
    }
    const { data: room } = await supabase
      .from('rooms')
      .select('id, state')
      .eq('id', code)
      .maybeSingle();
    if (!room) {
      input.value = '';
      input.placeholder = 'NO EXISTE';
      input.focus();
      return;
    }

    const { error: joinErr } = await supabase.rpc('join_room', {
      p_code: code,
      p_name: state.playerName,
    });
    if (joinErr) {
      hint.replaceChildren(icons.alert('ic-inline'), ` ${joinErr.message}`);
      return;
    }

    state.playerId = playerId;
    state.roomCode = code;
    state.isHost = false;
    saveSession();
    go('lobby');
  };

  input.addEventListener('keydown', (e) => e.key === 'Enter' && join());

  // Public rooms: live list, one tap joins.
  const list = el('div', { class: 'players public-list' });
  async function refreshPublic() {
    const { data: rooms } = await supabase
      .from('rooms')
      .select('id, created_at')
      .eq('is_public', true)
      .eq('state', 'lobby')
      .order('created_at', { ascending: false })
      .limit(20);
    if (!rooms?.length) {
      list.replaceChildren(el('p', { class: 'hint' }, 'No hay salas públicas ahora — crea la tuya'));
      return;
    }
    list.replaceChildren(
      ...rooms.map((r) =>
        el(
          'button',
          { class: 'btn public-room', onclick: () => join(r.id) },
          icons.globe('ic-inline'),
          el('span', { class: 'mono' }, r.id),
        ),
      ),
    );
  }
  refreshPublic();
  // Keep the list fresh without a socket: cheap poll.
  const pollTimer = setInterval(refreshPublic, 5000);

  return el(
    'main',
    { class: 'screen join' },
    el(
      'button',
      { class: 'btn ghost back', onclick: () => { clearInterval(pollTimer); go('home'); } },
      icons.leave(),
      el('span', {}, 'Volver'),
    ),
    el('h2', {}, 'Unirme'),
    el('p', { class: 'hint' }, 'Escribe el código de tu amigo'),
    input,
    hint,
    el('button', { class: 'btn primary', onclick: () => join() }, 'Entrar'),
    el('div', { class: 'divider' }, el('span', { class: 'divider-text' }, 'o entra a una sala pública')),
    list,
  );
});
