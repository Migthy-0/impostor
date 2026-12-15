import { registerScreen, go, el, musicButton } from '../ui.js';
import { supabase, ensurePlayerIdentity } from '../supabase.js';
import { state, saveSession } from '../state.js';
import { icons } from '../icons.js';
import { loadAvatar } from '../saved-name.js';
import { avatarBadge, normalizeAvatar } from '../avatars.js';
import { isOutdated, OUTDATED_MSG } from '../version.js';
import { pageInterval, clearPageInterval } from '../lifecycle.js';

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
      input.focus();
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
      input.value = '';
      input.placeholder = 'NO EXISTE';
      input.focus();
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

  // Public rooms: live list, one tap joins.
  const list = el('div', { class: 'players public-list' });
  const LIVE_WINDOW_MS = 10 * 60 * 1000; // host heartbeat tolerance

  let lastSignature = '';

  async function refreshPublic() {
    const fresh = new Date(Date.now() - LIVE_WINDOW_MS).toISOString();
    // Only rooms whose host is still around: a closed tab never deletes its
    // room, so without this filter joiners land in a room nobody runs.
    const { data: rooms } = await supabase
      .from('rooms')
      .select('id, created_at, last_seen')
      .eq('is_public', true)
      .eq('state', 'lobby')
      .gt('last_seen', fresh)
      .order('last_seen', { ascending: false })
      .limit(20);

    if (!rooms?.length) {
      list.replaceChildren(el('p', { class: 'hint' }, 'No hay salas públicas ahora — crea la tuya'));
      return;
    }

    // Who is inside, so a player can pick their friend's room instead of
    // guessing from a bare code.
    const codes = rooms.map((r) => r.id);
    const { data: everyone } = await supabase
      .from('players')
      .select('room_code, id, name, avatar')
      .in('room_code', codes);
    const byRoom = new Map();
    for (const p of everyone ?? []) {
      if (!byRoom.has(p.room_code)) byRoom.set(p.room_code, []);
      byRoom.get(p.room_code).push(p);
    }

    // The list refreshes every 5 s; rebuilding identical rows made them blink.
    const signature = JSON.stringify(rooms.map((r) => [r.id, byRoom.get(r.id) ?? []]));
    if (signature === lastSignature) return;
    lastSignature = signature;

    list.replaceChildren(
      ...rooms.map((r) => {
        const people = byRoom.get(r.id) ?? [];
        const host = people[0];
        return el(
          'button',
          { class: 'btn public-room', onclick: () => join(r.id) },
          icons.globe('ic-inline'),
          el('span', { class: 'public-room-main' },
            el('span', { class: 'mono' }, r.id),
            el('span', { class: 'public-room-host' },
              host ? avatarBadge(host, { el, icons }) : null,
              host?.name ?? 'sin jugadores',
            ),
          ),
          el('span', { class: 'public-room-count' }, `${people.length}`),
        );
      }),
    );
  }

  refreshPublic();
  // Keep the list fresh without a socket: cheap poll.
  const pollTimer = pageInterval(refreshPublic, 10000);

  return el(
    'main',
    { class: 'screen join has-dock' },
    el(
      'nav',
      { class: 'topbar' },
      el(
        'button',
        { class: 'btn ghost back', onclick: () => { clearPageInterval(pollTimer); go('home'); } },
        icons.leave(),
        el('span', {}, 'Volver'),
      ),
      musicButton(),
    ),
    el(
      'div',
      { class: 'stage' },
      el('h2', {}, 'Unirme'),
      el('p', { class: 'hint' }, 'Escribe el código de tu amigo'),
      input,
      hint,
      renameBox,
      el('div', { class: 'divider' }, el('span', { class: 'divider-text' }, 'o entra a una sala pública')),
      list,
    ),
    el('div', { class: 'dock' }, el('button', { class: 'btn primary', onclick: () => join() }, 'Entrar')),
  );
});
