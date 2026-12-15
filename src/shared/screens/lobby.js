import { registerScreen, go, el, topbar } from '../ui.js';
import { supabase, freshChannel } from '../supabase.js';
import { state, saveSession, leaveRoom, isRoomDeleted, startRoomHeartbeat, startHostWatch } from '../state.js';
import { icons } from '../icons.js';
import { avatarBadge } from '../avatars.js';
import { generatingOverlay } from '../components/generating-overlay.js';
import { pageInterval, clearPageInterval, pageTimeout } from '../lifecycle.js';

/** Live lobby: realtime subscriptions on the room row and the players table. */
registerScreen('lobby', () => {
  const code = state.roomCode;
  const codeCopied = el('span', { class: 'copied-flag' });
  const playerCount = el('span', { class: 'player-count-badge' });
  const list = el('ul', { class: 'players' });
  let roomRow = null;
  let playerRows = [];
  let gone = false;

  /** Joiners must see the same "creating" animation as the host: while the
   *  room sits in lobby with an auction theme but no catalog yet, the AI is
   *  working — cover the lobby with the blocking overlay for EVERYONE. */
  const syncGenOverlay = (row) => {
    const generating =
      row &&
      row.state === 'lobby' &&
      (row.config?.game ?? 'impostor') === 'subasta' &&
      row.config?.auction_theme &&
      !row.config?.catalog;
    const existing = document.querySelector('.gen-overlay');
    if (generating && !existing) {
      document.body.append(generatingOverlay('Creando el catálogo…'));
    } else if (!generating && existing) {
      existing.remove();
    }
  };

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
          avatarBadge(p, { el, icons }),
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
        // A previous branch (poll, initial fetch, or an earlier event) already
        // routed away from the lobby: ignore any stale realtime event so it can
        // never re-launch the countdown on a later screen.
        if (gone) return;
        // Host destroyed the room (or it vanished): everyone goes home.
        if (isRoomDeleted(payload)) {
          gone = true;
          channel.unsubscribe();
          localStorage.removeItem('impostor:session');
          resetSessionSoft();
          document.querySelector('.gen-overlay')?.remove();
          go('home');
          return;
        }
        const prevRoom = roomRow;
        roomRow = payload.new;
        syncGenOverlay(roomRow);
        // Any state beyond lobby means the room moved on (host started the
        // game or a tally landed): route ONE last time, then fully shut the
        // lobby down so stale events and the poll fallback never re-launch it.
        if (roomRow.state === 'playing') {
          gone = true;
          clearPageInterval(pollTimer);
          channel.unsubscribe();
          state.channel = null;
          if ((roomRow.config?.game ?? 'impostor') === 'subasta') go('subasta-game');
          else go('countdown', { startedAt: roomRow.started_at });
          return;
        }
        if (roomRow.state === 'result') {
          gone = true;
          clearPageInterval(pollTimer);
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
          .select('id, name, avatar')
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
      document.querySelector('.gen-overlay')?.remove();
      leaveRoom().finally(() => go('home'));
    });
  }

  // Poll fallback: mobile browsers freeze websockets in the background, so a
  // joiner could sit in the lobby forever while the room already started
  // (Ale's stuck-joiner bug). The realtime channel stays the fast path; this
  // 8 s read-only poll is the net underneath it.
  const pollRoom = async () => {
    if (gone) {
      clearPageInterval(pollTimer);
      return;
    }
    const { data: row } = await supabase
      .from('rooms')
      .select('state, config, started_at')
      .eq('id', code)
      .maybeSingle();
    if (!row) {
      gone = true;
      clearPageInterval(pollTimer);
      localStorage.removeItem('impostor:session');
      resetSessionSoft();
      document.querySelector('.gen-overlay')?.remove();
      go('home');
      return;
    }
    syncGenOverlay(row);
    if (row.state === 'playing') {
      gone = true;
      clearPageInterval(pollTimer);
      channel.unsubscribe();
      state.channel = null;
      if ((row.config?.game ?? 'impostor') === 'subasta') go('subasta-game');
      else go('countdown', { startedAt: row.started_at });
      return;
    }
    if (row.state === 'result') {
      gone = true;
      clearPageInterval(pollTimer);
      channel.unsubscribe();
      state.channel = null;
      if ((row.config?.game ?? 'impostor') === 'subasta') go('subasta-end');
      else go('result');
    }
  };
  const pollTimer = pageInterval(pollRoom, 8000);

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
    pageTimeout(() => codeCopied.replaceChildren(), 1600);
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
      supabase.from('players').select('id, name, avatar').eq('room_code', code).order('joined_at'),
    ]);
    // The realtime channel may have already routed us away while this fetch was
    // in flight: only the first route wins.
    if (gone) return;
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
    syncGenOverlay(room);
    if (room.state === 'playing') {
      gone = true;
      clearPageInterval(pollTimer);
      channel.unsubscribe();
      state.channel = null;
      if ((room.config?.game ?? 'impostor') === 'subasta') go('subasta-game');
      else go('countdown', { startedAt: room.started_at });
    } else if (room.state === 'result') {
      gone = true;
      clearPageInterval(pollTimer);
      channel.unsubscribe();
      state.channel = null;
      if ((room.config?.game ?? 'impostor') === 'subasta') go('subasta-end');
      else go('result');
    }
  })();

  const leave = () => {
    gone = true;
    document.querySelector('.gen-overlay')?.remove();
    leaveRoom().finally(() => go('home'));
  };

  return el(
    'main',
    { class: 'screen lobby has-dock' },
    topbar(leave, 'Salir'),
    el('div', { class: 'stage' },
      el('p', { class: 'hint' }, state.isHost ? 'Comparte este código con tus amigos' : 'Ya estás dentro'),
      shareButtons,
      playerCount,
      list,
    ),
    el('div', { class: 'dock' }, startBtn),
  );
});
