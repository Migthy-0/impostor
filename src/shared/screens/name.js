import { registerScreen, go, el, topbar } from '../ui.js';
import { supabase, ensurePlayerIdentity } from '../supabase.js';
import { state, saveSession } from '../state.js';
import { icons } from '../icons.js';
import { loadName, saveName, loadAvatar, saveAvatar } from '../saved-name.js';
import { normalizeAvatar } from '../avatars.js';
import { avatarPicker } from '../components/avatar-picker.js';
import { isOutdated, OUTDATED_MSG } from '../version.js';

registerScreen('name', ({ mode, roomCode } = {}) => {
  const input = el('input', {
    class: 'field',
    type: 'text',
    maxlength: 16,
    placeholder: 'Tu nombre',
    autocomplete: 'off',
    enterkeyhint: 'go',
    value: state.playerName || loadName(),
  });

  // The icon is optional: picking none keeps the classic colored dot in the
  // rooms. The choice is remembered on this phone, like the name.
  const remembered = normalizeAvatar(state.playerAvatar ?? loadAvatar());
  const gallery = avatarPicker({
    value: remembered,
    onChange: (id) => {
      state.playerAvatar = id;
      saveAvatar(id);
    },
  });
  state.playerAvatar = remembered;

  // Errors used to be written into the input's placeholder, which is invisible
  // once the field has text — so a failure looked like the button doing nothing.
  const status = el('p', { class: 'hint status-line', role: 'status' }, '');
  const submit = el('button', { class: 'btn primary', onclick: () => next() }, 'Continuar');
  let busy = false;

  const fail = (message) => {
    status.replaceChildren(icons.alert('ic-inline'), ` ${message}`);
  };

  const next = async () => {
    if (busy) return;
    const name = input.value.trim();
    if (!name) {
      fail('Escribe tu nombre para continuar');
      input.focus();
      return;
    }

    // An old build must not create or join rooms: its protocol may differ.
    if (await isOutdated()) return fail(OUTDATED_MSG);

    busy = true;
    submit.disabled = true;
    const label = submit.textContent;
    submit.textContent = 'Entrando…';
    status.replaceChildren();

    try {
      // Reuse this device's existing anonymous identity: signing in again would
      // mint a brand-new user on every visit and burn the per-IP signup limit.
      state.playerId = await ensurePlayerIdentity();
      state.playerName = name;
      saveName(name);

      if (mode === 'join') {
        go('join', roomCode ? { roomCode } : {});
        return;
      }

      const pick = () => {
        // 4 DIFFERENT random letters (repeated-letter codes like UUUU confused everyone).
        let code = '';
        while (code.length < 4) {
          const c = String.fromCharCode(65 + Math.floor(Math.random() * 26));
          if (!code.includes(c)) code += c;
        }
        return code;
      };

      let created = false;
      for (let attempt = 0; attempt < 3 && !created; attempt++) {
        const code = pick();
        const { error: roomErr } = await supabase.from('rooms').insert({
          id: code,
          host_id: state.playerId,
          state: 'lobby',
          config: { game: state.game ?? 'impostor' },
          // Rooms are public by default; the host flips it in Config.
          is_public: true,
        });
        if (roomErr?.code === '23505') continue; // code taken: try another
        if (roomErr) throw roomErr;

        const { error: playerErr } = await supabase
          .from('players')
          .insert({
            room_code: code,
            id: state.playerId,
            name,
            avatar: normalizeAvatar(state.playerAvatar),
          });
        if (playerErr) throw playerErr;

        state.roomCode = code;
        created = true;
      }
      if (!created) throw new Error('No se pudo reservar un código de sala');

      state.isHost = true;
      saveSession();
      go('lobby');
    } catch (error) {
      // Any failure is shown to the player instead of dying in a promise.
      // 42501 = the database refused a page that predates the protocol header (migration 0014).
      if (error?.code === '42501') return fail(OUTDATED_MSG);
      fail(`No se pudo entrar: ${error?.message ?? error}`);
      submit.disabled = false;
      submit.textContent = label;
    } finally {
      busy = false;
    }
  };

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      next();
    }
  });

  return el(
    'main',
    { class: 'screen name has-dock' },
    topbar(() => go('home')),
    el('div', { class: 'stage' },
      el('h2', {}, mode === 'host' ? 'Crear sala' : 'Unirme'),
      el('p', { class: 'hint' }, '¿Cómo te llamamos?'),
      input,
      el('p', { class: 'hint avatar-hint' }, 'Elige tu ícono'),
      gallery,
    ),
    el('div', { class: 'dock' }, submit, status),
  );
});
