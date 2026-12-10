import { registerScreen, go, el, topbar } from '../ui.js';
import { supabase, freshChannel } from '../supabase.js';
import { state, saveSession, leaveRoom, isRoomDeleted, startRoomHeartbeat, startHostWatch } from '../state.js';
import { icons } from '../icons.js';
import { colorFor } from '../avatar.js';

/** Live lobby: realtime subscriptions on the room row and the players table. */
registerScreen('lobby', () => {
  const code = state.roomCode;
  const codeCopied = el('span', { class: 'copied-flag' });
  const playerCount = el('span', { class: 'player-count-badge' });
  const list = el('ul', { class: 'players' });
  let roomRow = null;
  let playerRows = [];
  let gone = false;

  const render = () => {
    if (gone) return;
    state.room = roomRow;
    state.roomPlayers = playerRows;
    playerCount.replaceChildren(icons.users('ic-inline'), ` ${playerRows.length} en sala`);
    list.replaceChildren(
      ...playerRows.map((p) =>
        el(
          'li',
          {},
          p.id === roomRow?.host_id ? icons.crown('ic-inline crown-gold') : icons.users('ic-inline dim'),
          el('span', { class: 'player-dot', 'aria-hidden': 'true', style: `background:${colorFor(p.id)}` }),
          p.name,
        ),
      ),
    );
  };

  const channel = freshChannel(`room:${code}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${code}` },
      (payload) => {
        // Host destroyed the room (or it vanished): everyone goes home.
        if (isRoomDeleted(payload)) {
          gone = true;
          channel.unsubscribe();
          localStorage.removeItem('impostor:session');
          resetSessionSoft();
          go('home');
          return;
        }
        const prevRoom = roomRow;
        roomRow = payload.new;
        // Any state beyond lobby means the room moved on (host started the
        // game or a tally landed): route ONE last time, then disconnect so
        // stale lobby events never re-launch the countdown on later screens.
        if (roomRow.state === 'playing') {
          channel.unsubscribe();
          state.channel = null;
          if ((roomRow.config?.game ?? 'impostor') === 'subasta') go('subasta-game');
          else go('countdown', { startedAt: roomRow.started_at });
          return;
        }
        if (roomRow.state === 'result') {
          channel.unsubscribe();
          state.channel = null;
          if ((roomRow.config?.game ?? 'impostor') === 'subasta') go('subasta-end');
          else go('result');
          return;
        }
        // The host's heartbeat only touches last_seen every 30 s; repainting the
        // whole list for it makes every row re-animate (the blink). Skip that case.
        const { last_seen: _a, ...before } = prevRoom ?? {};
        const { last_seen: _b, ...after } = roomRow ?? {};
        if (prevRoom && JSON.stringify(before) === JSON.stringify(after)) return;
        render();
      },
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'players', filter: `room_code=eq.${code}` },
      async () => {
        ({ data: playerRows } = await supabase
          .from('players')
          .select('id, name')
          .eq('room_code', code)
          .order('joined_at'));
        render();
      },
    )
    .subscribe();
  state.channel = channel;
  // Host proves the room is alive; stopping happens on every navigation.
  if (state.isHost) startRoomHeartbeat(code);
  else {
    startHostWatch(code, () => {
      gone = true;
      channel.unsubscribe();
      state.notice = 'El host salió de la sala.';
      leaveRoom().finally(() => go('home'));
    });
  }

  // Poll fallback: mobile browsers freeze websockets in the background, so a
  // joiner could sit in the lobby forever while the room already started
  // (Ale's stuck-joiner bug). The realtime channel stays the fast path; this
  // 8 s read-only poll is the net underneath it.
  const pollRoom = async () => {
    if (gone) {
      clearInterval(pollTimer);
      return;
    }
    const { data: row } = await supabase
      .from('rooms')
      .select('state, config')
      .eq('id', code)
      .maybeSingle();
    if (!row) {
      gone = true;
      clearInterval(pollTimer);
      localStorage.removeItem('impostor:session');
      resetSessionSoft();
      go('home');
      return;
    }
    if (row.state === 'playing') {
      gone = true;
      clearInterval(pollTimer);
      channel.unsubscribe();
      state.channel = null;
      if ((row.config?.game ?? 'impostor') === 'subasta') go('subasta-game');
      else go('countdown', { startedAt: undefined });
      return;
    }
    if (row.state === 'result') {
      gone = true;
      clearInterval(pollTimer);
      channel.unsubscribe();
      state.channel = null;
      if ((row.config?.game ?? 'impostor') === 'subasta') go('subasta-end');
      else go('result');
    }
  };
  const pollTimer = setInterval(pollRoom, 8000);

  function resetSessionSoft() {
    state.playerId = null;
    state.playerName = state.playerName; // keep the name for the next game
    state.roomCode = null;
    state.isHost = false;
    state.room = null;
    state.roomPlayers = [];
  }

  const copyCode = async () => {
    await navigator.clipboard?.writeText(code).catch(() => {});
    codeCopied.replaceChildren(icons.check('ic-inline check-green'), ' Copiado');
    setTimeout(() => codeCopied.replaceChildren(), 1600);
  };

  const isSubasta = (state.room?.config?.game ?? state.game) === 'subasta';

  const startBtn = state.isHost
    ? el(
        'button',
        { class: 'btn primary', onclick: () => go(isSubasta ? 'subasta-config' : 'config') },
        icons.users('ic-inline'),
        el('span', {}, 'Configurar partida'),
      )
    : el(
        'p',
        { class: 'waiting-chip' },
        icons.timer('ic-inline'),
        'Esperando al host…',
      );

  const shareButtons = state.isHost
    ? el(
        'button',
        { class: 'btn code-chip', onclick: copyCode, 'aria-label': `Copiar código ${code}` },
        el('span', { class: 'room-code' }, code.split('').join(' ')),
        icons.copy('ic-inline'),
        codeCopied,
      )
    : el('h1', { class: 'room-code plain' }, code.split('').join(' '));

  (async () => {
    const [{ data: room }, { data: players }] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', code).single(),
      supabase.from('players').select('id, name').eq('room_code', code).order('joined_at'),
    ]);
    if (!room) {
      // Room already gone (host destroyed it before we fetched).
      gone = true;
      channel.unsubscribe();
      localStorage.removeItem('impostor:session');
      resetSessionSoft();
      go('home');
      return;
    }
    roomRow = room;
    playerRows = players ?? [];
    render();
    if (room.state === 'playing') {
      channel.unsubscribe();
      state.channel = null;
      if ((room.config?.game ?? 'impostor') === 'subasta') go('subasta-game');
      else go('countdown', { startedAt: room.started_at });
    } else if (room.state === 'result') {
      channel.unsubscribe();
      state.channel = null;
      if ((room.config?.game ?? 'impostor') === 'subasta') go('subasta-end');
      else go('result');
    }
  })();

  const leave = () => {
    gone = true;
    leaveRoom().finally(() => go('home'));
  };

  return el(
    'main',
    { class: 'screen lobby' },
    topbar(leave, 'Salir'),
    el('p', { class: 'hint' }, state.isHost ? 'Comparte este código con tus amigos' : 'Ya estás dentro'),
    shareButtons,
    playerCount,
    list,
    startBtn,
  );
});
