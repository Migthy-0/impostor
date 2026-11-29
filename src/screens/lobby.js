import { registerScreen, go, el } from '../ui.js';
import { supabase } from '../supabase.js';
import { state } from '../state.js';
import { icons } from '../icons.js';
import { CATEGORY_ICONS } from '../icons.js';

/** Live lobby: realtime subscriptions on the room row and the players table. */
registerScreen('lobby', () => {
  const code = state.roomCode;
  const codeCopied = el('span', { class: 'copied-flag' }, '');
  const playerCount = el('span', { class: 'player-count-badge' });
  const list = el('ul', { class: 'players' });
  let roomRow = null;
  let playerRows = [];

  const render = () => {
    state.room = roomRow;
    state.roomPlayers = playerRows;
    playerCount.replaceChildren(
      icons.users('ic-inline'),
      ` ${playerRows.length} en sala`,
    );
    list.replaceChildren(
      ...playerRows.map((p) =>
        el(
          'li',
          {},
          p.id === roomRow?.host_id ? icons.crown('ic-inline crown-gold') : icons.users('ic-inline dim'),
          p.name,
        ),
      ),
    );
  };

  const channel = supabase
    .channel(`room:${code}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${code}` },
      (payload) => {
        roomRow = payload.new;
        if (roomRow.state === 'playing') go('countdown', { startedAt: roomRow.started_at });
        else if (roomRow.state === 'result') go('result');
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

  const copyCode = async () => {
    await navigator.clipboard?.writeText(code).catch(() => {});
    codeCopied.replaceChildren(icons.check('ic-inline check-green'), ' Copiado');
    setTimeout(() => (codeCopied.replaceChildren('')), 1600);
  };
  const startBtn = state.isHost
    ? el(
        'button',
        { class: 'btn primary', onclick: () => go('config') },
        icons.cog?.() ?? icons.settings?.() ?? '',
        el('span', {}, 'Configurar partida'),
      )
    : el(
        'p',
        { class: 'waiting-chip' },
        icons.timer('ic-inline pulse-soft'),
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
    roomRow = room;
    playerRows = players ?? [];
    render();
    if (room?.state === 'playing') go('countdown', { startedAt: room.started_at });
    else if (room?.state === 'result') go('result');
  })();

  return el(
    'main',
    { class: 'screen lobby' },
    el(
      'button',
      { class: 'btn ghost back', onclick: () => go('home') },
      icons.leave(),
      el('span', {}, 'Salir'),
    ),
    el('p', { class: 'hint' }, state.isHost ? 'Comparte este código con tus amigos' : 'Ya estás dentro'),
    shareButtons,
    playerCount,
    list,
    startBtn,
  );
});
