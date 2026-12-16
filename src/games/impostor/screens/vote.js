import { registerScreen, go, el, topbar } from '../../../shared/ui.js';
import { supabase, freshChannel } from '../../../shared/supabase.js';
import { state, leaveRoom, isRoomDeleted, startRoomHeartbeat, startHostWatch, ensureRoundStartedAt } from '../../../shared/state.js';
import { icons } from '../../../shared/icons.js';
import { avatarBadge } from '../../../shared/avatars.js';
import { isNewRound } from '../redeal.js';
import { pageInterval, clearPageInterval, onPageLeave } from '../../../shared/lifecycle.js';
import '../partida.css';

/** Insert the centered screen title into the shared topbar when the DOM supports it. */
const withTopbarTitle = (bar, text) => {
  if (bar && typeof bar.insertBefore === 'function') {
    bar.insertBefore(el('span', { class: 'topbar-title' }, text), bar.children[1] ?? null);
  }
  return bar;
};

/** Result screen: whoever the host revealed plus the secret word, with no vote tally. */
registerScreen('result', () => {
  const box = el('div', { class: 'result' });
  const resultHead = () => el(
    'header',
    { class: 'head' },
    el('h1', { class: 'heading' }, 'Resultado'),
  );
  // Host-only controls. The joiner sees a waiting chip, never a button that
  // silently does nothing.
  const controls = el('div', { class: 'result-actions' });
  let gone = false;
  let channel = null;
  let pollTimer = null;
  let lastRoomKey = null;

  const stop = () => {
    clearPageInterval(pollTimer);
    pollTimer = null;
    channel?.unsubscribe();
    state.channel = null;
  };
  const routeAway = (name, params = {}) => {
    if (gone) return;
    gone = true;
    stop();
    go(name, params);
  };

  const restartRound = async () => {
    // Keep the whole config (category, impostors, custom AI topic, recent_words)
    // so the lobby still shows the last setup; a failed read must not block.
    let config = {};
    try {
      const { data: row } = await supabase.from('rooms').select('config').eq('id', state.roomCode).maybeSingle();
      if (row?.config && typeof row.config === 'object') config = { ...row.config };
    } catch {
      // ignore
    }
    const { error } = await supabase
      .from('rooms')
      .update({ state: 'lobby', config })
      .eq('id', state.roomCode);
    if (gone) return;
    if (error) {
      renderControls();
      controls.append(
        el('p', { class: 'waiting-chip result-error' },
          icons.alert('ic-inline'),
          ' No se pudo volver a la sala. Intenta de nuevo.'),
      );
      return;
    }
    routeAway('lobby');
  };

  const renderControls = () => {
    controls.replaceChildren(
      state.isHost
        ? el('button', { class: 'btn primary', onclick: restartRound }, icons.refresh('ic-inline'), ' Jugar otra ronda')
        : el('p', { class: 'waiting-chip' }, icons.timer('ic-inline'), ' Esperando al host para otra ronda…'),
    );
  };

  /** Resolve impostor rows from the reveal payload (old result rows as fallback). */
  const impostorPlayers = (res) => {
    if (Array.isArray(res.impostor_players) && res.impostor_players.length) {
      return res.impostor_players;
    }
    const names = Array.isArray(res.impostors) ? res.impostors : [];
    const votes = Array.isArray(res.votes) ? res.votes : [];
    return names.map((name) => {
      const row = votes.find((v) => v.name === name);
      return { id: row?.id ?? name, name, avatar: row?.avatar ?? null };
    });
  };

  const renderResult = (res) => {
    const impostors = impostorPlayers(res);
    box.replaceChildren(
      el('div', { class: 'ticket ticket--impostor result-ticket' },
        el('span', { class: 't-band', 'aria-hidden': 'true' }),
        el('div', { class: 't-main' },
          el('div', { class: 'verdict reveal-verdict' },
            icons.secret('ic verdict-glyph'),
            el('h3', {}, 'El impostor era…'),
          ),
          el('ul', { class: 'impostor-list' },
            ...impostors.map((p) =>
              el('li', { class: 'impostor-row' },
                avatarBadge(p, { el, icons }),
                el('span', { class: 'impostor-name' }, p.name),
              ),
            ),
          ),
          el('div', { class: 'stats' },
            el('p', { class: 'stat-line' },
              el('span', { class: 'stat-label' }, 'La palabra era'),
              el('span', { class: 'stat-value' }, res.word ?? ''),
            ),
          ),
        ),
        el('div', { class: 't-stub', 'aria-hidden': 'true' },
          el('span', { class: 't-stub-ic' }, icons.secret('ic')),
          el('span', { class: 't-stub-num' }, String(impostors.length)),
          el('span', { class: 't-stub-label' }, impostors.length === 1 ? 'impostor' : 'impostores'),
        ),
      ),
    );
    renderControls();
  };

  const renderRoom = (room) => {
    const res = room?.config?.result;
    if (room?.state === 'result' && res) {
      renderResult(res);
      return;
    }
    box.replaceChildren(el('p', { class: 'waiting-chip' }, icons.timer('ic-inline'), ' Esperando resultado…'));
  };

  const applyRoom = (room) => {
    if (!room) return;
    state.room = room;
    const key = JSON.stringify(room.config?.result ?? null) + '|' + (room.state ?? '');
    if (key === lastRoomKey) return;
    lastRoomKey = key;
    renderRoom(room);
  };

  const roundReady = ensureRoundStartedAt();
  const followRoom = async (row) => {
    if (gone) return true;
    if (row?.state === 'lobby') {
      routeAway('lobby');
      return true;
    }
    if (row?.state === 'playing') {
      await roundReady;
      if (gone) return true;
      if (isNewRound(state.roundStartedAt, row.started_at)) {
        routeAway('countdown', { startedAt: row.started_at, label: 'El host está cambiando la palabra…' });
        return true;
      }
      routeAway('card');
      return true;
    }
    return false;
  };

  channel = freshChannel(`result:${state.roomCode}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${state.roomCode}` },
      async (payload) => {
        // The host closed the room: back to the start for everyone.
        if (isRoomDeleted(payload)) {
          gone = true;
          stop();
          leaveRoom().finally(() => go('home'));
          return;
        }
        if (gone) return;
        if (await followRoom(payload.new)) return;
        applyRoom(payload.new);
        // Re-fetch when the realtime row arrived without the full result payload.
        if (payload.new?.state === 'result' && !payload.new?.config?.result) {
          const { data: room2 } = await supabase.from('rooms').select('*').eq('id', state.roomCode).single();
          if (!gone && room2) applyRoom(room2);
        }
      },
    )
    .subscribe();
  state.channel = channel;

  // Poll fallback: frozen websockets still pick up the host's next move.
  const pollRoom = async () => {
    if (gone) return;
    const { data: row } = await supabase
      .from('rooms')
      .select('state, config, started_at')
      .eq('id', state.roomCode)
      .maybeSingle();
    if (gone || !row) return;
    if (await followRoom(row)) return;
    applyRoom(row);
  };
  pollTimer = pageInterval(pollRoom, 3000);
  onPageLeave(() => {
    clearPageInterval(pollTimer);
    pollTimer = null;
  });

  // The reveal may have landed BEFORE this screen subscribed, so fetch the
  // current room first; realtime + poll cover later changes.
  (async () => {
    const { data: room } = await supabase.from('rooms').select('*').eq('id', state.roomCode).maybeSingle();
    if (gone || !room) return;
    if (await followRoom(room)) return;
    applyRoom(room);
  })();

  const leave = () => {
    gone = true;
    stop();
    leaveRoom().finally(() => go('home'));
  };

  // Heartbeat for the host; joiners notice a host that vanished without Salir.
  if (state.isHost) startRoomHeartbeat(state.roomCode);
  else {
    startHostWatch(state.roomCode, () => {
      gone = true;
      stop();
      state.notice = 'El host salió de la sala.';
      leaveRoom().finally(() => go('home'));
    });
  }

  return el(
    'main',
    { class: 'screen result-screen has-dock partida-screen' },
    withTopbarTitle(topbar(leave, 'Salir de la sala'), 'Resultado'),
    el('div', { class: 'stage' }, resultHead(), box),
    el('div', { class: 'dock' }, controls),
  );
});
