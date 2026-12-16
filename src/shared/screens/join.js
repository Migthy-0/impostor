import { registerScreen, go, el, musicButton } from '../ui.js';
import { supabase, ensurePlayerIdentity } from '../supabase.js';
import { state, saveSession } from '../state.js';
import { icons } from '../icons.js';
import { loadName, saveName, loadAvatar, savedIdentity } from '../saved-name.js';
import { AVATAR_IDS, normalizeAvatar } from '../avatars.js';
import { isOutdated, OUTDATED_MSG } from '../version.js';
import { MAX_PLAYERS } from '../rooms-list.js';

const TAKEN_MSG = 'Ese nombre ya está en la sala. Elige otro.';
const GONE_MSG = 'Esa sala ya no existe.';
const STARTED_MSG = 'La partida ya empezó.';
const FULL_MSG = 'La sala está llena.';
const GENERIC_MSG = 'No se pudo entrar a la sala. Intenta de nuevo.';
const SESSION_MSG = 'Error de sesión. Intenta de nuevo.';

function rpcFailure(error) {
  const raw = String(error?.message ?? '');
  if (/ya está en la sala/i.test(raw)) return { kind: 'taken', message: TAKEN_MSG };
  if (error?.code === '42501' || /versión nueva|recarga/i.test(raw)) {
    return { kind: 'outdated', message: OUTDATED_MSG };
  }
  if (/ya empezó|empezó/i.test(raw)) return { kind: 'started', message: STARTED_MSG };
  if (/llena|completa/i.test(raw)) return { kind: 'full', message: FULL_MSG };
  if (/no existe/i.test(raw)) return { kind: 'gone', message: GONE_MSG };
  return { kind: 'network', message: GENERIC_MSG };
}

/**
 * Join or re-join one room: checks the room is still an open lobby with room
 * left, refuses a duplicate name, then calls join_room. Shared by the name
 * screen (first time, CONTINUAR joins directly) and the join screen (saved
 * identity one-tap and the /salas handoff).
 */
export async function joinRoom({ roomCode, playerName, avatar } = {}) {
  const code = String(roomCode ?? '').trim().toUpperCase();
  const name = String(playerName ?? '').trim();
  if (code.length !== 4) return { ok: false, kind: 'gone', message: GONE_MSG };
  if (!name) return { ok: false, kind: 'name', message: 'Escribe tu nombre para continuar' };

  if (await isOutdated()) {
    return { ok: false, kind: 'outdated', message: OUTDATED_MSG };
  }

  let playerId;
  try {
    playerId = await ensurePlayerIdentity();
  } catch {
    return { ok: false, kind: 'session', message: SESSION_MSG };
  }

  let room;
  let players;
  try {
    const [roomRes, playersRes] = await Promise.all([
      supabase.from('rooms').select('id, state, config').eq('id', code).maybeSingle(),
      supabase.from('players').select('id, name').eq('room_code', code),
    ]);
    if (roomRes?.error || playersRes?.error) {
      return { ok: false, kind: 'network', message: GENERIC_MSG };
    }
    room = roomRes?.data ?? null;
    players = playersRes?.data ?? [];
  } catch {
    return { ok: false, kind: 'network', message: GENERIC_MSG };
  }

  if (!room) return { ok: false, kind: 'gone', message: GONE_MSG };
  if (room.state !== 'lobby') return { ok: false, kind: 'started', message: STARTED_MSG };

  const member = players.find((p) => p.id === playerId);
  if (!member && players.length >= MAX_PLAYERS) {
    return { ok: false, kind: 'full', message: FULL_MSG };
  }
  const norm = (value) => String(value ?? '').trim().toLocaleLowerCase('es');
  if (players.some((p) => p.id !== playerId && norm(p.name) === norm(name))) {
    return { ok: false, kind: 'taken', message: TAKEN_MSG };
  }

  const cleanAvatar = normalizeAvatar(avatar) ?? AVATAR_IDS[0];
  let joinErr = null;
  try {
    const result = await supabase.rpc('join_room', {
      p_code: code,
      p_name: name,
      p_avatar: cleanAvatar,
    });
    joinErr = result?.error ?? null;
  } catch {
    return { ok: false, kind: 'network', message: GENERIC_MSG };
  }
  if (joinErr) return { ok: false, ...rpcFailure(joinErr) };

  return { ok: true, playerId, room, code, name, avatar: cleanAvatar };
}

registerScreen('join', ({ roomCode } = {}) => {
  const roomId = String(roomCode ?? '').trim().toUpperCase();
  const hint = el('p', { class: 'hint', role: 'status' }, roomId ? 'Entrando…' : '');
  // Shown only when the name is already taken in the room: the player keeps the
  // room and types another name here, no going back.
  const renameBox = el('div', { class: 'rename-box' });
  let lastCode = roomId;
  let busy = false;

  const showRename = () => {
    const nameInput = el('input', {
      class: 'field',
      type: 'text',
      maxlength: '16',
      placeholder: 'Otro nombre',
      'aria-label': 'Otro nombre',
    });
    const retry = el('button', {
      type: 'button',
      class: 'btn primary',
      onclick: () => {
        if (busy) return;
        const n = nameInput.value.trim();
        if (!n) return nameInput.focus();
        state.playerName = n;
        join(lastCode, n);
      },
    }, 'Entrar con otro nombre');
    renameBox.replaceChildren(nameInput, retry);
    nameInput.focus();
  };

  const join = async (code, nameOverride) => {
    if (busy) return;
    code = String(code ?? lastCode ?? '').trim().toUpperCase();
    if (code.length !== 4) {
      hint.replaceChildren(icons.alert('ic-inline'), ` ${GONE_MSG}`);
      return;
    }

    const saved = savedIdentity();
    const name = String(nameOverride ?? state.playerName ?? saved?.name ?? loadName()).trim();
    if (!name) {
      go('name', { mode: 'join', roomCode: code });
      return;
    }

    busy = true;
    lastCode = code;
    hint.textContent = 'Entrando…';
    const avatar = normalizeAvatar(state.playerAvatar ?? saved?.avatar ?? loadAvatar()) ?? AVATAR_IDS[0];
    const result = await joinRoom({ roomCode: code, playerName: name, avatar });
    busy = false;
    if (!result.ok) {
      hint.replaceChildren(icons.alert('ic-inline'), ` ${result.message}`);
      if (result.kind === 'taken') showRename();
      return;
    }

    state.playerId = result.playerId;
    state.playerName = name;
    state.playerAvatar = result.avatar;
    state.roomCode = result.code;
    state.isHost = false;
    state.game = result.room?.config?.game ?? 'impostor';
    saveName(name);
    saveSession();
    go('lobby');
  };

  // A ticket from the cartelera or a /salas handoff arrives here with its room
  // preselected: the saved identity joins that room directly. The manual code
  // entry is gone: without a room the player returns to the cartelera.
  if (roomId) join(roomId);

  return el(
    'main',
    { class: 'screen join' },
    el(
      'nav',
      { class: 'topbar' },
      el(
        'button',
        { class: 'btn ghost back', type: 'button', onclick: () => go('home') },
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
