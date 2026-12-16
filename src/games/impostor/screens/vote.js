import { registerScreen, go, el, topbar } from '../../../shared/ui.js';
import { supabase, freshChannel } from '../../../shared/supabase.js';
import { state, leaveRoom, isRoomDeleted, startRoomHeartbeat, startHostWatch, ensureRoundStartedAt } from '../../../shared/state.js';
import { icons } from '../../../shared/icons.js';
import { avatarBadge } from '../../../shared/avatars.js';
import { isNewRound } from '../redeal.js';
import { isOutdated, OUTDATED_MSG } from '../../../shared/version.js';
import { pageInterval, clearPageInterval } from '../../../shared/lifecycle.js';
import '../partida.css';

/** Insert the centered screen title into the shared topbar when the DOM supports it. */
const withTopbarTitle = (bar, text) => {
  if (bar && typeof bar.insertBefore === 'function') {
    bar.insertBefore(el('span', { class: 'topbar-title' }, text), bar.children[1] ?? null);
  }
  return bar;
};

/**
 * Room UPDATE shared by the vote and result watchers. Returns true when the
 * event moved this client: lobby -> lobby, or a re-deal (playing with a
 * DIFFERENT started_at) -> countdown. The host's "continue" keeps started_at,
 * so it falls through to the screen's own logic.
 */
async function followRoom(payload, ready, stopWatching) {
  const next = payload.new;
  if (next?.state === 'lobby') {
    stopWatching();
    go('lobby');
    return true;
  }
  if (next?.state === 'playing') {
    await ready;
    if (isNewRound(state.roundStartedAt, next.started_at)) {
      stopWatching();
      go('countdown', { startedAt: next.started_at, label: 'El host está cambiando la palabra…' });
      return true;
    }
    if (!state.roundStartedAt && next.started_at) state.roundStartedAt = next.started_at;
  }
  return false;
}

