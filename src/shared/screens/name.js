import { registerScreen, go, el, musicButton, navigateTo } from '../ui.js';
import { supabase, ensurePlayerIdentity } from '../supabase.js';
import { state, saveSession } from '../state.js';
import { icons } from '../icons.js';
import { loadName, saveName, loadAvatar, saveAvatar, savedIdentity } from '../saved-name.js';
import { normalizeAvatar } from '../avatars.js';
import { avatarPicker } from '../components/avatar-picker.js';
import { isOutdated, OUTDATED_MSG } from '../version.js';
import { MAX_PLAYERS, demoTickets } from '../rooms-list.js';
import { joinRoom } from './join.js';

/** Dev-only (?demo=rooms): lets the cartelera demo walk into the name screen
 *  without ever calling Supabase. Stripped from production builds. */
function isDevDemo() {
  if (!import.meta.env?.DEV) return false;
  if (typeof location === 'undefined') return false;
  return new URLSearchParams(location.search).get('demo') === 'rooms';
}

registerScreen('name', ({ mode, roomCode, returnTo } = {}) => {
  const isJoin = mode === 'join';
  const isEdit = mode === 'edit';
  const game = ['impostor', 'subasta', 'basta'].includes(state.game) ? state.game : 'impostor';
  const saved = isEdit ? savedIdentity() : null;

  const input = el('input', {
    class: 'name-input',
    id: 'name-input',
    type: 'text',
    maxlength: 16,
    placeholder: 'Tu nombre',
    autocomplete: 'off',
    enterkeyhint: 'go',
    value: isEdit ? (saved?.name ?? loadName()) : state.playerName || loadName(),
  });

  const count = el('span', { class: 'name-count' }, '');
  const updateCount = () => {
    count.textContent = `${input.value.length}/16`;
  };

  const ticket = el(
    'div',
    { class: 'name-ticket', 'data-state': 'ok' },
    el('span', { class: 'name-ticket__band', 'aria-hidden': 'true' }),
    el(
      'div',
      { class: 'name-main' },
      el('label', { class: 'name-label', id: 'nombre-label', for: 'name-input' }, 'Tu nombre'),
      input,
    ),
    el(
      'div',
      { class: 'name-stub', 'aria-hidden': 'true' },
      count,
      el('span', { class: 'name-stub__label' }, 'letras'),
    ),
  );

  // The icon is optional: picking none keeps the classic colored dot in the
  // rooms. The choice is remembered on this phone, like the name.
  const remembered = normalizeAvatar(
    isEdit ? (saved?.avatar ?? loadAvatar()) : (state.playerAvatar ?? loadAvatar()),
  );
  const sticker = el('span', { class: 'name-av-sticker', 'aria-hidden': 'true' });
  const paintSticker = (id) => {
    const svg = id ? icons.avatar(id, 'ic name-av-sticker__ic') : null;
    sticker.replaceChildren(svg || icons.crown('ic name-av-sticker__ic'));
  };
  paintSticker(remembered);
  state.playerAvatar = remembered;

  const gallery = avatarPicker({
    value: remembered,
    onChange: (id) => {
      state.playerAvatar = id;
      saveAvatar(id);
      paintSticker(id);
    },
  });

  const kicker = el(
    'span',
    { class: 'name-kicker' },
    isEdit
      ? 'Cambias tu nombre'
      : isJoin
        ? (roomCode ? 'Entras a la sala' : 'Vas a entrar a una sala')
        : 'Vas a crear una sala',
  );
  const sub = el(
    'p',
    { class: 'name-sub' },
    isEdit ? 'Solo cambias tu nombre y tu ícono.' : isJoin ? 'Vas a entrar a la sala.' : 'Crea tu sala.',
  );

  // Joiners see who they are joining and how many spots are left (artboard
  // join state). The query is read-only and its failure keeps the generic copy.
  const roomInfo = { hostName: null, free: null, players: [] };
  const paintRoomCopy = () => {
    if (!isJoin || !roomCode) return;
    if (!roomInfo.hostName) {
      kicker.textContent = 'Entras a la sala';
      sub.textContent = 'Vas a entrar a la sala.';
      return;
    }
    kicker.textContent = `Entras a la sala de ${roomInfo.hostName}`;
    const free = roomInfo.free;
    const freeText =
      free === 0
        ? 'No quedan lugares libres.'
        : free === 1
          ? 'Queda 1 lugar libre.'
          : `Quedan ${free} lugares libres.`;
    sub.textContent = `Vas a entrar a la sala de ${roomInfo.hostName}. ${freeText}`;
  };

  const loadRoomInfo = async (code) => {
    if (isDevDemo()) {
      const ticketDemo = demoTickets(game)
        .find((t) => t.id === code) ?? demoTickets(game).find((t) => t.state === 'open');
      if (ticketDemo) {
        roomInfo.hostName = ticketDemo.host?.name ?? null;
        roomInfo.free = Math.max(0, ticketDemo.max - ticketDemo.count);
        roomInfo.players = (ticketDemo.players ?? []).map((p) => ({ id: p.id, name: p.name }));
        paintRoomCopy();
      }
      return;
    }
    try {
      const [{ data: room }, { data: players }] = await Promise.all([
        supabase.from('rooms').select('host_id').eq('id', code).maybeSingle(),
        supabase.from('players').select('id, name').eq('room_code', code).order('joined_at'),
      ]);
      const list = players ?? [];
      roomInfo.players = list;
      const host = list.find((p) => p.id === room?.host_id) ?? list[0];
      if (host?.name) {
        roomInfo.hostName = host.name;
        roomInfo.free = Math.max(0, MAX_PLAYERS - list.length);
      }
      paintRoomCopy();
    } catch {
      // Offline or missing room: keep the generic "Vas a entrar a la sala." copy.
    }
  };

  // Errors used to be written into the input's placeholder, which is invisible
  // once the field has text — so a failure looked like the button doing nothing.
  const status = el('p', { class: 'status-line', role: 'status', 'aria-live': 'polite' });
  const submit = el('button', { class: 'btn primary', type: 'button', onclick: () => next() }, 'Continuar');
  let busy = false;

  const clearError = () => {
    ticket.setAttribute('data-state', 'ok');
    input.removeAttribute?.('aria-invalid');
    status.replaceChildren();
  };

  const fail = (message, fieldError = false) => {
    status.replaceChildren(icons.alert('ic'), el('span', {}, message));
    if (fieldError) {
      ticket.setAttribute('data-state', 'error');
      input.setAttribute('aria-invalid', 'true');
    }
  };

  const next = async () => {
    if (busy) return;
    const name = input.value.trim();
    if (!name) {
      fail('Escribe tu nombre para continuar', true);
      input.focus();
      return;
    }

    // Editing the saved identity: only the name/icon storage changes; no
    // room is created or joined and no session is written.
    if (isEdit) {
      const avatar = normalizeAvatar(state.playerAvatar ?? remembered ?? loadAvatar());
      saveName(name);
      if (avatar) saveAvatar(avatar);
      state.playerName = name;
      state.playerAvatar = avatar;
      if (returnTo === 'salas') navigateTo('/salas/');
      else go('home');
      return;
    }

    // Dev-only demo path (?demo=rooms): walk into the demo lobby without
    // touching Supabase (auth, rooms or players). Stripped from production.
    if (isDevDemo()) {
      state.playerId = 'demo';
      state.playerName = name;
      saveName(name);
      state.roomCode = isJoin ? roomCode || 'D3MO' : 'D3MO';
      state.isHost = !isJoin;
      saveSession();
      go('lobby');
      return;
    }

    busy = true;
    submit.disabled = true;
    const label = submit.textContent;
    submit.textContent = 'Entrando…';
    clearError();

    try {
      // An old build must not create or join rooms: its protocol may differ.
      if (await isOutdated()) {
        fail(OUTDATED_MSG);
        submit.disabled = false;
        submit.textContent = label;
        return;
      }

      if (isJoin) {
        // CONTINUAR joins the already-chosen room directly: no extra screen,
        // no confirmation sheet, no return to the list.
        if (!roomCode) {
          fail('Esa sala ya no existe.');
          submit.disabled = false;
          submit.textContent = label;
          return;
        }
        const result = await joinRoom({
          roomCode,
          playerName: name,
          avatar: normalizeAvatar(state.playerAvatar ?? loadAvatar()),
        });
        if (!result.ok) {
          fail(result.message, result.kind === 'taken');
          submit.disabled = false;
          submit.textContent = label;
          return;
        }
        state.playerId = result.playerId;
        state.playerName = name;
        state.playerAvatar = result.avatar;
        state.roomCode = result.code;
        state.isHost = false;
        state.game = result.room?.config?.game ?? game;
        saveName(name);
        saveSession();
        go('lobby');
        return;
      }

      // Reuse this device's existing anonymous identity: signing in again would
      // mint a brand-new user on every visit and burn the per-IP signup limit.
      state.playerId = await ensurePlayerIdentity();
      state.playerName = name;
      saveName(name);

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
          config: { game },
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
      if (!created) throw new Error('No se pudo crear la sala. Intenta de nuevo.');

      state.isHost = true;
      saveSession();
      go('lobby');
    } catch (error) {
      // Any failure is shown to the player instead of dying in a promise.
      // 42501 = the database refused a page that predates the protocol header (migration 0014).
      if (error?.code === '42501') fail(OUTDATED_MSG);
      else fail(isJoin ? 'No se pudo entrar. Intenta de nuevo.' : 'No se pudo crear la sala. Intenta de nuevo.');
      submit.disabled = false;
      submit.textContent = label;
    } finally {
      busy = false;
    }
  };

  input.addEventListener('input', () => {
    updateCount();
    if (ticket.getAttribute('data-state') === 'error') clearError();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      next();
    }
  });

  updateCount();
  if (isJoin && roomCode) loadRoomInfo(roomCode);

  return el(
    'main',
    { class: 'screen name has-dock name-screen' },
    el(
      'nav',
      { class: 'topbar' },
      el(
        'button',
        {
          class: 'btn ghost back',
          type: 'button',
          onclick: () => {
            if (isEdit && returnTo === 'salas') navigateTo('/salas/');
            else go('home');
          },
        },
        icons.leave(),
        el('span', {}, 'Volver'),
      ),
      el('span', { class: 'topbar-title' }, 'Migthy Games'),
      musicButton(),
    ),
    el(
      'div',
      { class: 'stage' },
      el(
        'section',
        { class: 'name-head', 'aria-labelledby': 'name-heading' },
        kicker,
        el(
          'div',
          { class: 'name-head__row' },
          el('h1', { class: 'name-heading', id: 'name-heading' }, 'Ponte un', el('br'), 'nombre'),
          sticker,
        ),
        sub,
      ),
      el(
        'section',
        { 'aria-labelledby': 'nombre-label' },
        ticket,
      ),
      el(
        'section',
        { class: 'name-gallery', 'aria-labelledby': 'avatar-title' },
        el('h2', { class: 'lista-title', id: 'avatar-title' }, 'Elige tu ícono'),
        gallery,
      ),
    ),
    el('div', { class: 'dock' }, submit, status),
  );
});
