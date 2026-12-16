import { registerScreen, go, el, musicButton } from '../ui.js';
import { supabase, ensurePlayerIdentity } from '../supabase.js';
import { state, saveSession } from '../state.js';
import { icons } from '../icons.js';
import { loadAvatar } from '../saved-name.js';
import { normalizeAvatar } from '../avatars.js';
import { isOutdated, OUTDATED_MSG } from '../version.js';

registerScreen('join', ({ roomCode } = {}) => {
  const roomId = String(roomCode ?? '').trim().toUpperCase();
  const hint = el('p', { class: 'hint', role: 'status' }, roomId ? 'Entrando…' : '');
  // Shown only when the name is already taken in the room: the player keeps the
  // room and types another name here, no going back.
  const renameBox = el('div', { class: 'rename-box' });
  let lastCode = roomId;
  const showRename = () => {
    const nameInput = el('input', {
      class: 'field',
      type: 'text',
      maxlength: '16',
      placeholder: 'Otro nombre',
      'aria-label': 'Otro nombre',
    });
    const retry = el('button', {
      class: 'btn primary',
      onclick: () => {
        const n = nameInput.value.trim();
        if (!n) return nameInput.focus();
        state.playerName = n;
        join(lastCode);
      },
    }, 'Entrar con otro nombre');
    renameBox.replaceChildren(nameInput, retry);
    nameInput.focus();
  };

  const join = async (code) => {
    code = String(code ?? lastCode ?? '').trim().toUpperCase();
    if (code.length !== 4) return;

    // An old build must not join rooms: its protocol may differ.
    if (await isOutdated()) {
      hint.replaceChildren(icons.alert('ic-inline'), ` ${OUTDATED_MSG}`);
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
      .select('id, state, config')
      .eq('id', code)
      .maybeSingle();
    if (!room) {
      hint.replaceChildren(icons.alert('ic-inline'), ' Esa sala ya no existe.');
      return;
    }

    lastCode = code;
    // The icon is optional; the server refuses anything outside the gallery.
    const { error: joinErr } = await supabase.rpc('join_room', {
      p_code: code,
      p_name: state.playerName,
      p_avatar: normalizeAvatar(state.playerAvatar ?? loadAvatar()),
    });
    if (joinErr) {
      const raw = String(joinErr.message ?? '');
      const taken = /ya está en la sala/i.test(raw);
      const message = taken
        ? 'Ese nombre ya está en la sala. Elige otro.'
        : joinErr.code === '42501' || /versión nueva|recarga/i.test(raw)
          ? OUTDATED_MSG
          : /ya empezó|empezó/i.test(raw)
            ? 'La partida ya empezó.'
            : /no existe/i.test(raw)
              ? 'Esa sala ya no existe.'
              : 'No se pudo entrar a la sala. Intenta de nuevo.';
      hint.replaceChildren(icons.alert('ic-inline'), ` ${message}`);
      if (taken) showRename();
      return;
    }

    state.playerId = playerId;
    state.roomCode = code;
    state.isHost = false;
    state.game = room?.config?.game ?? 'impostor';
    saveSession();
    go('lobby');
  };

  // A ticket from the home cartelera arrives here with its room preselected:
  // the name/avatar step already ran, so join that room directly. The manual
  // code entry is gone: without a room the player returns to the cartelera.
  if (roomId) join(roomId);

  return el(
    'main',
    { class: 'screen join' },
    el(
      'nav',
      { class: 'topbar' },
      el(
        'button',
        { class: 'btn ghost back', onclick: () => go('home') },
        icons.leave(),
        el('span', {}, 'Volver'),
      ),
      musicButton(),
    ),
    el(
      'div',
      { class: 'stage' },
      el('h2', {}, 'Entrar a la sala'),
      roomId ? null : el('p', { class: 'hint' }, 'Elige una sala en la cartelera.'),
      hint,
      renameBox,
    ),
  );
});
