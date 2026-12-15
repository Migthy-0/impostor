import { registerScreen, go, el, musicButton } from '../ui.js';
import { supabase, ensurePlayerIdentity } from '../supabase.js';
import { state, saveSession } from '../state.js';
import { icons } from '../icons.js';
import { loadAvatar } from '../saved-name.js';
import { normalizeAvatar } from '../avatars.js';
import { isOutdated, OUTDATED_MSG } from '../version.js';

registerScreen('join', ({ roomCode } = {}) => {
  const hasPreselected = Boolean(roomCode);
  const input = el('input', {
    class: 'field code',
    type: 'text',
    maxlength: 4,
    placeholder: 'CÓDIGO',
    autocapitalize: 'characters',
    style: 'text-transform: uppercase',
    'aria-label': 'Código de sala',
  });
  const hint = el('p', { class: 'hint', role: 'status' }, hasPreselected ? 'Entrando…' : '');
  // Shown only when the name is already taken in the room: the player keeps the
  // code and types another name here, no going back.
  const renameBox = el('div', { class: 'rename-box' });
  let lastCode = '';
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
    code = (code ?? input.value).trim().toUpperCase();
    if (code.length !== 4) {
      if (!hasPreselected) input.focus();
      return;
    }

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
      if (hasPreselected) {
        hint.replaceChildren(icons.alert('ic-inline'), ' Esa sala ya no existe.');
      } else {
        input.value = '';
        input.placeholder = 'NO EXISTE';
        input.focus();
      }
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
      hint.replaceChildren(icons.alert('ic-inline'), ` ${joinErr.message}`);
      if (/ya está en la sala/.test(joinErr.message)) showRename();
      return;
    }

    state.playerId = playerId;
    state.roomCode = code;
    state.isHost = false;
    state.game = room?.config?.game ?? 'impostor';
    saveSession();
    go('lobby');
  };

  input.addEventListener('keydown', (e) => e.key === 'Enter' && join());

  // A ticket from the home cartelera arrives here with its room preselected:
  // the name/avatar step already ran, so join that room directly.
  if (hasPreselected) join(roomCode);

  return el(
    'main',
    { class: `screen join${hasPreselected ? '' : ' has-dock'}` },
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
      el('h2', {}, hasPreselected ? 'Entrar a la sala' : 'Unirme'),
      hasPreselected
        ? el('p', { class: 'hint' }, 'Sala ', el('span', { class: 'mono' }, roomCode.split('').join(' ')))
        : el('p', { class: 'hint' }, 'Escribe el código de tu amigo'),
      hasPreselected ? null : input,
      hint,
      renameBox,
    ),
    hasPreselected
      ? null
      : el('div', { class: 'dock' }, el('button', { class: 'btn primary', onclick: () => join() }, 'Entrar')),
  );
});