/** Vote phase: each player still in the game votes another one by name; result is server-tallied. */
registerScreen('vote', () => {
  // Shared between the first load and the realtime deadline.
  let list = null;
  let waiting = null;
  let voted = false;
  let armed = false;
  // Last room config+state this screen acted on. The host heartbeat rewrites the
  // room every 30 s with the same config; that must not count as a new event.
  let lastRoomKey = null;
  let waitTimer = null;
  let loaded = false;
  let pendingDeadline = 0;
  let renderVotingFn = null;
  const screenHead = (sub) => el(
    'header',
    { class: 'head' },
    el('span', { class: 'kicker' }, state.roomCode ? `Votación · Sala ${state.roomCode}` : 'Votación'),
    el('h1', { class: 'heading' }, '¿Quién es el impostor?'),
    ...(sub ? [el('p', { class: 'head-sub' }, sub)] : []),
  );
  const container = el('div', { class: 'vote-body' },
    screenHead(null),
    el('p', { class: 'hint' }, 'Cargando jugadores…'),
  );

  (async () => {
    const [{ data: players, error }, { data: room }] = await Promise.all([
      supabase
        .from('players')
        .select('id, name, avatar')
        .eq('room_code', state.roomCode)
        .order('joined_at'),
      supabase.from('rooms').select('config').eq('id', state.roomCode).maybeSingle(),
    ]);
    if (error || !players?.length) {
      container.replaceChildren(
        screenHead(null),
        el('p', { class: 'hint' }, 'No se pudieron cargar los jugadores'),
      );
      return;
    }
    state.roomPlayers = players;

    // Eliminated players sit out every later vote, as voters and as targets.
    const eliminated = room?.config?.eliminated ?? [];
    lastRoomKey = JSON.stringify(room?.config ?? null) + '|playing';
    const alive = players.filter((p) => !eliminated.includes(p.id));
    const afterElimination = eliminated.length > 0;

    if (eliminated.includes(state.playerId)) {
      container.replaceChildren(
        screenHead(null),
        el('p', { class: 'waiting-chip' }, icons.secret('ic-inline'), ' Ya no votas en esta ronda. Espera el resultado…'),
      );
      return;
    }

    const castVote = async (btn, targetId) => {
      if (voted) return;
      voted = true;
      for (const b of list.querySelectorAll('button')) b.disabled = true;
      btn.classList.add('chosen');
      const { data, error: fnErr } = await supabase.functions.invoke('cast-vote', {
        body: { room_code: state.roomCode, target: targetId },
      });
      if (fnErr || !data?.ok) {
        // Reported inline: a native dialog here would break the screen's look.
        waiting.replaceChildren(
          el('p', { class: 'waiting-chip vote-error' },
            icons.alert('ic-inline'),
            ' No se pudo votar. Intenta de nuevo.'),
        );
        btn.classList.remove('chosen');
        voted = false;
        for (const b of list.querySelectorAll('button')) b.disabled = false;
        return;
      }
      waiting.replaceChildren(
        el('p', { class: 'waiting-chip' },
          icons.timer('ic-inline'),
          data.done
            ? '¡Ya votaron todos! Revelando…'
            : `Tu voto quedó registrado (${data.votes_cast} de ${data.expected})`),
      );
      if (data.done) go('result');
      // Tie: this vote closed it with nobody eliminated; back to the cards.
      if (data.tie) go('card');
    };

    const others = alive.filter((p) => p.id !== state.playerId);

    // Voting opens for everybody only when all are ready; the server sets the deadline.
    const renderVoting = (deadline) => {
      if (armed) return;
      armed = true;
      clearPageInterval(waitTimer);
      list = el('div', { class: 'vote-list', role: 'group', 'aria-label': 'Elige a quién acusar' });
      for (const p of others) {
        const b = el(
          'button',
          { class: 'btn vote-btn ticket ticket--impostor vote-ticket', type: 'button', onclick: () => castVote(b, p.id) },
          el('span', { class: 't-band', 'aria-hidden': 'true' }),
          el(
            'span',
            { class: 't-main' },
            avatarBadge(p, { el, icons }),
            el('span', { class: 'vote-name' }, p.name),
          ),
          el(
            'span',
            { class: 't-stub', 'aria-hidden': 'true' },
            el('span', { class: 't-stub-ic' }, icons.vote('ic')),
            el('span', { class: 't-stub-label' }, 'Votar'),
          ),
        );
        list.append(b);
      }
      const skipBtn = el(
        'button',
        {
          class: 'btn ghost vote-btn skip-btn ticket ticket--impostor vote-ticket skip-ticket',
          type: 'button',
          onclick: () => castVote(skipBtn, 'skip'),
        },
        el(
          'span',
          { class: 't-main' },
          el('span', { class: 'player-avatar', 'aria-hidden': 'true' }, icons.eyeOff('ic')),
          el('span', { class: 'vote-name' }, 'Omitir voto'),
        ),
        el(
          'span',
          { class: 't-stub', 'aria-hidden': 'true' },
          el('span', { class: 't-stub-ic' }, icons.eyeOff('ic')),
          el('span', { class: 't-stub-label' }, 'Pasar'),
        ),
      );
      list.append(skipBtn);
      waiting = el(
        'div',
        { class: 'vote-status', role: 'status' },
        el('p', { class: 'waiting-chip' }, icons.vote('ic-inline'), ' Elige a quién acusan…'),
      );
      const timerText = el('span', {}, '');
      const timer = el('p', { class: 'hint vote-timer timer-chip', role: 'timer' }, icons.timer('ic-inline'), ' ', timerText);
      const tick = () => {
        const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        timerText.textContent = `Tiempo para votar: ${left} s`;
        timer.classList.toggle('urgent', left <= 5);
        if (left === 0 && !voted) {
          clearPageInterval(clock);
          castVote(skipBtn, 'skip'); // time is up: the vote counts as skipped
        }
      };
      const clock = pageInterval(() => {
        if (!container.isConnected) return clearPageInterval(clock);
        tick();
      }, 250);
      tick();
      container.replaceChildren(
        screenHead(afterElimination
          ? `${alive.length} siguen en la partida`
          : `${players.length} juegan — uno no sabe su palabra`),
        timer,
        list,
        waiting,
      );
    };
    renderVotingFn = renderVoting;

    const deadline = Number(room?.config?.vote_deadline ?? 0);
    if (deadline) {
      renderVoting(deadline);
    } else {
      const waitMsg = el('p', { class: 'waiting-chip' }, icons.timer('ic-inline'), ' Esperando a que todos toquen “Todos listos”…');
      // Who still has to tap "listo": the name list updates by itself while waiting.
      const missing = el('p', { class: 'hint wait-missing', role: 'status' }, 'Revisando quién falta…');
      container.replaceChildren(screenHead(null), waitMsg, missing);
      const refreshMissing = async () => {
        if (!container.isConnected) return clearPageInterval(waitTimer);
        const { data } = await supabase.from('players').select('id, name, avatar, ready_at').eq('room_code', state.roomCode);
        if (!data) return;
        const pending = data
          .filter((p) => !eliminated.includes(p.id) && !p.ready_at)
          .map((p) => p.name);
        missing.textContent = pending.length
          ? `Faltan: ${pending.join(', ')}`
          : 'Todos listos, el reloj arranca…';
      };
      refreshMissing();
      waitTimer = pageInterval(refreshMissing, 2000);
      // A tab opened before a deploy can never send “listo”, so the vote would
      // wait forever. Tell the player to reload as soon as a newer build exists.
      const staleWatch = pageInterval(async () => {
        if (!container.isConnected) return clearPageInterval(staleWatch);
        if (!(await isOutdated())) return;
        clearPageInterval(staleWatch);
        const reload = el('button', { class: 'btn', onclick: () => location.reload() }, 'Recargar');
        waitMsg.replaceChildren(OUTDATED_MSG + ' ');
        waitMsg.append(reload);
      }, 5000);
    }
    loaded = true;
    if (pendingDeadline && !armed) renderVoting(pendingDeadline);
  })();

  const roundReady = ensureRoundStartedAt();
  // Only the LAST voter gets done:true from cast-vote; everybody else must be
  // carried to the result by realtime, or they sit frozen on this screen.
  const watched = freshChannel(`vote:${state.roomCode}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${state.roomCode}` },
      async (payload) => {
        if (isRoomDeleted(payload)) {
          watched.unsubscribe();
          go('home');
          return;
        }
        // Same config and state as the last event (a heartbeat touches only last_seen): nothing to do.
        const roomKey = JSON.stringify(payload.new?.config ?? null) + '|' + (payload.new?.state ?? '');
        if (roomKey === lastRoomKey) return;
        lastRoomKey = roomKey;
        if (await followRoom(payload, roundReady, () => watched.unsubscribe())) return;
        const dl = Number(payload.new?.config?.vote_deadline ?? 0);
        if (dl) {
          pendingDeadline = dl;
          if (loaded && !armed && renderVotingFn) renderVotingFn(dl);
        }
        // Tie: nobody was eliminated, the round goes back to the cards.
        // A tie sends everybody back to the cards. A new vote's timer also writes
        // state 'playing' while the OLD tie result is still in config, so the timer
        // update (it carries vote_deadline) must not count as a tie.
        if (
          payload.new?.state === 'playing' &&
          payload.new.config?.result?.phase === 'tie' &&
          !payload.new.config?.vote_deadline
        ) {
          watched.unsubscribe();
          go('card');
          return;
        }
        if (payload.new?.state === 'result') {
          watched.unsubscribe();
          go('result');
        }
      },
    )
    .subscribe();
  state.channel = watched;

  // Heartbeat for the host; joiners notice a host that vanished without Salir.
  if (state.isHost) startRoomHeartbeat(state.roomCode);
  else {
    startHostWatch(state.roomCode, () => {
      watched.unsubscribe();
      state.notice = 'El host salió de la sala.';
      leaveRoom().finally(() => go('home'));
    });
  }

  return el(
    'main',
    { class: 'screen vote vote-screen partida-screen' },
    withTopbarTitle(topbar(() => leaveRoom().finally(() => go('home')), 'Salir'), 'Votación'),
    el('div', { class: 'stage' }, container),
  );
});

