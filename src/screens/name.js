import { registerScreen, go, el, topbar } from '../ui.js';
import { supabase } from '../supabase.js';
import { state } from '../state.js';
import { icons } from '../icons.js';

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
    ? el(
        'label',
        { class: 'check', for: 'is-public' },
        publicToggle,
        el('span', { class: 'check-box' }, icons.check('ic-inline check-mark')),
        'Sala pública (se une sin código)',
      )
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

    const pick = () => {
      // 4 DIFFERENT random letters (repeated-letter codes like UUUU confused everyone).
      let code = '';
      while (code.length < 4) {
        const c = String.fromCharCode(65 + Math.floor(Math.random() * 26));
        if (!code.includes(c)) code += c;
      }
      return code;
    };
    for (let attempt = 0; attempt < 3; attempt++) {
      state.roomCode = pick(); // always a FRESH code: stale codes collided with the deleted room's PK
      const { error: roomErr } = await supabase.from('rooms').insert({
        id: state.roomCode,
        host_id: user.id,
        state: 'lobby',
        config: {},
        is_public: publicToggle?.checked ?? false,
      });
      if (roomErr?.code === '23505') {
        state.roomCode = null;
        continue;
      }
      if (roomErr) throw roomErr;
      const { error: playerErr } = await supabase
        .from('players')
        .insert({ room_code: state.roomCode, id: user.id, name });
      if (playerErr) throw playerErr;
      state.isHost = true;
      saveSessionAndContinue();
      return;
    }
  };

  function saveSessionAndContinue() {
    import('../state.js').then(({ saveSession }) => {
      saveSession();
      go('lobby');
    });
  }

  input.addEventListener('keydown', (e) => e.key === 'Enter' && next());

  return el(
    'main',
    { class: 'screen name' },
    topbar(() => go('home')),
    el('h2', {}, mode === 'host' ? 'Crear sala' : 'Unirme'),
    el('p', { class: 'hint' }, '¿Cómo te llamamos?'),
    input,
    publicLabel ?? el('span'),
    el('button', { class: 'btn primary', onclick: next }, 'Continuar'),
  );
});
