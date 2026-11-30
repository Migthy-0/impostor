import { registerScreen, go, el, topbar } from '../ui.js';
import { supabase } from '../supabase.js';
import { state, leaveRoom, isRoomDeleted } from '../state.js';
import { icons } from '../icons.js';

/** Vote phase: everyone votes another player by name; result is server-tallied. */
registerScreen('vote', () => {
  const container = el('div', { class: 'vote-body' },
    el('h2', {}, '¿Quién es el impostor?'),
    el('p', { class: 'hint' }, 'Cargando jugadores…'),
  );

  (async () => {
    const { data: players, error } = await supabase
      .from('players')
      .select('id, name')
      .eq('room_code', state.roomCode)
      .order('joined_at');
    if (error || !players?.length) {
      container.replaceChildren(
        el('h2', {}, '¿Quién es el impostor?'),
        el('p', { class: 'hint' }, 'No se pudieron cargar los jugadores'),
      );
      return;
    }
    state.roomPlayers = players;

    const castVote = async (btn, targetId) => {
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
            ` No se pudo votar: ${fnErr?.message ?? data?.error ?? 'desconocido'}`),
        );
        btn.classList.remove('chosen');
        for (const b of list.querySelectorAll('button')) b.disabled = false;
        return;
      }
      waiting.replaceChildren(
        el('p', { class: 'waiting-chip' },
          icons.timer('ic-inline pulse-soft'),
          data.done
            ? '¡Ya votaron todos! Revelando…'
            : `Tu voto quedó registrado (${data.votes_cast} de ${players.length})`),
      );
      if (data.done) go('result');
    };

    const others = players.filter((p) => p.id !== state.playerId);
    const list = el('div', { class: 'vote-list' });
    for (const p of others) {
      const b = el(
        'button',
        { class: 'btn vote-btn', onclick: () => castVote(b, p.id) },
        icons.users('ic-inline'),
        el('span', {}, p.name),
      );
      list.append(b);
    }
    const waiting = el('div', {}, el('p', { class: 'waiting-chip' }, icons.vote('ic-inline'), ' Elige a quién acusan…'));

    container.replaceChildren(
      el('h2', {}, '¿Quién es el impostor?'),
      el('p', { class: 'hint' }, `${players.length} juegan — uno no sabe su palabra`),
      list,
      waiting,
    );
  })();

  // Only the LAST voter gets done:true from cast-vote; everybody else must be
  // carried to the result by realtime, or they sit frozen on this screen.
  const watched = supabase
    .channel(`vote:${state.roomCode}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${state.roomCode}` },
      (payload) => {
        if (isRoomDeleted(payload)) {
          watched.unsubscribe();
          go('home');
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

  return el(
    'main',
    { class: 'screen vote' },
    topbar(() => leaveRoom().finally(() => go('home')), 'Salir'),
    container,
  );
});

registerScreen('result', () => {
  const box = el('div', { class: 'result' });
  // Only the host can restart the room; a joiner showing the same button would
  // be a button that silently does nothing.
  const playAgain = state.isHost
    ? el(
        'button',
        {
          class: 'btn primary',
          onclick: async () => {
            await supabase.from('rooms').update({ state: 'lobby', config: {} }).eq('id', state.roomCode);
            go('lobby');
          },
        },
        icons.refresh('ic-inline'),
        ' Jugar otra ronda',
      )
    : el(
        'p',
        { class: 'waiting-chip' },
        icons.timer('ic-inline pulse-soft'),
        ' Esperando al host para otra ronda…',
      );
  let resolved = false;
  // Whether THIS player was the impostor. Read from their own hand (RLS lets
  // a player select exactly one hand: their own).
  let selfIsImpostor = null;

  const render = (r) => {
    const res = r?.config?.result;
    if (!res) {
      box.replaceChildren(el('p', { class: 'waiting-chip' }, icons.timer('ic-inline pulse-soft'), ' Esperando resultado…'));
      return;
    }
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

    box.replaceChildren(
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
          el('span', { class: 'stat-value' }, `«${res.word ?? ''}»`),
        ),

      ),
      el('div', { class: 'tally' },
        el('p', { class: 'tally-title' }, 'Votos recibidos'),
        ...votes
          .slice()
          .sort((a, b) => b.votes - a.votes)
          .map((v) =>
            el('p', { class: `tally-row${v.id === state.playerId ? ' me' : ''}` },
              el('span', { class: 'tally-name' }, v.name),
              el('span', { class: 'tally-count' }, `${v.votes} ${v.votes === 1 ? 'voto' : 'votos'}`),
            ),
          ),
      ),
    );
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

  // Live update while the tally lands.
  const channel = supabase
    .channel(`result:${state.roomCode}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${state.roomCode}` },
      async (payload) => {
        state.room = payload.new;
        // Host restarted the round: room is back in lobby, follow it.
        if (payload.new.state === 'lobby') {
          channel.unsubscribe();
          go('lobby');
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

  return el(
    'main',
    { class: 'screen result-screen' },
    topbar(leave, 'Salir'),
    el('h2', {}, 'Resultado'),
    box,
    playAgain,
  );
});