registerScreen('result', () => {
  const box = el('div', { class: 'result' });
  const resultHead = () => el(
    'header',
    { class: 'head' },
    el('span', { class: 'kicker' }, state.roomCode ? `Sala ${state.roomCode}` : 'Resultado'),
    el('h1', { class: 'heading' }, 'Resultado'),
  );
  // Host-only controls. The joiner sees a waiting chip, never a button that
  // silently does nothing.
  const controls = el('div', { class: 'result-actions' });
  let phase = null;
  let resolved = false;
  // Whether THIS player was the impostor. Read from their own hand (RLS lets
  // a player select exactly one hand: their own).
  let selfIsImpostor = null;

  const restartRound = async () => {
    // Keep the whole config (category, impostors, reveal, custom AI topic, recent_words)
    // so the lobby still shows the last setup; a failed read must not block.
    let config = {};
    try {
      const { data: row } = await supabase.from('rooms').select('config').eq('id', state.roomCode).maybeSingle();
      if (row?.config && typeof row.config === 'object') config = { ...row.config };
    } catch {
      // ignore
    }
    await supabase.from('rooms').update({ state: 'lobby', config }).eq('id', state.roomCode);
    go('lobby');
  };

  const renderControls = (which) => {
    phase = which;
    if (which === 'eliminated') {
      // replaceChildren turns a null argument into the text "null": filter first.
      controls.replaceChildren(...[
        state.isHost
          ? el('button', { class: 'btn primary', onclick: () => roundAction('next-vote') },
              icons.refresh('ic-inline'), ' Otra votación')
          : el('p', { class: 'waiting-chip' }, icons.timer('ic-inline'), ' Esperando al host…'),
        state.isHost
          ? el('button', { class: 'btn ghost', onclick: () => roundAction('continue') },
              icons.cards('ic-inline'), ' Volver a las cartas')
          : null,
      ].filter(Boolean));
      return;
    }
    controls.replaceChildren(
      state.isHost
        ? el('button', { class: 'btn primary', onclick: restartRound }, icons.refresh('ic-inline'), ' Jugar otra ronda')
        : el('p', { class: 'waiting-chip' }, icons.timer('ic-inline'), ' Esperando al host para otra ronda…'),
    );
  };

  /** Server-side move (next-vote or continue). Realtime drives navigation. */
  const roundAction = async (action) => {
    for (const b of controls.querySelectorAll('button')) b.disabled = true;
    const { data, error } = await supabase.functions.invoke('round-action', {
      body: { room_code: state.roomCode, action },
    });
    if (error || !data?.ok) {
      renderControls(phase);
      controls.append(
        el('p', { class: 'waiting-chip vote-error' },
          icons.alert('ic-inline'),
          ' No se pudo continuar. Intenta de nuevo.'),
      );
      return;
    }
    // Both moves change the room state; realtime moves every player on.
  };

  const tallyBlock = (votes) =>
    el('div', { class: 'tally' },
      el('p', { class: 'tally-title' }, 'Votos recibidos'),
      ...votes
        .slice()
        .sort((a, b) => b.votes - a.votes)
        .map((v) =>
          el('p', { class: `tally-row${v.id === state.playerId ? ' me' : ''}` },
            el('span', { class: 'tally-name' }, avatarBadge(v, { el, icons }), v.name),
            el('span', { class: 'tally-count' }, `${v.votes} ${v.votes === 1 ? 'voto' : 'votos'}`),
          ),
        ),
    );

  // Multi-impostor pause: the elimination is public, the role is not, until
  // someone asks. Impostor names and the word stay hidden here.
  const renderEliminated = (res) => {
    const { eliminated, impostors_left: left, votes } = res;
    // The role appears only when the host enabled the reveal option, and the
    // server writes it only then: no revealed field means nothing to show.
    const revealed = eliminated.revealed;
    const headline = revealed
      ? `${eliminated.name} ${revealed.was_impostor ? 'sí era impostor' : 'no era impostor'}`
      : `${eliminated.name} ha sido expulsado`;
    box.replaceChildren(
      el('div', { class: 'ticket ticket--impostor result-ticket' },
        el('span', { class: 't-band', 'aria-hidden': 'true' }),
        el('div', { class: 't-main' },
          el('div', { class: 'verdict' },
            icons.vote('ic verdict-glyph'),
            el('h3', {}, headline),
          ),
          // Absent when the reveal option is off: the count would give the role away.
          ...(left === undefined
            ? []
            : [el('p', { class: 'verdict-kicker' },
                `Quedan ${left} ${left === 1 ? 'impostor' : 'impostores'} en la partida.`)]),
        ),
        el('div', { class: 't-stub', 'aria-hidden': 'true' },
          el('span', { class: 't-stub-ic' }, icons.vote('ic')),
          el('span', { class: 't-stub-num' }, '1'),
          el('span', { class: 't-stub-label' }, 'fuera'),
        ),
      ),
      tallyBlock(votes),
    );
    renderControls('eliminated');
  };

  // Only the LAST voter gets done:true from cast-vote; the rest are carried here by realtime.
  const renderFinal = (res) => {
    // The verdict depends on knowing our own hand: if the tally event beats
    // that fetch, wait for it instead of guessing the crew outcome.
    if (selfIsImpostor === null) return;
    if (resolved) return;
    resolved = true;
    const { caught, impostors, votes } = res;
    const iWon = selfIsImpostor ? !caught : caught;
    navigator.vibrate?.(iWon ? [60, 40, 60, 40, 120] : 200);

    // Personal verdict: the same table tells the impostor and the crew
    // opposite things, so nobody has to infer it from the ranking.
    let headline;
    let kicker;
    if (selfIsImpostor) {
      headline = caught ? 'Te atraparon' : '¡Escapaste!';
      kicker = caught
        ? 'La mesa te descubrió.'
        : 'Nadie sospechó de ti.';
    } else {
      headline = caught ? '¡Ganaste!' : 'Perdiste';
      kicker = caught ? 'Atrapaste al impostor.' : 'El impostor se te escapó.';
    }

    const impostorCount = impostors?.length ?? 0;
    box.replaceChildren(
      el('div', { class: 'ticket ticket--impostor result-ticket' },
        el('span', { class: 't-band', 'aria-hidden': 'true' }),
        el('div', { class: 't-main' },
          el('div', { class: `verdict ${iWon ? 'win' : 'lose'}` },
            iWon ? icons.trophy('ic verdict-glyph') : icons.secret('ic verdict-glyph'),
            el('h3', {}, headline),
          ),
          el('p', { class: 'verdict-kicker' }, kicker),
          el('div', { class: 'stats' },
            el('p', { class: 'stat-line' },
              el('span', { class: 'stat-label' }, 'Impostor'),
              el('span', { class: 'stat-value' }, impostors.join(', ')),
            ),
            el('p', { class: 'stat-line' },
              el('span', { class: 'stat-label' }, 'Palabra'),
              el('span', { class: 'stat-value' }, res.word ?? ''),
            ),
          ),
        ),
        el('div', { class: 't-stub', 'aria-hidden': 'true' },
          el('span', { class: 't-stub-ic' }, impostorCount > 0 ? icons.secret('ic') : icons.eye('ic')),
          el('span', { class: 't-stub-num' }, String(impostorCount)),
          el('span', { class: 't-stub-label' }, impostorCount === 1 ? 'impostor' : 'impostores'),
        ),
      ),
      tallyBlock(votes),
    );
    renderControls('final');
  };

  const render = (r) => {
    const res = r?.config?.result;
    if (!res) {
      box.replaceChildren(el('p', { class: 'waiting-chip' }, icons.timer('ic-inline'), ' Esperando resultado…'));
      return;
    }
    if (res.phase === 'eliminated') {
      renderEliminated(res);
      return;
    }
    renderFinal(res);
  };

  // The tally may have landed BEFORE this screen subscribed (mid-game join),
  // so fetch the current room and our own hand first; realtime covers later
  // changes. The personal verdict needs the hand, so nothing renders before it.
  (async () => {
    const [{ data: room }, { data: hand }] = await Promise.all([
      supabase.from('rooms').select('*').eq('id', state.roomCode).maybeSingle(),
      supabase
        .from('hands')
        .select('is_impostor')
        .eq('room_code', state.roomCode)
        .eq('player_id', state.playerId)
        .maybeSingle(),
    ]);
    selfIsImpostor = hand?.is_impostor ?? false;
    if (room) {
      state.room = room;
      render(room);
    }
  })();

  const roundReady = ensureRoundStartedAt();
  // Live update while the tally lands.
  const channel = freshChannel(`result:${state.roomCode}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${state.roomCode}` },
      async (payload) => {
        // The host closed the room: back to the start for everyone.
        if (isRoomDeleted(payload)) {
          channel.unsubscribe();
          leaveRoom().finally(() => go('home'));
          return;
        }
        if (await followRoom(payload, roundReady, () => channel.unsubscribe())) return;
        state.room = payload.new;
        // Host restarted the round: room is back in lobby, follow it.
        if (payload.new.state === 'lobby') {
          channel.unsubscribe();
          go('lobby');
          return;
        }
        // Host moved on: back to the cards, or straight to another vote.
        if (payload.new.state === 'playing') {
          channel.unsubscribe();
          go(payload.new.config?.next_screen === 'card' ? 'card' : 'vote');
          return;
        }
        render(payload.new);
        if (payload.new.state === 'result' && !resolved) {
          // Re-fetch for full result payload (config is not always in payload.new).
          const { data: room2 } = await supabase.from('rooms').select('*').eq('id', state.roomCode).single();
          if (room2) {
            state.room = room2;
            render(room2);
          }
        }
      },
    )
    .subscribe();

  const leave = () => {
    leaveRoom().finally(() => go('home'));
  };

  // Heartbeat for the host; joiners notice a host that vanished without Salir.
  if (state.isHost) startRoomHeartbeat(state.roomCode);
  else {
    startHostWatch(state.roomCode, () => {
      channel.unsubscribe();
      state.notice = 'El host salió de la sala.';
      leaveRoom().finally(() => go('home'));
    });
  }

  return el(
    'main',
    { class: 'screen result-screen has-dock partida-screen' },
    withTopbarTitle(topbar(leave, 'Salir'), 'Resultado'),
    el('div', { class: 'stage' }, resultHead(), box),
    el('div', { class: 'dock' }, controls),
  );
});
